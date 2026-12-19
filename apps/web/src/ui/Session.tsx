import { getExercise } from '@gymcoach/exercise-configs';
import { FormCoach, synthesize, type CoachFrame, type SynthVariant } from '@gymcoach/form-engine';
import { useEffect, useRef, useState } from 'react';
import { coverPoint, drawSkeleton, fitCanvas } from '../draw';
import { formatHold } from '../format';
import { loadPoseLandmarker, peopleFrom } from '../pose';
import { setVoiceEnabled, voiceEnabled, type StoredSession } from '../storage';

interface Hud {
  rep: string;
  cue: string;
  severity: string;
  safety: boolean;
  status: string;
  canStart: boolean;
  details: string;
}

export function Session({
  exerciseId,
  initialMode,
  variant,
  onDone,
  onExit,
  onSample,
}: {
  exerciseId: string;
  initialMode: 'setup' | 'demo';
  variant: SynthVariant;
  onDone: (session: StoredSession) => void;
  onExit: () => void;
  onSample: () => void;
}) {
  const config = getExercise(exerciseId);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coachRef = useRef(new FormCoach(config));
  const finishRef = useRef<() => void>(() => {});
  const countingRef = useRef(initialMode === 'demo');
  const onDoneRef = useRef(onDone);
  const onExitRef = useRef(onExit);
  const voiceRef = useRef(voiceEnabled());
  const detailsOpen = useRef(false);
  const shownRef = useRef<Hud>({
    rep: config.mode === 'hold' ? '0:00' : '0',
    cue: 'Quiet until form slips.',
    severity: 'idle',
    safety: false,
    status: 'Looking for you…',
    canStart: false,
    details: '',
  });
  const [phase, setPhase] = useState<'loading' | 'setup' | 'running' | 'error'>(initialMode === 'demo' ? 'running' : 'loading');
  const [error, setError] = useState('');
  const [voice, setVoice] = useState(voiceEnabled);
  const [detailsOn, setDetailsOn] = useState(false);
  const [hud, setHud] = useState<Hud>({
    rep: config.mode === 'hold' ? '0:00' : '0',
    cue: 'Quiet until form slips.',
    severity: 'idle',
    safety: false,
    status: 'Looking for you…',
    canStart: false,
    details: '',
  });
  onDoneRef.current = onDone;
  onExitRef.current = onExit;
  voiceRef.current = voice;
  detailsOpen.current = detailsOn;

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return undefined;
    let dead = false;
    let raf = 0;
    let cueToken = 0;
    let stream: MediaStream | null = null;
    countingRef.current = initialMode === 'demo';
    const shown = shownRef.current;
    coachRef.current = new FormCoach(config);

    const pushHud = (next: Hud) => {
      if (dead) return;
      setHud(next);
    };

    const finish = () => {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf);
      onDoneRef.current({
        ...coachRef.current.summary(),
        id: crypto.randomUUID(),
        endedAt: Date.now(),
      });
    };
    finishRef.current = finish;

    const publish = (out: CoachFrame) => {
      if (!countingRef.current) {
        const status = out.statusText ?? 'Full body in frame';
        const canStart = out.tracking === 'ok';
        if (status !== shown.status || canStart !== shown.canStart) {
          shown.status = status;
          shown.canStart = canStart;
          pushHud({ ...shown });
        }
        return;
      }
      const rep = config.mode === 'hold' ? formatHold(out.holdMs) : String(out.repCount);
      let changed = rep !== shown.rep || out.setShouldStop !== shown.safety;
      shown.rep = rep;
      if (out.setShouldStop) shown.safety = true;
      if (out.cue) {
        shown.cue = out.cue.text;
        shown.severity = out.cue.severity;
        changed = true;
        speak(out.cue.text, voiceRef.current);
        if (out.cue.severity === 'red' && typeof navigator.vibrate === 'function') navigator.vibrate(40);
        cueToken += 1;
        const token = cueToken;
        window.setTimeout(() => {
          if (dead || token !== cueToken) return;
          shown.cue = 'Quiet until form slips.';
          shown.severity = 'idle';
          pushHud({ ...shown });
        }, 4000);
      }
      if (detailsOpen.current) {
        const bits = Object.entries(out.features)
          .filter(([, value]) => Number.isFinite(value))
          .slice(0, 4)
          .map(([name, value]) => `${name.replaceAll('_', ' ')} ${Math.round(value)}`);
        const details = [out.view, out.phase ?? 'hold', ...bits].join(' · ');
        if (details !== shown.details) {
          shown.details = details;
          changed = true;
        }
      }
      if (changed) pushHud({ ...shown });
    };

    const paint = (out: CoachFrame) => {
      if (!out.landmarks) return;
      const fitted = fitCanvas(canvas);
      if (!fitted) return;
      drawSkeleton(
        fitted.ctx,
        out.landmarks,
        out.jointTone,
        (x, y) => {
          if (initialMode === 'demo') return { x: x * fitted.width, y: y * fitted.height };
          return coverPoint(x, y, video.videoWidth, video.videoHeight, fitted.width, fitted.height, true);
        },
        fitted.width,
        fitted.height,
      );
    };

    const demo = () => {
      const frames = synthesize(config.id, variant);
      const started = performance.now();
      let index = 0;
      const loop = () => {
        if (dead) return;
        const elapsed = performance.now() - started;
        let latest: CoachFrame | null = null;
        while (index < frames.length && frames[index]!.tMs <= elapsed) {
          latest = coachRef.current.pushFrame(frames[index]!);
          publish(latest);
          index += 1;
        }
        if (latest) paint(latest);
        if (index >= frames.length) {
          finish();
          return;
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    };

    const live = async () => {
      try {
        const [landmarker, media] = await Promise.all([
          loadPoseLandmarker(),
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          }),
        ]);
        if (dead) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        video.srcObject = media;
        await video.play();
        if (dead) return;
        setPhase('setup');
        const loop = () => {
          if (dead) return;
          if (video.readyState >= 2) {
            const now = performance.now();
            const out = coachRef.current.pushFrame({ tMs: now, people: peopleFrom(landmarker.detectForVideo(video, now)) });
            paint(out);
            publish(out);
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (err) {
        if (dead) return;
        setError(err instanceof Error ? err.message : 'Camera or pose model failed');
        setPhase('error');
      }
    };

    if (initialMode === 'demo') demo();
    else void live();

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (countingRef.current) finish();
      else onExitRef.current();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      window.removeEventListener('keydown', onKey);
      window.speechSynthesis?.cancel();
      finishRef.current = () => {};
    };
  }, [config, initialMode, variant]);

  const startSet = () => {
    coachRef.current = new FormCoach(config);
    countingRef.current = true;
    shownRef.current.rep = config.mode === 'hold' ? '0:00' : '0';
    shownRef.current.cue = 'Quiet until form slips.';
    shownRef.current.severity = 'idle';
    shownRef.current.safety = false;
    setHud({ ...shownRef.current });
    setPhase('running');
  };

  return (
    <section className={`stage ${initialMode === 'demo' ? 'demo' : 'live'}`}>
      <video ref={videoRef} className={initialMode === 'demo' ? 'hidden' : ''} playsInline muted autoPlay />
      <canvas ref={canvasRef} />
      <div className="shade" />
      <header className="stage-bar">
        <button className="texty" onClick={onExit}>
          Close
        </button>
        <div>
          <strong>{config.name}</strong>
          <span>{initialMode === 'demo' ? 'Sample athlete' : phase === 'running' ? 'Live' : 'Setup'}</span>
        </div>
        <button
          className="texty"
          onClick={() => {
            const next = !voice;
            setVoice(next);
            setVoiceEnabled(next);
            if (!next) window.speechSynthesis?.cancel();
          }}
        >
          {voice ? 'Voice on' : 'Voice off'}
        </button>
      </header>

      {phase === 'loading' && <p className="banner">Starting the camera and pose model…</p>}
      {phase === 'error' && (
        <div className="panel">
          <h2>Camera unavailable</h2>
          <p>{error}</p>
          <p className="muted">You can still watch a sample set. Nothing is recorded.</p>
          <button className="primary" onClick={onSample}>
            Watch a sample set
          </button>
        </div>
      )}
      {phase === 'setup' && (
        <div className="panel">
          <p>{config.setup.camera}</p>
          <ol>
            {config.setup.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>{hud.status}</p>
          <button className="primary" disabled={!hud.canStart} onClick={startSet}>
            Start set
          </button>
          <p className="fine">Stop if you feel pain.</p>
        </div>
      )}
      {phase === 'running' && (
        <div className="hud">
          <p className="cue" data-severity={hud.severity} data-cue={hud.cue} aria-live="polite">
            {hud.cue}
          </p>
          <div className="rep" data-testid="rep-count" data-rep={hud.rep}>
            {hud.rep}
          </div>
          <p className="unit">{config.mode === 'hold' ? 'hold' : 'reps'}</p>
          {hud.safety && <p className="warn">Stop the set and reset your stance.</p>}
          <div className="row">
            <button onClick={() => setDetailsOn((open) => !open)}>Details</button>
            <button className="primary" onClick={() => finishRef.current()}>
              End set
            </button>
          </div>
          {detailsOn && <p className="details">{hud.details}</p>}
        </div>
      )}
    </section>
  );
}

function speak(text: string, enabled: boolean): void {
  if (!enabled || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  } catch {
    // Missing voices should not stop the set.
  }
}

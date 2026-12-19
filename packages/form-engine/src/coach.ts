import { CueArbiter, type CueCandidate } from './arbiter';
import { evalExpr, isTrue, type ExprContext } from './expr';
import { computeFeatures, estimateView, pickSide } from './features';
import { jointIndex } from './landmarks';
import { LandmarkSmoother } from './oneEuro';
import type {
  CameraView,
  CoachFrame,
  CompiledExercise,
  JointTone,
  Landmark,
  PoseFrame,
  RuleDef,
  SetSummary,
  Severity,
  SpokenCue,
  Tracking,
} from './types';

interface RuleRuntime {
  consecutiveFrames: number;
  consecutiveReps: number;
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class FormCoach {
  private readonly smoother = new LandmarkSmoother();
  private readonly arbiter: CueArbiter;
  private readonly frameRules: RuleDef[];
  private readonly repRules: RuleDef[];
  private readonly ruleState = new Map<string, RuleRuntime>();

  private lock: BBox | null = null;
  private missing = 0;
  private phase: string | null = null;
  private phaseEnteredAt = 0;
  private lowFrames = 0;
  private badViewFrames = 0;
  private viewHist: CameraView[] = [];
  private prevFeatures: Record<string, number> | null = null;
  private prevT: number | null = null;
  private velocities: Record<string, number> = {};
  private resumeDamp = false;
  private repActive = false;
  private repStartedAt = 0;
  private sawRequired = false;
  private repMin: Record<string, number> = {};
  private repMax: Record<string, number> = {};
  private faultLatched = false;
  private redLatched = false;
  private repCount = 0;
  private partialReps = 0;
  private holdMs = 0;
  private goodReps = 0;
  private consecutiveRed = 0;
  private redHoldMs = 0;
  private stopped = false;
  private penalty = 0;
  private spoken: SpokenCue[] = [];

  constructor(private readonly config: CompiledExercise) {
    this.arbiter = new CueArbiter(config.minGapMs, config.maxCuesPerSet);
    this.frameRules = config.rules.filter((rule) => 'frames' in rule.persist);
    this.repRules = config.rules.filter((rule) => 'reps' in rule.persist);
    for (const rule of config.rules) {
      this.ruleState.set(rule.id, { consecutiveFrames: 0, consecutiveReps: 0 });
    }
  }

  pushFrame(frame: PoseFrame): CoachFrame {
    const chosen = this.choosePerson(frame.people);
    if (!chosen) {
      this.missing += 1;
      if (this.missing > 12) {
        this.smoother.reset();
        this.lock = null;
        this.phase = null;
        this.repActive = false;
      }
      this.resumeDamp = true;
      return this.snapshot(frame.tMs, 'no_person', 'unknown', null, {}, null);
    }

    this.missing = 0;
    const landmarks = this.smoother.apply(frame.tMs, pad(chosen));
    const view = this.smoothView(estimateView(landmarks));
    const features = computeFeatures(this.config, landmarks, view);
    const tracking = this.trackingFor(landmarks, view);

    if (tracking !== 'ok') {
      this.resumeDamp = true;
      this.redHoldMs = 0;
      for (const state of this.ruleState.values()) state.consecutiveFrames = 0;
      return this.snapshot(frame.tMs, tracking, view, landmarks, features, null);
    }

    const dtMs = this.prevT === null ? 0 : Math.min(100, Math.max(0, frame.tMs - this.prevT));
    if (this.resumeDamp || !this.prevFeatures) {
      this.velocities = zeroLike(features);
      this.prevFeatures = features;
      this.prevT = frame.tMs;
      this.resumeDamp = false;
      return this.snapshot(frame.tMs, 'ok', view, landmarks, features, null);
    }

    this.velocities = velocitiesOf(features, this.prevFeatures, dtMs / 1000);
    this.prevFeatures = features;
    this.prevT = frame.tMs;

    const ctx = this.context(view, features);
    let candidates: CueCandidate[] = [];

    if (this.config.mode === 'reps') {
      if (this.repActive) this.foldRep(features);
      const entered = this.transition(frame.tMs, ctx);
      if (entered && this.config.rep && entered === this.config.rep.completesAt && this.repActive) {
        candidates = candidates.concat(this.finishRep(frame.tMs, ctx));
      }
      if (entered && this.config.rep && entered === this.config.rep.startsAt) this.beginRep(frame.tMs, features);
      if (entered && this.config.rep?.requiresPhase === entered && this.repActive) this.sawRequired = true;
    } else if (this.config.hold && isTrue(evalExpr(this.config.hold.goodAst, ctx))) {
      this.holdMs += dtMs;
    }

    candidates = candidates.concat(this.frameCandidates(ctx));
    this.accumulateRedHold(dtMs, ctx);
    if (this.config.safetyStop?.redHoldMs && this.redHoldMs >= this.config.safetyStop.redHoldMs) {
      this.stopped = true;
      candidates.push(this.cueOf(this.config.safetyStop.cue, 'red', 10));
    }

    const hard = this.phase !== null && this.config.hardPhases.includes(this.phase);
    const chosenCue = this.arbiter.consider(frame.tMs, candidates, hard);
    const cue = chosenCue ? this.speak(chosenCue, frame.tMs) : null;
    return this.snapshot(frame.tMs, 'ok', view, landmarks, features, cue);
  }

  summary(): SetSummary {
    return {
      exerciseId: this.config.id,
      exerciseName: this.config.name,
      mode: this.config.mode,
      repCount: this.repCount,
      partialReps: this.partialReps,
      holdMs: Math.round(this.holdMs),
      score: this.score(),
      stoppedForSafety: this.stopped,
      cues: [...this.spoken],
    };
  }

  private transition(tMs: number, ctx: ExprContext): string | null {
    const phases = this.config.phases;
    if (!phases.length) return null;
    const matching = phases.filter((phase) => isTrue(evalExpr(phase.ast, ctx)));
    if (this.phase === null) {
      const initial = matching[0];
      if (initial) {
        this.phase = initial.id;
        this.phaseEnteredAt = tMs;
      }
      return null;
    }
    if (tMs - this.phaseEnteredAt < this.config.minPhaseMs) return null;
    const index = phases.findIndex((phase) => phase.id === this.phase);
    const currentOk = matching.some((phase) => phase.id === this.phase);
    const next = phases[(index + 1) % phases.length];
    if (next && matching.some((phase) => phase.id === next.id)) return this.enter(next.id, tMs);
    if (!currentOk) {
      for (let step = 2; step < phases.length; step += 1) {
        const candidate = phases[(index + step) % phases.length];
        if (candidate && matching.some((phase) => phase.id === candidate.id)) return this.enter(candidate.id, tMs);
      }
    }
    return null;
  }

  private enter(id: string, tMs: number): string {
    this.phase = id;
    this.phaseEnteredAt = tMs;
    return id;
  }

  private beginRep(tMs: number, features: Record<string, number>): void {
    this.repActive = true;
    this.repStartedAt = tMs;
    this.sawRequired = false;
    this.faultLatched = false;
    this.redLatched = false;
    this.repMin = {};
    this.repMax = {};
    this.foldRep(features);
    for (const state of this.ruleState.values()) state.consecutiveFrames = 0;
  }

  private finishRep(tMs: number, ctx: ExprContext): CueCandidate[] {
    const duration = tMs - this.repStartedAt;
    const rep = this.config.rep!;
    const candidates: CueCandidate[] = [];
    const full = (!rep.requiresPhase || this.sawRequired) && duration >= rep.minDurationMs;
    let countedFull = false;
    if (duration >= 350) {
      if (full) {
        this.repCount += 1;
        countedFull = true;
      } else {
        this.partialReps += 1;
        this.penalty += 4;
      }
      let fault = this.faultLatched;
      let red = this.redLatched;
      for (const rule of this.repRules) {
        const state = this.ruleState.get(rule.id)!;
        if (this.ruleOn(rule, ctx)) {
          state.consecutiveReps += 1;
          fault = true;
          if (rule.severity === 'red') red = true;
          if ('reps' in rule.persist && state.consecutiveReps >= rule.persist.reps) {
            candidates.push(this.cueOf(rule.cue, rule.severity, 0));
          }
        } else {
          state.consecutiveReps = 0;
        }
      }
      if (red) this.consecutiveRed += 1;
      else this.consecutiveRed = 0;
      const safety = this.config.safetyStop;
      if (safety?.consecutiveRedReps && this.consecutiveRed >= safety.consecutiveRedReps) {
        this.stopped = true;
        candidates.push(this.cueOf(safety.cue, 'red', 10));
      }
      if (countedFull && !fault && this.config.praise) {
        this.goodReps += 1;
        if (this.goodReps % this.config.praise.everyGoodReps === 0) {
          candidates.push(this.cueOf(this.config.praise.cue, 'positive', 0));
        }
      } else {
        this.goodReps = 0;
      }
    }
    this.repActive = false;
    this.faultLatched = false;
    this.redLatched = false;
    return candidates;
  }

  private frameCandidates(ctx: ExprContext): CueCandidate[] {
    const candidates: CueCandidate[] = [];
    let redNow = false;
    for (const rule of this.frameRules) {
      const state = this.ruleState.get(rule.id)!;
      if (this.ruleOn(rule, ctx)) {
        state.consecutiveFrames += 1;
        if ('frames' in rule.persist && state.consecutiveFrames >= rule.persist.frames) {
          this.faultLatched = true;
          if (rule.severity === 'red') {
            this.redLatched = true;
            redNow = true;
          }
          candidates.push(this.cueOf(rule.cue, rule.severity, 0));
        }
      } else {
        state.consecutiveFrames = 0;
      }
    }
    if (!redNow) this.redHoldMs = 0;
    return candidates;
  }

  private accumulateRedHold(dtMs: number, ctx: ExprContext): void {
    const redNow = this.frameRules.some((rule) => {
      const state = this.ruleState.get(rule.id)!;
      return rule.severity === 'red' && 'frames' in rule.persist && state.consecutiveFrames >= rule.persist.frames && this.ruleOn(rule, ctx);
    });
    if (redNow) this.redHoldMs += dtMs;
    else this.redHoldMs = 0;
    void ctx;
  }

  private ruleOn(rule: RuleDef, ctx: ExprContext): boolean {
    if (rule.views && !rule.views.includes(ctx.view as CameraView)) return false;
    return isTrue(evalExpr(rule.whenAst, ctx)) && isTrue(evalExpr(rule.checkAst, ctx));
  }

  private foldRep(features: Record<string, number>): void {
    for (const [name, value] of Object.entries(features)) {
      if (!Number.isFinite(value)) continue;
      const min = this.repMin[name];
      const max = this.repMax[name];
      this.repMin[name] = min === undefined ? value : Math.min(min, value);
      this.repMax[name] = max === undefined ? value : Math.max(max, value);
    }
  }

  private context(view: CameraView, features: Record<string, number>): ExprContext {
    return {
      phase: this.phase,
      view,
      features,
      velocities: this.velocities,
      repMin: this.repMin,
      repMax: this.repMax,
    };
  }

  private trackingFor(landmarks: Landmark[], view: CameraView): Tracking {
    const side = pickSide(landmarks);
    const hidden = this.config.requiredLandmarks.some((joint) => {
      const lm = landmarks[jointIndex(joint, side)];
      return !lm || lm.visibility < this.config.minVisibility;
    });
    this.lowFrames = hidden ? this.lowFrames + 1 : 0;
    const allowed = this.config.viewsAllowed.includes(view as 'front' | 'side' | 'front45');
    this.badViewFrames = allowed ? 0 : this.badViewFrames + 1;
    if (this.lowFrames > this.config.visibilityGraceFrames) return 'low_visibility';
    if (this.badViewFrames > this.config.visibilityGraceFrames) return 'bad_view';
    return 'ok';
  }

  private smoothView(view: CameraView): CameraView {
    this.viewHist.push(view);
    if (this.viewHist.length > 8) this.viewHist.shift();
    const counts = new Map<CameraView, number>();
    for (const item of this.viewHist) counts.set(item, (counts.get(item) ?? 0) + 1);
    let best = view;
    let bestCount = 0;
    for (const [name, count] of counts) {
      if (count > bestCount) {
        best = name;
        bestCount = count;
      }
    }
    return best;
  }

  private choosePerson(people: Landmark[][]): Landmark[] | null {
    const boxes = people
      .map((person) => ({ person, box: bbox(person) }))
      .filter((item): item is { person: Landmark[]; box: BBox } => item.box !== null);
    if (!boxes.length) return null;
    if (this.lock) {
      let best = boxes[0]!;
      let bestIou = iou(this.lock, best.box);
      for (const item of boxes.slice(1)) {
        const score = iou(this.lock, item.box);
        if (score > bestIou) {
          best = item;
          bestIou = score;
        }
      }
      if (bestIou > 0.05) {
        this.lock = best.box;
        return best.person;
      }
    }
    boxes.sort((a, b) => area(b.box) - area(a.box));
    this.lock = boxes[0]!.box;
    return boxes[0]!.person;
  }

  private cueOf(id: string, severity: Severity, priority: number): CueCandidate {
    const cue = this.config.cues[id];
    return {
      id,
      text: cue?.text ?? id,
      severity,
      cooldownMs: cue?.cooldownMs ?? 8000,
      priority,
    };
  }

  private speak(cue: CueCandidate, tMs: number): SpokenCue {
    if (cue.severity === 'red') this.penalty += 14;
    else if (cue.severity === 'yellow') this.penalty += 7;
    const spoken: SpokenCue = {
      id: cue.id,
      text: cue.text,
      severity: cue.severity,
      tMs,
      rep: this.repCount,
    };
    this.spoken.push(spoken);
    return spoken;
  }

  private score(): number {
    return Math.max(0, Math.min(100, Math.round(100 - this.penalty)));
  }

  private snapshot(
    tMs: number,
    tracking: Tracking,
    view: CameraView,
    landmarks: Landmark[] | null,
    features: Record<string, number>,
    cue: SpokenCue | null,
  ): CoachFrame {
    return {
      tMs,
      tracking,
      statusText: statusText(this.config, tracking),
      view,
      phase: this.phase,
      repCount: this.repCount,
      partialReps: this.partialReps,
      holdMs: this.holdMs,
      score: this.score(),
      features,
      cue,
      setShouldStop: this.stopped,
      jointTone: this.tones(landmarks, tracking, view, features),
      landmarks,
    };
  }

  private tones(
    landmarks: Landmark[] | null,
    tracking: Tracking,
    view: CameraView,
    features: Record<string, number>,
  ): Record<number, JointTone> {
    const tones: Record<number, JointTone> = {};
    if (!landmarks) return tones;
    if (tracking !== 'ok') {
      landmarks.forEach((lm, index) => {
        if (lm.visibility >= 0.5) tones[index] = 'dim';
      });
      return tones;
    }
    const ctx = this.context(view, features);
    for (const rule of this.config.rules) {
      if (rule.views && !rule.views.includes(view)) continue;
      const signal = rule.signalAst ?? null;
      const on = signal
        ? isTrue(evalExpr(signal, ctx))
        : isTrue(evalExpr(rule.whenAst, ctx)) && isTrue(evalExpr(rule.checkAst, ctx));
      if (!on) continue;
      const tone: JointTone = rule.severity === 'red' ? 'red' : 'amber';
      const sides: Array<'left' | 'right'> = rule.views?.includes('front') || rule.views?.includes('front45') ? ['left', 'right'] : [pickSide(landmarks)];
      for (const joint of rule.joints) {
        for (const side of sides) {
          const index = jointIndex(joint, side);
          tones[index] = worse(tones[index], tone);
        }
      }
    }
    return tones;
  }
}

export function replay(config: CompiledExercise, frames: PoseFrame[]): { frames: CoachFrame[]; summary: SetSummary } {
  const coach = new FormCoach(config);
  return { frames: frames.map((frame) => coach.pushFrame(frame)), summary: coach.summary() };
}

function statusText(config: CompiledExercise, tracking: Tracking): string | null {
  if (tracking === 'no_person') return config.messages.noPerson;
  if (tracking === 'low_visibility') return config.messages.lowVisibility;
  if (tracking === 'bad_view') return config.messages.badView;
  return null;
}

function zeroLike(features: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const name of Object.keys(features)) out[name] = 0;
  return out;
}

function velocitiesOf(current: Record<string, number>, prev: Record<string, number>, dtSec: number): Record<string, number> {
  const out: Record<string, number> = {};
  const dt = Math.min(0.08, Math.max(0.001, dtSec));
  for (const [name, value] of Object.entries(current)) {
    const before = prev[name];
    out[name] = Number.isFinite(value) && typeof before === 'number' && Number.isFinite(before) ? (value - before) / dt : 0;
  }
  return out;
}

function pad(person: Landmark[]): Landmark[] {
  const out = person.slice(0, 33);
  while (out.length < 33) out.push({ x: 0, y: 0, z: 0, visibility: 0 });
  return out;
}

function bbox(person: Landmark[]): BBox | null {
  if (person.length < 8) return null;
  const visible = person.filter((lm) => lm.visibility >= 0.05);
  const usable = visible.length >= 4 ? visible : person.filter((lm) => Number.isFinite(lm.x) && Number.isFinite(lm.y));
  if (usable.length < 4) return null;
  const xs = usable.map((lm) => lm.x);
  const ys = usable.map((lm) => lm.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

function area(box: BBox): number {
  return Math.max(0, box.maxX - box.minX) * Math.max(0, box.maxY - box.minY);
}

function iou(a: BBox, b: BBox): number {
  const w = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const h = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  const intersection = w * h;
  const union = area(a) + area(b) - intersection;
  return union <= 0 ? 0 : intersection / union;
}

function worse(current: JointTone | undefined, next: JointTone): JointTone {
  const rank: Record<JointTone, number> = { dim: 0, green: 1, amber: 2, red: 3 };
  if (!current || rank[next] > rank[current]) return next;
  return current;
}

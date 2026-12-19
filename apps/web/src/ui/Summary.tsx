import type { StoredSession } from '../storage';
import { formatHold } from '../format';

export function Summary({
  session,
  fresh,
  onAgain,
  onHome,
}: {
  session: StoredSession;
  fresh: boolean;
  onAgain: () => void;
  onHome: () => void;
}) {
  const severe = [...session.cues].reverse().find((cue) => cue.severity !== 'positive');
  const counted = new Map<string, { text: string; count: number }>();
  for (const cue of session.cues) {
    const row = counted.get(cue.id) ?? { text: cue.text, count: 0 };
    row.count += 1;
    counted.set(cue.id, row);
  }
  const mainStat = session.mode === 'hold' ? formatHold(session.holdMs) : String(session.repCount);
  const mainLabel = session.mode === 'hold' ? 'hold' : session.repCount === 1 ? 'rep' : 'reps';

  return (
    <main className="summary">
      <p className="eyebrow">{session.exerciseName}</p>
      <div className={`score tone-${band(session.score)}`} data-testid="summary-score">
        <strong>{session.score}</strong>
        <span>form score</span>
      </div>
      <p className="stat" data-testid="summary-reps">
        <strong>{mainStat}</strong> {mainLabel}
        {session.partialReps > 0 ? ` · ${session.partialReps} partial` : ''}
      </p>
      {session.stoppedForSafety && <p className="warn">The set was stopped so you can reset your stance.</p>}
      <h2>{severe ? severe.text : 'Clean set. Keep that standard.'}</h2>
      {counted.size > 0 && (
        <ul className="cue-list">
          {[...counted.entries()].map(([id, row]) => (
            <li key={id}>
              {row.text}
              {row.count > 1 ? ` ×${row.count}` : ''}
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button className="primary" onClick={onAgain}>
          Go again
        </button>
        <button onClick={onHome}>Home</button>
      </div>
      {fresh && <p className="fine">Saved on this device only.</p>}
      <p className="fine">Stop if you feel pain. A missed cue is better than a wrong one.</p>
    </main>
  );
}

function band(score: number): 'good' | 'mid' | 'low' {
  if (score >= 85) return 'good';
  if (score >= 60) return 'mid';
  return 'low';
}

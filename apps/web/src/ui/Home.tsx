import { exerciseConfigs } from '@gymcoach/exercise-configs';
import type { StoredSession } from '../storage';
import { formatWhen } from '../format';

export function Home({
  sessions,
  onPractice,
  onDemo,
  onOpen,
  onClear,
}: {
  sessions: StoredSession[];
  onPractice: (id: string) => void;
  onDemo: (id: string, variant: 'good' | 'fault') => void;
  onOpen: (session: StoredSession) => void;
  onClear: () => void;
}) {
  return (
    <main className="home">
      <header className="home-head">
        <p className="eyebrow">On this device</p>
        <h1>Form Coach</h1>
        <p className="lede">
          Reps, one short cue, and a skeleton on your camera. Video stays here. This is a coaching aid, not a medical device.
        </p>
      </header>
      <ul className="exercise-list">
        {exerciseConfigs.map((exercise) => (
          <li key={exercise.id} className="card">
            <div>
              <h2>{exercise.name}</h2>
              <p className="muted">{exercise.equipment}</p>
              <p>{exercise.blurb}</p>
            </div>
            <div className="row">
              <button className="primary" onClick={() => onPractice(exercise.id)}>
                Practice
              </button>
              <button onClick={() => onDemo(exercise.id, 'good')}>Good set</button>
              <button onClick={() => onDemo(exercise.id, 'fault')}>Form miss</button>
            </div>
          </li>
        ))}
      </ul>
      <section className="history">
        <div className="row spread">
          <h2>On this phone</h2>
          {sessions.length > 0 && (
            <button className="texty" onClick={onClear}>
              Delete data
            </button>
          )}
        </div>
        {sessions.length === 0 ? (
          <p className="muted">Sets you finish are saved only in this browser.</p>
        ) : (
          <ul className="session-list">
            {sessions.map((session) => (
              <li key={session.id}>
                <button className="session" onClick={() => onOpen(session)}>
                  <span>{session.exerciseName}</span>
                  <span className="muted">{formatWhen(session.endedAt)}</span>
                  <strong>{session.score}</strong>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="fine">Stop if you feel pain. Thresholds are a first pass until a coach signs them off.</p>
    </main>
  );
}

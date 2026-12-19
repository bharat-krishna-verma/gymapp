import { useState } from 'react';
import { Home } from './ui/Home';
import { Screening } from './ui/Screening';
import { Session } from './ui/Session';
import { Summary } from './ui/Summary';
import { clearDeviceData, loadSessions, markScreened, saveSession, screeningDone, type StoredSession } from './storage';
import type { SynthVariant } from '@gymcoach/form-engine';

type Route =
  | { name: 'home' }
  | { name: 'screen'; exerciseId: string }
  | { name: 'session'; exerciseId: string; mode: 'setup' | 'demo'; variant: SynthVariant }
  | { name: 'summary'; session: StoredSession; fresh: boolean };

export function App() {
  const [route, setRoute] = useState<Route>({ name: 'home' });
  const [sessions, setSessions] = useState<StoredSession[]>(() => loadSessions());

  const practice = (exerciseId: string) => {
    if (!screeningDone()) setRoute({ name: 'screen', exerciseId });
    else setRoute({ name: 'session', exerciseId, mode: 'setup', variant: 'good' });
  };

  return (
    <div className="app">
      <div className="phone">
        {route.name === 'home' && (
          <Home
            sessions={sessions}
            onPractice={practice}
            onDemo={(exerciseId, variant) => setRoute({ name: 'session', exerciseId, mode: 'demo', variant })}
            onOpen={(session) => setRoute({ name: 'summary', session, fresh: false })}
            onClear={() => {
              clearDeviceData();
              setSessions([]);
            }}
          />
        )}
        {route.name === 'screen' && (
          <Screening
            onBack={() => setRoute({ name: 'home' })}
            onDone={() => {
              markScreened();
              setRoute({ name: 'session', exerciseId: route.exerciseId, mode: 'setup', variant: 'good' });
            }}
          />
        )}
        {route.name === 'session' && (
          <Session
            key={`${route.exerciseId}-${route.mode}-${route.variant}`}
            exerciseId={route.exerciseId}
            initialMode={route.mode}
            variant={route.variant}
            onExit={() => setRoute({ name: 'home' })}
            onSample={() => setRoute({ name: 'session', exerciseId: route.exerciseId, mode: 'demo', variant: 'good' })}
            onDone={(session) => {
              setSessions(saveSession(session));
              setRoute({ name: 'summary', session, fresh: true });
            }}
          />
        )}
        {route.name === 'summary' && (
          <Summary
            session={route.session}
            fresh={route.fresh}
            onHome={() => setRoute({ name: 'home' })}
            onAgain={() => practice(route.session.exerciseId)}
          />
        )}
      </div>
    </div>
  );
}

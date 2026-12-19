import type { SetSummary } from '@gymcoach/form-engine';

const SESSIONS = 'gymcoach.sessions.v1';
const SCREEN = 'gymcoach.screening.v1';
const VOICE = 'gymcoach.voice';

export interface StoredSession extends SetSummary {
  id: string;
  endedAt: number;
}

export function loadSessions(): StoredSession[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSIONS) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(isSession);
  } catch {
    return [];
  }
}

export function saveSession(session: StoredSession): StoredSession[] {
  const next = [session, ...loadSessions()].slice(0, 30);
  localStorage.setItem(SESSIONS, JSON.stringify(next));
  return next;
}

export function clearDeviceData(): void {
  localStorage.removeItem(SESSIONS);
  localStorage.removeItem(SCREEN);
}

export function screeningDone(): boolean {
  return localStorage.getItem(SCREEN) === 'ok';
}

export function markScreened(): void {
  localStorage.setItem(SCREEN, 'ok');
}

export function voiceEnabled(): boolean {
  return localStorage.getItem(VOICE) !== 'off';
}

export function setVoiceEnabled(on: boolean): void {
  localStorage.setItem(VOICE, on ? 'on' : 'off');
}

function isSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<StoredSession>;
  return typeof row.id === 'string' && typeof row.exerciseId === 'string' && typeof row.endedAt === 'number';
}

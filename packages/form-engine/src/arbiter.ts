import type { Severity } from './types';

export interface CueCandidate {
  id: string;
  text: string;
  severity: Severity;
  cooldownMs: number;
  priority: number;
}

/**
 * One cue at a time. Red can interrupt. Everything else waits out the
 * global gap and its own cooldown. A missed cue is preferred to a pile-up.
 */
export class CueArbiter {
  private lastAny = Number.NEGATIVE_INFINITY;
  private lastById = new Map<string, number>();
  private count = 0;

  constructor(
    private readonly minGapMs: number,
    private readonly maxCues: number,
  ) {}

  consider(tMs: number, candidates: CueCandidate[], hardPhase: boolean): CueCandidate | null {
    const rank: Record<Severity, number> = { red: 3, yellow: 2, positive: 1 };
    const sorted = [...candidates].sort((a, b) => rank[b.severity] - rank[a.severity] || b.priority - a.priority);
    for (const cue of sorted) {
      if (hardPhase && cue.severity !== 'red') continue;
      if (this.count >= this.maxCues && cue.severity !== 'red') continue;
      const last = this.lastById.get(cue.id) ?? Number.NEGATIVE_INFINITY;
      if (tMs - last < cue.cooldownMs) continue;
      if (cue.severity !== 'red' && tMs - this.lastAny < this.minGapMs) continue;
      this.lastAny = tMs;
      this.lastById.set(cue.id, tMs);
      this.count += 1;
      return cue;
    }
    return null;
  }
}

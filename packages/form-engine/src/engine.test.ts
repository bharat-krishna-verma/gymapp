import { describe, expect, it } from 'vitest';
import hinge from '../../exercise-configs/src/hinge.json';
import lunge from '../../exercise-configs/src/lunge.json';
import ohp from '../../exercise-configs/src/ohp.json';
import plank from '../../exercise-configs/src/plank.json';
import pushup from '../../exercise-configs/src/pushup.json';
import squat from '../../exercise-configs/src/squat.json';
import { CueArbiter } from './arbiter';
import { FormCoach, replay } from './coach';
import { evalExpr, parseExpr } from './expr';
import { computeFeatures } from './features';
import { angleDeg } from './geometry';
import { LM } from './landmarks';
import { OneEuroFilter } from './oneEuro';
import { parseExerciseConfig } from './schema';
import { synthesize } from './synthetic';
import type { CoachFrame, CompiledExercise, PoseFrame, SetSummary } from './types';

const configs = [squat, pushup, hinge, lunge, ohp, plank].map((config) => parseExerciseConfig(config));

function byId(id: string): CompiledExercise {
  const found = configs.find((config) => config.id === id);
  if (!found) throw new Error(id);
  return found;
}

function debug(frames: CoachFrame[], summary: SetSummary): string {
  const hist: Record<string, number> = {};
  const ranges: Record<string, { min: number; max: number }> = {};
  for (const frame of frames) {
    const key = `${frame.tracking}:${frame.view}:${frame.phase ?? '-'}`;
    hist[key] = (hist[key] ?? 0) + 1;
    for (const [name, value] of Object.entries(frame.features)) {
      if (!Number.isFinite(value)) continue;
      const range = ranges[name] ?? { min: value, max: value };
      range.min = Math.min(range.min, value);
      range.max = Math.max(range.max, value);
      ranges[name] = range;
    }
  }
  return JSON.stringify({
    reps: summary.repCount,
    partials: summary.partialReps,
    hold: summary.holdMs,
    score: summary.score,
    stopped: summary.stoppedForSafety,
    cues: summary.cues.map((cue) => cue.id),
    hist,
    ranges,
  });
}

function negatives(summary: SetSummary): string[] {
  return summary.cues.filter((cue) => cue.severity !== 'positive').map((cue) => cue.id);
}

describe('geometry', () => {
  it('keeps angles stable when the body is moved or scaled', () => {
    const rand = rng(7);
    for (let n = 0; n < 30; n += 1) {
      const a = { x: rand(), y: rand() };
      const b = { x: rand(), y: rand() };
      const c = { x: rand(), y: rand() };
      if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05 || Math.hypot(c.x - b.x, c.y - b.y) < 0.05) continue;
      const base = angleDeg(a, b, c);
      const dx = rand() * 5;
      const dy = rand() * 5;
      const scale = 0.2 + rand() * 4;
      const moved = angleDeg(
        { x: a.x * scale + dx, y: a.y * scale + dy },
        { x: b.x * scale + dx, y: b.y * scale + dy },
        { x: c.x * scale + dx, y: c.y * scale + dy },
      );
      expect(moved).toBeCloseTo(base, 6);
    }
  });
});

describe('one euro filter', () => {
  it('follows a step without overshooting', () => {
    const filter = new OneEuroFilter({ minCutoff: 1, beta: 0.01, dCutoff: 1 });
    let value = 0;
    for (let i = 0; i < 40; i += 1) value = filter.filter(i * 33, i < 4 ? 0 : 1);
    expect(value).toBeGreaterThan(0.85);
    expect(value).toBeLessThanOrEqual(1);
  });
});

describe('expressions', () => {
  it('evaluates phase, velocity, and abs', () => {
    const ast = parseExpr('abs(velocity(knee_angle)) < 18 and phase == bottom');
    expect(
      evalExpr(ast, {
        phase: 'bottom',
        view: 'side',
        features: { knee_angle: 90 },
        velocities: { knee_angle: -4 },
        repMin: {},
        repMax: {},
      }),
    ).toBe(true);
  });

  it('rejects a broken expression', () => {
    expect(() => parseExpr('knee_angle >')).toThrow(/Bad expression/);
  });
});

describe('exercise configs', () => {
  it('parses all six exercises', () => {
    expect(configs.map((config) => config.id)).toEqual(['squat', 'pushup', 'hinge', 'lunge', 'ohp', 'plank']);
  });

  it('rejects a cue that does not exist', () => {
    const broken = structuredClone(squat) as typeof squat;
    broken.rules[0]!.cue = 'missing';
    expect(() => parseExerciseConfig(broken)).toThrow(/missing cue/);
  });
});

describe('arbiter', () => {
  it('lets red interrupt and holds everything else', () => {
    const arbiter = new CueArbiter(3000, 10);
    const yellow = { id: 'y', text: 'y', severity: 'yellow' as const, cooldownMs: 8000, priority: 0 };
    const red = { id: 'r', text: 'r', severity: 'red' as const, cooldownMs: 8000, priority: 0 };
    const other = { id: 'r2', text: 'r2', severity: 'red' as const, cooldownMs: 8000, priority: 1 };
    expect(arbiter.consider(0, [yellow, red], false)?.id).toBe('r');
    expect(arbiter.consider(500, [yellow], true)).toBeNull();
    expect(arbiter.consider(500, [other], true)?.id).toBe('r2');
    expect(arbiter.consider(4000, [yellow], false)?.id).toBe('y');
  });
});

describe('form engine replay', () => {
  it('counts a clean squat and saves the praise for the third rep', () => {
    const { frames, summary } = replay(byId('squat'), synthesize('squat', 'good'));
    expect(summary.repCount, debug(frames, summary)).toBe(3);
    expect(summary.partialReps, debug(frames, summary)).toBe(0);
    expect(negatives(summary), debug(frames, summary)).toEqual([]);
    expect(summary.cues.map((cue) => cue.id), debug(frames, summary)).toContain('nice_depth');
    expect(frames.some((frame) => frame.view === 'side')).toBe(true);
  });

  it('asks for depth on a shallow squat and flags a half rep', () => {
    const shallow = replay(byId('squat'), synthesize('squat', 'fault'));
    expect(shallow.summary.repCount, debug(shallow.frames, shallow.summary)).toBe(3);
    expect(shallow.summary.cues.map((cue) => cue.id)).toContain('go_deeper');

    const partial = replay(byId('squat'), synthesize('squat', 'partial'));
    expect(partial.summary.repCount, debug(partial.frames, partial.summary)).toBe(0);
    expect(partial.summary.partialReps, debug(partial.frames, partial.summary)).toBe(3);
    expect(partial.summary.cues.map((cue) => cue.id)).toContain('go_deeper');
  });

  it('calls out knees caving in from a three-quarter view', () => {
    const { frames, summary } = replay(byId('squat'), synthesize('squat', 'valgus'));
    expect(frames.some((frame) => frame.view === 'front45'), debug(frames, summary)).toBe(true);
    expect(summary.cues.map((cue) => cue.id), debug(frames, summary)).toContain('knees_out');
  });

  it('refuses to judge a squat from straight ahead', () => {
    const { frames, summary } = replay(byId('squat'), synthesize('squat', 'wrong_view'));
    expect(summary.repCount, debug(frames, summary)).toBe(0);
    expect(frames.at(-1)?.tracking).toBe('bad_view');
    expect(summary.cues, debug(frames, summary)).toEqual([]);
  });

  it('stops judging when the body leaves the frame', () => {
    const framesIn = synthesize('squat', 'good').map((frame, index) =>
      index < 20 ? frame : { ...frame, people: frame.people.map((person) => person.map((lm) => ({ ...lm, visibility: 0.02 }))) },
    );
    const { frames, summary } = replay(byId('squat'), framesIn);
    expect(summary.repCount).toBe(0);
    expect(frames.at(-1)?.tracking).toBe('low_visibility');
  });

  it('replays the same landmarks to the same cues', () => {
    const input = synthesize('squat', 'fault');
    const first = replay(byId('squat'), input);
    const second = replay(byId('squat'), input);
    expect(second.summary).toEqual(first.summary);
    expect(second.frames.map((frame) => [frame.repCount, frame.phase, frame.cue?.id ?? null])).toEqual(
      first.frames.map((frame) => [frame.repCount, frame.phase, frame.cue?.id ?? null]),
    );
  });

  it.each([
    ['pushup', 'hips_up'],
    ['hinge', 'hips_back'],
    ['lunge', 'stay_tall'],
    ['ohp', 'ribs_down'],
  ])('counts a clean %s and catches the fault', (id, cueId) => {
    const config = byId(id);
    const good = replay(config, synthesize(id, 'good'));
    expect(good.summary.repCount, debug(good.frames, good.summary)).toBe(3);
    expect(negatives(good.summary), debug(good.frames, good.summary)).toEqual([]);
    expect(good.summary.cues.some((cue) => cue.severity === 'positive')).toBe(true);

    const fault = replay(config, synthesize(id, 'fault'));
    expect(fault.summary.cues.map((cue) => cue.id), debug(fault.frames, fault.summary)).toContain(cueId);
  });

  it('times a straight plank and stops a sagging one', () => {
    const config = byId('plank');
    const good = replay(config, synthesize('plank', 'good'));
    expect(good.summary.holdMs, debug(good.frames, good.summary)).toBeGreaterThan(4500);
    expect(negatives(good.summary), debug(good.frames, good.summary)).toEqual([]);
    expect(good.summary.stoppedForSafety).toBe(false);

    const fault = replay(config, synthesize('plank', 'fault'));
    expect(fault.summary.holdMs, debug(fault.frames, fault.summary)).toBeLessThan(500);
    expect(fault.summary.cues.map((cue) => cue.id), debug(fault.frames, fault.summary)).toContain('hips_up');
    expect(fault.summary.stoppedForSafety).toBe(true);
  });

  it('keeps feature values when the pose is moved or scaled', () => {
    const config = byId('squat');
    const frame = synthesize('squat', 'good')[40]!;
    const base = computeFeatures(config, frame.people[0]!, 'side');
    const moved = computeFeatures(
      config,
      frame.people[0]!.map((lm) => ({ ...lm, x: lm.x * 2 + 3, y: lm.y * 2 - 4 })),
      'side',
    );
    expect(moved.knee_angle).toBeCloseTo(base.knee_angle!, 5);
    expect(moved.trunk_lean).toBeCloseTo(base.trunk_lean!, 5);
  });

  it('sticks with the larger person when two are in frame', () => {
    const coach = new FormCoach(byId('squat'));
    const big = synthesize('squat', 'good')[0]!.people[0]!;
    const small = big.map((lm) => ({ ...lm, x: 0.05 + lm.x * 0.05, y: 0.05 + lm.y * 0.05 }));
    const frame: PoseFrame = { tMs: 0, people: [small, big] };
    const out = coach.pushFrame(frame);
    expect(out.landmarks?.[LM.leftAnkle]?.y).toBeGreaterThan(0.5);
  });
});

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

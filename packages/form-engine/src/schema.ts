import { z } from 'zod';
import { parseExpr, validateExpr } from './expr';
import { isSemanticJoint } from './landmarks';
import type { CompiledExercise, CueDef, FeatureDef, RuleDef } from './types';

const viewSchema = z.enum(['front', 'side', 'front45']);
const featureSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('angle'),
    joints: z.tuple([z.string(), z.string(), z.string()]),
    side: z.enum(['auto', 'left', 'right', 'min', 'max']).optional(),
  }),
  z.object({
    op: z.literal('angleToVertical'),
    from: z.string(),
    to: z.string(),
    side: z.enum(['auto', 'left', 'right']).optional(),
  }),
  z.object({
    op: z.literal('normalizedDx'),
    a: z.string(),
    b: z.string(),
    by: z.enum(['shank', 'torso']),
    side: z.enum(['auto', 'left', 'right']).optional(),
  }),
  z.object({
    op: z.literal('lineOffset'),
    joint: z.string(),
    from: z.string(),
    to: z.string(),
    by: z.enum(['shank', 'torso', 'body']),
    side: z.enum(['auto', 'left', 'right']).optional(),
  }),
  z.object({ op: z.literal('kneeValgus') }),
]);

const exerciseSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]+$/),
  name: z.string().min(1),
  version: z.number().int().positive(),
  mode: z.enum(['reps', 'hold']),
  equipment: z.string().min(1),
  blurb: z.string().min(1),
  viewsAllowed: z.array(viewSchema).min(1),
  requiredLandmarks: z.array(z.string()).min(1),
  minVisibility: z.number().min(0).max(1).default(0.55),
  visibilityGraceFrames: z.number().int().nonnegative().default(6),
  minPhaseMs: z.number().int().nonnegative().default(100),
  minGapMs: z.number().int().nonnegative().default(3000),
  maxCuesPerSet: z.number().int().positive().default(12),
  hardPhases: z.array(z.string()).default([]),
  messages: z.object({
    noPerson: z.string().min(1),
    lowVisibility: z.string().min(1),
    badView: z.string().min(1),
  }),
  setup: z.object({
    camera: z.string().min(1),
    steps: z.array(z.string().min(1)).min(1),
  }),
  features: z.record(featureSchema),
  phases: z.array(z.object({ id: z.string().min(1), enter: z.string().min(1) })).default([]),
  rep: z
    .object({
      startsAt: z.string(),
      completesAt: z.string(),
      requiresPhase: z.string().nullable().optional(),
      minDurationMs: z.number().positive(),
    })
    .nullable()
    .optional(),
  hold: z.object({ goodWhen: z.string().min(1) }).nullable().optional(),
  rules: z.array(
    z.object({
      id: z.string().min(1),
      when: z.string().min(1),
      check: z.string().min(1),
      signal: z.string().min(1).optional(),
      severity: z.enum(['red', 'yellow']),
      cue: z.string().min(1),
      persist: z.union([
        z.object({ frames: z.number().int().positive() }).strict(),
        z.object({ reps: z.number().int().positive() }).strict(),
      ]),
      joints: z.array(z.string()).min(1),
      views: z.array(viewSchema).min(1).optional(),
    }),
  ),
  cues: z.record(
    z.object({
      text: z.string().min(1),
      cooldownMs: z.number().positive(),
      audio: z.string().optional(),
    }),
  ),
  praise: z.object({ cue: z.string(), everyGoodReps: z.number().int().positive() }).nullable().optional(),
  safetyStop: z
    .object({
      consecutiveRedReps: z.number().int().positive().optional(),
      redHoldMs: z.number().positive().optional(),
      cue: z.string(),
    })
    .nullable()
    .optional(),
});

const RESERVED = new Set(['and', 'or', 'not', 'abs', 'true', 'false', 'in', 'phase', 'view', 'velocity', 'rep_min', 'rep_max']);

export function parseExerciseConfig(input: unknown): CompiledExercise {
  const parsed = exerciseSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'config'} ${issue.message}`).join('; ');
    throw new Error(`Invalid exercise config: ${detail}`);
  }
  const raw = parsed.data;
  const fail = (message: string): never => {
    throw new Error(`${raw.id}: ${message}`);
  };

  const features: Record<string, FeatureDef> = {};
  for (const [name, def] of Object.entries(raw.features)) {
    if (RESERVED.has(name)) fail(`feature name "${name}" is reserved`);
    for (const joint of jointsIn(def)) {
      if (!isSemanticJoint(joint)) fail(`feature ${name} uses unknown joint "${joint}"`);
    }
    features[name] = compileFeature(def);
  }

  const featureNames = new Set(Object.keys(features));
  const phaseIds = raw.phases.map((phase) => phase.id);
  if (new Set(phaseIds).size !== phaseIds.length) fail('duplicate phase id');
  const phases = new Set(phaseIds);
  for (const name of featureNames) {
    if (phases.has(name)) fail(`feature "${name}" collides with a phase name`);
  }

  for (const joint of raw.requiredLandmarks) {
    if (!isSemanticJoint(joint)) fail(`unknown required landmark "${joint}"`);
  }

  const compiledPhases = raw.phases.map((phase) => {
    const ast = compileExpr(phase.enter, featureNames, phases, `${raw.id} phase ${phase.id}`);
    return { id: phase.id, enter: phase.enter, ast };
  });

  const repDef = raw.rep ?? null;
  if (raw.mode === 'reps') {
    if (repDef === null) throw new Error(`${raw.id}: rep exercises need a rep definition`);
    for (const id of [repDef.startsAt, repDef.completesAt, repDef.requiresPhase]) {
      if (id && !phases.has(id)) fail(`unknown phase "${id}"`);
    }
    if (repDef.startsAt === repDef.completesAt) fail('rep start and complete must be different phases');
  } else if (!raw.hold) {
    fail('hold exercises need a hold definition');
  }

  const cueIds = new Set(Object.keys(raw.cues));
  const ruleIds = new Set<string>();
  const rules: RuleDef[] = raw.rules.map((rule) => {
    if (ruleIds.has(rule.id)) fail(`duplicate rule "${rule.id}"`);
    ruleIds.add(rule.id);
    if (!cueIds.has(rule.cue)) fail(`rule ${rule.id} points at missing cue "${rule.cue}"`);
    if (raw.mode === 'hold' && 'reps' in rule.persist) fail(`hold rule ${rule.id} cannot persist across reps`);
    for (const joint of rule.joints) {
      if (!isSemanticJoint(joint)) fail(`rule ${rule.id} uses unknown joint "${joint}"`);
    }
    for (const phase of raw.hardPhases) {
      if (!phases.has(phase)) fail(`unknown hard phase "${phase}"`);
    }
    return {
      id: rule.id,
      when: rule.when,
      check: rule.check,
      whenAst: compileExpr(rule.when, featureNames, phases, `${raw.id} rule ${rule.id} when`),
      checkAst: compileExpr(rule.check, featureNames, phases, `${raw.id} rule ${rule.id} check`),
      signal: rule.signal ?? null,
      signalAst: rule.signal ? compileExpr(rule.signal, featureNames, phases, `${raw.id} rule ${rule.id} signal`) : null,
      severity: rule.severity,
      cue: rule.cue,
      persist: rule.persist,
      joints: rule.joints,
      views: rule.views ?? null,
    };
  });

  if (raw.praise && !cueIds.has(raw.praise.cue)) fail(`missing praise cue "${raw.praise.cue}"`);
  if (raw.safetyStop && !cueIds.has(raw.safetyStop.cue)) fail(`missing safety cue "${raw.safetyStop.cue}"`);

  const cues: Record<string, CueDef> = {};
  for (const [id, cue] of Object.entries(raw.cues)) cues[id] = cue;

  return {
    id: raw.id,
    name: raw.name,
    version: raw.version,
    mode: raw.mode,
    equipment: raw.equipment,
    blurb: raw.blurb,
    viewsAllowed: raw.viewsAllowed,
    requiredLandmarks: raw.requiredLandmarks,
    minVisibility: raw.minVisibility,
    visibilityGraceFrames: raw.visibilityGraceFrames,
    minPhaseMs: raw.minPhaseMs,
    minGapMs: raw.minGapMs,
    maxCuesPerSet: raw.maxCuesPerSet,
    hardPhases: raw.hardPhases,
    messages: raw.messages,
    setup: raw.setup,
    features,
    phases: compiledPhases,
    rep: raw.rep
      ? {
          startsAt: raw.rep.startsAt,
          completesAt: raw.rep.completesAt,
          requiresPhase: raw.rep.requiresPhase ?? null,
          minDurationMs: raw.rep.minDurationMs,
        }
      : null,
    hold: raw.hold
      ? {
          goodWhen: raw.hold.goodWhen,
          goodAst: compileExpr(raw.hold.goodWhen, featureNames, phases, `${raw.id} hold`),
        }
      : null,
    rules,
    cues,
    praise: raw.praise ?? null,
    safetyStop: raw.safetyStop
      ? {
          consecutiveRedReps: raw.safetyStop.consecutiveRedReps ?? null,
          redHoldMs: raw.safetyStop.redHoldMs ?? null,
          cue: raw.safetyStop.cue,
        }
      : null,
  };
}

function compileExpr(source: string, features: Set<string>, phases: Set<string>, label: string) {
  try {
    const ast = parseExpr(source);
    validateExpr(ast, features, phases, label);
    return ast;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(message.startsWith(label) ? message : `${label}: ${message}`);
  }
}

function compileFeature(def: z.infer<typeof featureSchema>): FeatureDef {
  switch (def.op) {
    case 'angle':
      return { op: 'angle', joints: def.joints, side: def.side ?? 'auto' };
    case 'angleToVertical':
      return { op: 'angleToVertical', from: def.from, to: def.to, side: def.side ?? 'auto' };
    case 'normalizedDx':
      return { op: 'normalizedDx', a: def.a, b: def.b, by: def.by, side: def.side ?? 'auto' };
    case 'lineOffset':
      return {
        op: 'lineOffset',
        joint: def.joint,
        from: def.from,
        to: def.to,
        by: def.by,
        side: def.side ?? 'auto',
      };
    case 'kneeValgus':
      return { op: 'kneeValgus' };
  }
}

function jointsIn(def: z.infer<typeof featureSchema>): string[] {
  switch (def.op) {
    case 'angle':
      return [...def.joints];
    case 'angleToVertical':
      return [def.from, def.to];
    case 'normalizedDx':
      return [def.a, def.b];
    case 'lineOffset':
      return [def.joint, def.from, def.to];
    case 'kneeValgus':
      return [];
  }
}

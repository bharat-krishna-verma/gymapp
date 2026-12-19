import type { Ast } from './expr';

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export interface PoseFrame {
  tMs: number;
  people: Landmark[][];
}

export type Severity = 'red' | 'yellow' | 'positive';
export type JointTone = 'green' | 'amber' | 'red' | 'dim';
export type CameraView = 'front' | 'side' | 'front45' | 'unknown';
export type Tracking = 'ok' | 'no_person' | 'low_visibility' | 'bad_view';
export type SideSel = 'auto' | 'left' | 'right' | 'min' | 'max';
export type BinarySide = 'auto' | 'left' | 'right';

export type FeatureDef =
  | { op: 'angle'; joints: [string, string, string]; side: SideSel }
  | { op: 'angleToVertical'; from: string; to: string; side: BinarySide }
  | { op: 'normalizedDx'; a: string; b: string; by: 'shank' | 'torso'; side: BinarySide }
  | {
      op: 'lineOffset';
      joint: string;
      from: string;
      to: string;
      by: 'shank' | 'torso' | 'body';
      side: BinarySide;
    }
  | { op: 'kneeValgus' };

export interface PhaseDef {
  id: string;
  enter: string;
  ast: Ast;
}

export interface RuleDef {
  id: string;
  when: string;
  check: string;
  whenAst: Ast;
  checkAst: Ast;
  signal: string | null;
  signalAst: Ast | null;
  severity: 'red' | 'yellow';
  cue: string;
  persist: { frames: number } | { reps: number };
  joints: string[];
  views: CameraView[] | null;
}

export interface CueDef {
  text: string;
  cooldownMs: number;
  audio?: string;
}

export interface CompiledExercise {
  id: string;
  name: string;
  version: number;
  mode: 'reps' | 'hold';
  equipment: string;
  blurb: string;
  viewsAllowed: Array<'front' | 'side' | 'front45'>;
  requiredLandmarks: string[];
  minVisibility: number;
  visibilityGraceFrames: number;
  minPhaseMs: number;
  minGapMs: number;
  maxCuesPerSet: number;
  hardPhases: string[];
  messages: {
    noPerson: string;
    lowVisibility: string;
    badView: string;
  };
  setup: {
    camera: string;
    steps: string[];
  };
  features: Record<string, FeatureDef>;
  phases: PhaseDef[];
  rep: {
    startsAt: string;
    completesAt: string;
    requiresPhase: string | null;
    minDurationMs: number;
  } | null;
  hold: {
    goodWhen: string;
    goodAst: Ast;
  } | null;
  rules: RuleDef[];
  cues: Record<string, CueDef>;
  praise: { cue: string; everyGoodReps: number } | null;
  safetyStop: {
    consecutiveRedReps: number | null;
    redHoldMs: number | null;
    cue: string;
  } | null;
}

export interface SpokenCue {
  id: string;
  text: string;
  severity: Severity;
  tMs: number;
  rep: number;
}

export interface CoachFrame {
  tMs: number;
  tracking: Tracking;
  statusText: string | null;
  view: CameraView;
  phase: string | null;
  repCount: number;
  partialReps: number;
  holdMs: number;
  score: number;
  features: Record<string, number>;
  cue: SpokenCue | null;
  setShouldStop: boolean;
  jointTone: Record<number, JointTone>;
  landmarks: Landmark[] | null;
}

export interface SetSummary {
  exerciseId: string;
  exerciseName: string;
  mode: 'reps' | 'hold';
  repCount: number;
  partialReps: number;
  holdMs: number;
  score: number;
  stoppedForSafety: boolean;
  cues: SpokenCue[];
}

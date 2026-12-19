export type {
  CameraView,
  CoachFrame,
  CompiledExercise,
  CueDef,
  FeatureDef,
  JointTone,
  Landmark,
  PoseFrame,
  SetSummary,
  Severity,
  SpokenCue,
  Tracking,
} from './types';
export { parseExerciseConfig } from './schema';
export { FormCoach, replay } from './coach';
export { synthesize, type SynthVariant } from './synthetic';
export { LANDMARK_COUNT, LM, POSE_CONNECTIONS } from './landmarks';
export { angleDeg, angleToVerticalDeg } from './geometry';
export { computeFeatures, estimateView } from './features';

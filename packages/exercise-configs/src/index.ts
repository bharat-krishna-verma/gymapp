import { parseExerciseConfig, type CompiledExercise } from '@gymcoach/form-engine';
import hinge from './hinge.json';
import lunge from './lunge.json';
import ohp from './ohp.json';
import plank from './plank.json';
import pushup from './pushup.json';
import squat from './squat.json';

export const exerciseConfigs: CompiledExercise[] = [squat, pushup, hinge, lunge, ohp, plank].map((config) =>
  parseExerciseConfig(config),
);

export function getExercise(id: string): CompiledExercise {
  const found = exerciseConfigs.find((exercise) => exercise.id === id);
  if (!found) throw new Error(`Unknown exercise: ${id}`);
  return found;
}

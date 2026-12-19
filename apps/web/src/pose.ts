import type { Landmark } from '@gymcoach/form-engine';
import { FilesetResolver, PoseLandmarker, type PoseLandmarkerResult } from '@mediapipe/tasks-vision';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm';
const MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

let pending: Promise<PoseLandmarker> | null = null;

export function loadPoseLandmarker(): Promise<PoseLandmarker> {
  if (!pending) {
    pending = createLandmarker().catch((error: unknown) => {
      pending = null;
      throw error;
    });
  }
  return pending;
}

export function peopleFrom(result: PoseLandmarkerResult): Landmark[][] {
  return result.landmarks.map((person) =>
    person.slice(0, 33).map((landmark) => ({
      x: landmark.x,
      y: landmark.y,
      z: landmark.z ?? 0,
      visibility: landmark.visibility ?? 0,
    })),
  );
}

async function createLandmarker(): Promise<PoseLandmarker> {
  const vision = await FilesetResolver.forVisionTasks(WASM);
  try {
    return await PoseLandmarker.createFromOptions(vision, options('GPU'));
  } catch {
    return PoseLandmarker.createFromOptions(vision, options('CPU'));
  }
}

function options(delegate: 'GPU' | 'CPU') {
  return {
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO' as const,
    numPoses: 2,
  };
}

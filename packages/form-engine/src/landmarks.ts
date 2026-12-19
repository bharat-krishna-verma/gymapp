/** MediaPipe BlazePose, 33 landmarks. */
export const LANDMARK_COUNT = 33;

export const LM = {
  nose: 0,
  leftEyeInner: 1,
  leftEye: 2,
  leftEyeOuter: 3,
  rightEyeInner: 4,
  rightEye: 5,
  rightEyeOuter: 6,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFoot: 31,
  rightFoot: 32,
} as const;

const LEFT: Record<string, number> = {
  ear: LM.leftEar,
  shoulder: LM.leftShoulder,
  elbow: LM.leftElbow,
  wrist: LM.leftWrist,
  hip: LM.leftHip,
  knee: LM.leftKnee,
  ankle: LM.leftAnkle,
  heel: LM.leftHeel,
  foot: LM.leftFoot,
};

const RIGHT: Record<string, number> = {
  ear: LM.rightEar,
  shoulder: LM.rightShoulder,
  elbow: LM.rightElbow,
  wrist: LM.rightWrist,
  hip: LM.rightHip,
  knee: LM.rightKnee,
  ankle: LM.rightAnkle,
  heel: LM.rightHeel,
  foot: LM.rightFoot,
};

export const SEMANTIC_JOINTS = Object.keys(LEFT);

export function isSemanticJoint(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(LEFT, name);
}

export function jointIndex(name: string, side: 'left' | 'right'): number {
  const table = side === 'left' ? LEFT : RIGHT;
  const index = table[name];
  if (index === undefined) {
    throw new Error(`Unknown joint "${name}"`);
  }
  return index;
}

export const POSE_CONNECTIONS: Array<[number, number]> = [
  [LM.leftEar, LM.leftShoulder],
  [LM.rightEar, LM.rightShoulder],
  [LM.leftShoulder, LM.rightShoulder],
  [LM.leftShoulder, LM.leftElbow],
  [LM.leftElbow, LM.leftWrist],
  [LM.rightShoulder, LM.rightElbow],
  [LM.rightElbow, LM.rightWrist],
  [LM.leftShoulder, LM.leftHip],
  [LM.rightShoulder, LM.rightHip],
  [LM.leftHip, LM.rightHip],
  [LM.leftHip, LM.leftKnee],
  [LM.leftKnee, LM.leftAnkle],
  [LM.leftAnkle, LM.leftFoot],
  [LM.rightHip, LM.rightKnee],
  [LM.rightKnee, LM.rightAnkle],
  [LM.rightAnkle, LM.rightFoot],
];

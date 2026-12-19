import { angleDeg, angleToVerticalDeg, distance, signedLineOffset } from './geometry';
import { jointIndex, LM } from './landmarks';
import type { CameraView, CompiledExercise, FeatureDef, Landmark, SideSel } from './types';

const SCORE_JOINTS = ['ear', 'shoulder', 'hip', 'knee', 'ankle'];

export function pickSide(landmarks: Landmark[]): 'left' | 'right' {
  const score = (side: 'left' | 'right') =>
    SCORE_JOINTS.reduce((sum, joint) => sum + (landmarks[jointIndex(joint, side)]?.visibility ?? 0), 0);
  return score('right') > score('left') ? 'right' : 'left';
}

export function estimateView(landmarks: Landmark[]): CameraView {
  const leftShoulder = landmarks[LM.leftShoulder];
  const rightShoulder = landmarks[LM.rightShoulder];
  const leftHip = landmarks[LM.leftHip];
  const rightHip = landmarks[LM.rightHip];
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return 'unknown';
  if (leftShoulder.visibility < 0.2 || rightShoulder.visibility < 0.2) return 'unknown';
  const shoulder = Math.hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y);
  const torso = Math.hypot(
    (leftShoulder.x + rightShoulder.x) / 2 - (leftHip.x + rightHip.x) / 2,
    (leftShoulder.y + rightShoulder.y) / 2 - (leftHip.y + rightHip.y) / 2,
  );
  if (torso < 1e-4) return 'unknown';
  const ratio = shoulder / torso;
  if (ratio < 0.42) return 'side';
  if (ratio > 0.95) return 'front';
  return 'front45';
}

export function computeFeatures(
  config: CompiledExercise,
  landmarks: Landmark[],
  view: CameraView,
): Record<string, number> {
  const features: Record<string, number> = {};
  const side = pickSide(landmarks);
  for (const [name, def] of Object.entries(config.features)) {
    features[name] = featureValue(def, landmarks, side, view);
  }
  return features;
}

function featureValue(
  def: FeatureDef,
  landmarks: Landmark[],
  picked: 'left' | 'right',
  view: CameraView,
): number {
  switch (def.op) {
    case 'angle':
      return angleFeature(def.joints, def.side, landmarks, picked);
    case 'angleToVertical':
      return verticalFeature(def.from, def.to, def.side, landmarks, picked);
    case 'normalizedDx':
      return normalizedDx(def.a, def.b, def.by, def.side, landmarks, picked);
    case 'lineOffset':
      return lineOffset(def, landmarks, picked);
    case 'kneeValgus':
      if (view === 'side' || view === 'unknown') return Number.NaN;
      return kneeValgus(landmarks);
    default:
      return Number.NaN;
  }
}

function angleFeature(
  joints: [string, string, string],
  side: SideSel,
  landmarks: Landmark[],
  picked: 'left' | 'right',
): number {
  if (side === 'min' || side === 'max') {
    const left = angleOn('left', joints, landmarks);
    const right = angleOn('right', joints, landmarks);
    const values = [left, right].filter((value) => Number.isFinite(value));
    if (!values.length) return Number.NaN;
    return side === 'min' ? Math.min(...values) : Math.max(...values);
  }
  return angleOn(side === 'auto' ? picked : side, joints, landmarks);
}

function angleOn(side: 'left' | 'right', joints: [string, string, string], landmarks: Landmark[]): number {
  const [a, b, c] = joints.map((joint) => visible(landmarks, joint, side));
  if (!a || !b || !c) return Number.NaN;
  return angleDeg(a, b, c);
}

function verticalFeature(
  from: string,
  to: string,
  side: 'auto' | 'left' | 'right',
  landmarks: Landmark[],
  picked: 'left' | 'right',
): number {
  const chosen = side === 'auto' ? picked : side;
  const a = visible(landmarks, from, chosen);
  const b = visible(landmarks, to, chosen);
  if (!a || !b) return Number.NaN;
  return angleToVerticalDeg(a, b);
}

function normalizedDx(
  aName: string,
  bName: string,
  by: 'shank' | 'torso',
  side: 'auto' | 'left' | 'right',
  landmarks: Landmark[],
  picked: 'left' | 'right',
): number {
  const chosen = side === 'auto' ? picked : side;
  const a = visible(landmarks, aName, chosen);
  const b = visible(landmarks, bName, chosen);
  const ankle = visible(landmarks, 'ankle', chosen);
  const foot = visible(landmarks, 'foot', chosen);
  if (!a || !b || !ankle || !foot) return Number.NaN;
  const toe = foot.x - ankle.x;
  if (Math.abs(toe) < 0.02) return Number.NaN;
  const scale = referenceLength(by, landmarks, chosen);
  if (scale < 1e-4) return Number.NaN;
  return (a.x - b.x) / Math.sign(toe) / scale;
}

function lineOffset(
  def: Extract<FeatureDef, { op: 'lineOffset' }>,
  landmarks: Landmark[],
  picked: 'left' | 'right',
): number {
  const side = def.side === 'auto' ? picked : def.side;
  const joint = visible(landmarks, def.joint, side);
  const from = visible(landmarks, def.from, side);
  const to = visible(landmarks, def.to, side);
  if (!joint || !from || !to) return Number.NaN;
  const offset = signedLineOffset(from, to, joint);
  const scale = def.by === 'body' ? distance(from, to) : referenceLength(def.by, landmarks, side);
  if (!Number.isFinite(offset) || scale < 1e-4) return Number.NaN;
  return offset / scale;
}

function kneeValgus(landmarks: Landmark[]): number {
  const needed = [LM.leftHip, LM.rightHip, LM.leftKnee, LM.rightKnee, LM.leftAnkle, LM.rightAnkle];
  if (needed.some((index) => (landmarks[index]?.visibility ?? 0) < 0.5)) return Number.NaN;
  const leftHip = landmarks[LM.leftHip]!;
  const rightHip = landmarks[LM.rightHip]!;
  const mid = (leftHip.x + rightHip.x) / 2;
  const inward = (knee: Landmark, ankle: Landmark) => Math.abs(ankle.x - mid) - Math.abs(knee.x - mid);
  const shank =
    (distance(landmarks[LM.leftKnee]!, landmarks[LM.leftAnkle]!) +
      distance(landmarks[LM.rightKnee]!, landmarks[LM.rightAnkle]!)) /
    2;
  if (shank < 1e-4) return Number.NaN;
  return (inward(landmarks[LM.leftKnee]!, landmarks[LM.leftAnkle]!) + inward(landmarks[LM.rightKnee]!, landmarks[LM.rightAnkle]!)) / 2 / shank;
}

function referenceLength(by: 'shank' | 'torso', landmarks: Landmark[], side: 'left' | 'right'): number {
  if (by === 'shank') {
    const knee = visible(landmarks, 'knee', side);
    const ankle = visible(landmarks, 'ankle', side);
    if (!knee || !ankle) return Number.NaN;
    return distance(knee, ankle);
  }
  const shoulder = visible(landmarks, 'shoulder', side);
  const hip = visible(landmarks, 'hip', side);
  if (!shoulder || !hip) return Number.NaN;
  return distance(shoulder, hip);
}

function visible(landmarks: Landmark[], joint: string, side: 'left' | 'right'): Landmark | null {
  const lm = landmarks[jointIndex(joint, side)];
  if (!lm || lm.visibility < 0.2) return null;
  return lm;
}

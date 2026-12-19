import { angleDeg } from './geometry';
import { LM } from './landmarks';
import type { Landmark, PoseFrame } from './types';

/** Stick figures for replay tests and the in-app sample athlete. Not recorded people. */
export type SynthVariant = 'good' | 'fault' | 'valgus' | 'partial' | 'wrong_view';

const FPS = 30;
const LEAD = 500;
const TAIL = 800;
const REP_MS = 2000;
const REPS = 3;
const REP_TOTAL = LEAD + REPS * REP_MS + TAIL;

interface Pt {
  x: number;
  y: number;
}

export function synthesize(exerciseId: string, variant: SynthVariant = 'good'): PoseFrame[] {
  switch (exerciseId) {
    case 'squat':
      return squatFrames(variant);
    case 'pushup':
      requireClip(exerciseId, variant);
      return pushupFrames(variant);
    case 'hinge':
      requireClip(exerciseId, variant);
      return hingeFrames(variant);
    case 'lunge':
      requireClip(exerciseId, variant);
      return lungeFrames(variant);
    case 'ohp':
      requireClip(exerciseId, variant);
      return ohpFrames(variant);
    case 'plank':
      requireClip(exerciseId, variant);
      return plankFrames(variant);
    default:
      throw new Error(`No sample for ${exerciseId}`);
  }
}

function requireClip(id: string, variant: SynthVariant): void {
  if (variant !== 'good' && variant !== 'fault') {
    throw new Error(`${id} has no ${variant} sample`);
  }
}

function squatFrames(variant: SynthVariant): PoseFrame[] {
  const peak = variant === 'fault' ? 118 : variant === 'partial' ? 140 : 80;
  const spread = variant === 'wrong_view' ? 0.36 : variant === 'valgus' ? 0.16 : 0.03;
  return clip(REP_TOTAL, (t) => {
    const knee = valueAt(t, 172, peak);
    const depth = Math.abs(172 - knee) / Math.abs(172 - peak);
    return poseStanding({
      ankle: { x: 0.58, y: 0.86 },
      kneeAngle: knee,
      trunkLean: lerp(16, 34, depth),
      toeSign: -1,
      spread,
      farVis: spread > 0.08 ? 0.97 : 0.34,
      elbowAngle: 168,
      armFromDown: 18,
      kneePull: variant === 'valgus' ? 0.12 : 0,
    });
  });
}

function pushupFrames(variant: SynthVariant): PoseFrame[] {
  const sag = variant === 'fault' ? 0.1 : 0;
  return clip(REP_TOTAL, (t) => horizontalPose(sag, valueAt(t, 168, 70)));
}

function hingeFrames(variant: SynthVariant): PoseFrame[] {
  const knee = variant === 'fault' ? 112 : 158;
  return clip(REP_TOTAL, (t) => {
    const hip = valueAt(t, 168, 100);
    return poseStanding({
      ankle: { x: 0.6, y: 0.86 },
      kneeAngle: knee,
      trunkLean: solveLean(hip, knee, -1),
      toeSign: -1,
      spread: 0.03,
      farVis: 0.34,
      elbowAngle: 168,
      armFromDown: 16,
    });
  });
}

function lungeFrames(variant: SynthVariant): PoseFrame[] {
  const lean = variant === 'fault' ? 36 : 12;
  return clip(REP_TOTAL, (t) => poseLunge(valueAt(t, 172, 90), lean));
}

function ohpFrames(variant: SynthVariant): PoseFrame[] {
  const lean = variant === 'fault' ? 42 : 8;
  return clip(REP_TOTAL, (t) => {
    const elbow = valueAt(t, 78, 172);
    const fromDown = lerp(42, 176, (elbow - 78) / (172 - 78));
    return poseStanding({
      ankle: { x: 0.56, y: 0.88 },
      kneeAngle: 172,
      trunkLean: lean,
      toeSign: -1,
      spread: 0.03,
      farVis: 0.34,
      elbowAngle: elbow,
      armFromDown: fromDown,
    });
  });
}

function plankFrames(variant: SynthVariant): PoseFrame[] {
  const sag = variant === 'fault' ? 0.1 : 0;
  return clip(5200, () => horizontalPose(sag, 168));
}

function clip(totalMs: number, at: (tMs: number) => Landmark[]): PoseFrame[] {
  const frames: PoseFrame[] = [];
  const dt = 1000 / FPS;
  for (let t = 0; t <= totalMs + 1e-6; t += dt) {
    frames.push({ tMs: Math.round(t), people: [at(t)] });
  }
  return frames;
}

function valueAt(tMs: number, rest: number, peak: number): number {
  if (tMs < LEAD) return rest;
  if (tMs >= LEAD + REPS * REP_MS) return rest;
  const u = ((tMs - LEAD) % REP_MS) / REP_MS;
  if (u < 0.14) return rest;
  if (u < 0.42) return lerp(rest, peak, smooth((u - 0.14) / 0.28));
  if (u < 0.68) return peak;
  return lerp(peak, rest, smooth((u - 0.68) / 0.32));
}

function poseStanding(opts: {
  ankle: Pt;
  kneeAngle: number;
  trunkLean: number;
  toeSign: number;
  spread: number;
  farVis: number;
  elbowAngle: number;
  armFromDown: number;
  kneePull?: number;
}): Landmark[] {
  const near = 0.99;
  const leg = placeLeg(opts.ankle, opts.kneeAngle, 0.18, 0.18, opts.toeSign);
  const shoulder = placeShoulder(leg.hip, opts.trunkLean, 0.22, opts.toeSign);
  const ear = { x: shoulder.x + opts.toeSign * 0.02, y: shoulder.y - 0.09 };
  const arm = jointChain(shoulder, opts.armFromDown, opts.toeSign < 0 ? 1 : -1, 0.12, opts.elbowAngle, 0.12, 1);
  const lms = blank();
  put(lms, LM.nose, { x: ear.x + opts.toeSign * 0.05, y: ear.y + 0.01 }, near);
  put(lms, LM.leftEar, ear, near);
  put(lms, LM.leftShoulder, shoulder, near);
  put(lms, LM.leftElbow, arm.joint, near);
  put(lms, LM.leftWrist, arm.end, near);
  put(lms, LM.leftHip, leg.hip, near);
  put(lms, LM.leftKnee, leg.knee, near);
  put(lms, LM.leftAnkle, opts.ankle, near);
  put(lms, LM.leftHeel, { x: opts.ankle.x - opts.toeSign * 0.03, y: opts.ankle.y + 0.015 }, near);
  put(lms, LM.leftFoot, { x: opts.ankle.x + opts.toeSign * 0.07, y: opts.ankle.y + 0.02 }, near);
  copyRight(lms, opts.spread, opts.farVis);
  if (opts.kneePull) pullKnees(lms, opts.kneePull);
  return lms;
}

function poseLunge(frontKnee: number, trunkLean: number): Landmark[] {
  const toeSign = -1;
  const near = 0.99;
  const ankle = { x: 0.46, y: 0.86 };
  const front = placeLeg(ankle, frontKnee, 0.18, 0.18, toeSign);
  const rear = legFromHip(front.hip, 170, toeSign);
  const shoulder = placeShoulder(front.hip, trunkLean, 0.22, toeSign);
  const ear = { x: shoulder.x + toeSign * 0.02, y: shoulder.y - 0.09 };
  const arm = jointChain(shoulder, 16, 1, 0.12, 168, 0.12, 1);
  const lms = blank();
  put(lms, LM.nose, { x: ear.x - 0.05, y: ear.y + 0.01 }, near);
  put(lms, LM.leftEar, ear, near);
  put(lms, LM.leftShoulder, shoulder, near);
  put(lms, LM.leftElbow, arm.joint, near);
  put(lms, LM.leftWrist, arm.end, near);
  put(lms, LM.leftHip, front.hip, near);
  put(lms, LM.leftKnee, front.knee, near);
  put(lms, LM.leftAnkle, ankle, near);
  put(lms, LM.leftFoot, { x: ankle.x - 0.07, y: ankle.y + 0.02 }, near);
  put(lms, LM.leftHeel, { x: ankle.x + 0.03, y: ankle.y + 0.015 }, near);
  put(lms, LM.rightEar, { x: ear.x + 0.03, y: ear.y }, 0.4);
  put(lms, LM.rightShoulder, { x: shoulder.x + 0.03, y: shoulder.y }, 0.4);
  put(lms, LM.rightElbow, { x: arm.joint.x + 0.03, y: arm.joint.y }, 0.4);
  put(lms, LM.rightWrist, { x: arm.end.x + 0.03, y: arm.end.y }, 0.4);
  put(lms, LM.rightHip, { x: front.hip.x + 0.03, y: front.hip.y }, 0.9);
  put(lms, LM.rightKnee, rear.knee, 0.9);
  put(lms, LM.rightAnkle, rear.ankle, 0.9);
  put(lms, LM.rightFoot, { x: rear.ankle.x - 0.06, y: rear.ankle.y + 0.02 }, 0.9);
  put(lms, LM.rightHeel, { x: rear.ankle.x + 0.02, y: rear.ankle.y + 0.02 }, 0.9);
  return lms;
}

function horizontalPose(sag: number, elbowAngle: number): Landmark[] {
  const near = 0.99;
  const shoulder = { x: 0.32, y: 0.42 };
  const hip = { x: 0.52, y: 0.42 + sag };
  const ankle = { x: 0.76, y: 0.42 };
  const ear = { x: 0.24, y: 0.33 };
  const fromDown = lerp(12, 62, clamp((168 - elbowAngle) / 98, 0, 1));
  const arm = jointChain(shoulder, fromDown, 1, 0.12, elbowAngle, 0.11, 1);
  const lms = blank();
  put(lms, LM.nose, { x: ear.x - 0.04, y: ear.y }, near);
  put(lms, LM.leftEar, ear, near);
  put(lms, LM.leftShoulder, shoulder, near);
  put(lms, LM.leftElbow, arm.joint, near);
  put(lms, LM.leftWrist, arm.end, near);
  put(lms, LM.leftHip, hip, near);
  put(lms, LM.leftKnee, { x: 0.64, y: 0.42 + sag * 0.35 }, near);
  put(lms, LM.leftAnkle, ankle, near);
  put(lms, LM.leftFoot, { x: 0.82, y: 0.44 }, near);
  put(lms, LM.leftHeel, { x: 0.78, y: 0.45 }, near);
  copyRight(lms, 0.03, 0.34);
  return lms;
}

function placeLeg(ankle: Pt, kneeAngle: number, shank: number, thigh: number, toeSign: number): { knee: Pt; hip: Pt } {
  const bend = ((180 - kneeAngle) * Math.PI) / 180;
  const shinTilt = bend * 0.5;
  const knee = {
    x: ankle.x + toeSign * Math.sin(shinTilt) * shank,
    y: ankle.y - Math.cos(shinTilt) * shank,
  };
  const ux = (ankle.x - knee.x) / Math.max(shank, 1e-6);
  const uy = (ankle.y - knee.y) / Math.max(shank, 1e-6);
  const rot = (kneeAngle * Math.PI) / 180;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const r1 = { x: c * ux - s * uy, y: s * ux + c * uy };
  const r2 = { x: c * ux + s * uy, y: -s * ux + c * uy };
  const dir = r1.y < r2.y ? r1 : r2;
  return { knee, hip: { x: knee.x + dir.x * thigh, y: knee.y + dir.y * thigh } };
}

function placeShoulder(hip: Pt, leanDeg: number, torso: number, toeSign: number): Pt {
  const rad = (leanDeg * Math.PI) / 180;
  return { x: hip.x + toeSign * Math.sin(rad) * torso, y: hip.y - Math.cos(rad) * torso };
}

function legFromHip(hip: Pt, kneeAngle: number, toeSign: number): { knee: Pt; ankle: Pt } {
  const chain = jointChain(hip, 6, toeSign, 0.18, kneeAngle, 0.18, 1);
  return { knee: chain.joint, ankle: chain.end };
}

function jointChain(
  root: Pt,
  fromDownDeg: number,
  lateral: number,
  seg1: number,
  angleAtJoint: number,
  seg2: number,
  bendSign: number,
): { joint: Pt; end: Pt } {
  const a = (fromDownDeg * Math.PI) / 180;
  const joint = {
    x: root.x + lateral * Math.sin(a) * seg1,
    y: root.y + Math.cos(a) * seg1,
  };
  const ul = Math.hypot(root.x - joint.x, root.y - joint.y) || 1;
  const nx = (root.x - joint.x) / ul;
  const ny = (root.y - joint.y) / ul;
  const rot = (bendSign * angleAtJoint * Math.PI) / 180;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return {
    joint,
    end: {
      x: joint.x + (c * nx - s * ny) * seg2,
      y: joint.y + (s * nx + c * ny) * seg2,
    },
  };
}

function solveLean(targetHip: number, kneeAngle: number, toeSign: number): number {
  let best = 12;
  let bestErr = Number.POSITIVE_INFINITY;
  const consider = (lean: number) => {
    const err = Math.abs(measureHip(kneeAngle, lean, toeSign) - targetHip);
    if (err < bestErr) {
      bestErr = err;
      best = lean;
    }
  };
  for (let lean = 0; lean <= 88; lean += 4) consider(lean);
  for (let lean = best - 4; lean <= best + 4; lean += 0.5) consider(lean);
  return best;
}

function measureHip(kneeAngle: number, lean: number, toeSign: number): number {
  const leg = placeLeg({ x: 0, y: 0 }, kneeAngle, 0.18, 0.18, toeSign);
  const shoulder = placeShoulder(leg.hip, lean, 0.22, toeSign);
  return angleDeg(shoulder, leg.hip, leg.knee);
}

function copyRight(lms: Landmark[], spread: number, farVis: number): void {
  const pairs: Array<[number, number]> = [
    [LM.leftEar, LM.rightEar],
    [LM.leftShoulder, LM.rightShoulder],
    [LM.leftElbow, LM.rightElbow],
    [LM.leftWrist, LM.rightWrist],
    [LM.leftHip, LM.rightHip],
    [LM.leftKnee, LM.rightKnee],
    [LM.leftAnkle, LM.rightAnkle],
    [LM.leftHeel, LM.rightHeel],
    [LM.leftFoot, LM.rightFoot],
  ];
  for (const [left, right] of pairs) {
    const source = lms[left];
    if (!source) continue;
    lms[right] = { ...source, x: source.x + spread, visibility: farVis };
  }
}

function pullKnees(lms: Landmark[], pixels: number): void {
  const leftHip = lms[LM.leftHip];
  const rightHip = lms[LM.rightHip];
  if (!leftHip || !rightHip || pixels <= 0) return;
  const mid = (leftHip.x + rightHip.x) / 2;
  for (const index of [LM.leftKnee, LM.rightKnee]) {
    const knee = lms[index];
    if (!knee) continue;
    const delta = mid - knee.x;
    const step = Math.min(Math.abs(delta), pixels);
    lms[index] = { ...knee, x: knee.x + Math.sign(delta || 1) * step };
  }
}

function blank(): Landmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
}

function put(lms: Landmark[], index: number, pt: Pt, visibility: number): void {
  lms[index] = { x: pt.x, y: pt.y, z: 0, visibility };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function smooth(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

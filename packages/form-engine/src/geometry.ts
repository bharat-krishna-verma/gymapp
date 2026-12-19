export interface Point {
  x: number;
  y: number;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Interior angle at `b`, in degrees. Invariant to translation and scale. */
export function angleDeg(a: Point, b: Point, c: Point): number {
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const ab = Math.hypot(abx, aby);
  const cb = Math.hypot(cbx, cby);
  if (ab < 1e-8 || cb < 1e-8) return Number.NaN;
  const cos = Math.min(1, Math.max(-1, (abx * cbx + aby * cby) / (ab * cb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Angle between the from→to vector and upright. 0 is vertical, 90 is flat. */
export function angleToVerticalDeg(from: Point, to: Point): number {
  const vx = to.x - from.x;
  const vy = to.y - from.y;
  const mag = Math.hypot(vx, vy);
  if (mag < 1e-8) return Number.NaN;
  const cos = Math.min(1, Math.max(-1, -vy / mag));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Signed distance from `joint` to the line through `from` → `to`.
 * Positive means the joint sits toward image-down from that line
 * (hip sag in a side-on plank or push-up).
 */
export function signedLineOffset(from: Point, to: Point, joint: Point): number {
  const vx = to.x - from.x;
  const vy = to.y - from.y;
  const len = Math.hypot(vx, vy);
  if (len < 1e-8) return Number.NaN;
  const cross = vx * (joint.y - from.y) - vy * (joint.x - from.x);
  return cross / len;
}

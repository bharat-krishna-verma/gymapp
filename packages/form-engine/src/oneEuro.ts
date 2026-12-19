import type { Landmark } from './types';

export interface OneEuroOptions {
  minCutoff: number;
  beta: number;
  dCutoff: number;
}

/**
 * One Euro filter. `tMs` is milliseconds. Higher cutoff means less lag,
 * which matters more than silky landmarks when a rep is being timed.
 */
export class OneEuroFilter {
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev: number | null = null;

  constructor(private readonly options: OneEuroOptions) {}

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = null;
  }

  filter(tMs: number, x: number): number {
    if (this.tPrev === null || this.xPrev === null) {
      this.tPrev = tMs;
      this.xPrev = x;
      return x;
    }
    const dt = Math.max((tMs - this.tPrev) / 1000, 1e-3);
    const dx = (x - this.xPrev) / dt;
    const dxHat = this.lerp(dx, this.dxPrev, this.alpha(dt, this.options.dCutoff));
    const cutoff = this.options.minCutoff + this.options.beta * Math.abs(dxHat);
    const xHat = this.lerp(x, this.xPrev, this.alpha(dt, cutoff));
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = tMs;
    return xHat;
  }

  private alpha(dt: number, cutoff: number): number {
    const tau = 1 / (2 * Math.PI * Math.max(cutoff, 1e-3));
    return 1 / (1 + tau / dt);
  }

  private lerp(x: number, prev: number, alpha: number): number {
    return alpha * x + (1 - alpha) * prev;
  }
}

function paramsFor(index: number): OneEuroOptions {
  if (index >= 13 && index <= 22) return { minCutoff: 1.8, beta: 0.06, dCutoff: 1 };
  if (index >= 25) return { minCutoff: 1.6, beta: 0.05, dCutoff: 1 };
  return { minCutoff: 1.4, beta: 0.04, dCutoff: 1 };
}

export class LandmarkSmoother {
  private filters: OneEuroFilter[][];
  private last: Landmark[] | null = null;

  constructor() {
    this.filters = Array.from({ length: 33 }, (_, index) => {
      const options = paramsFor(index);
      return [0, 1, 2].map(() => new OneEuroFilter(options));
    });
  }

  reset(): void {
    this.last = null;
    for (const group of this.filters) {
      for (const filter of group) filter.reset();
    }
  }

  apply(tMs: number, input: Landmark[]): Landmark[] {
    const out: Landmark[] = [];
    for (let i = 0; i < 33; i++) {
      const lm = input[i] ?? { x: 0, y: 0, z: 0, visibility: 0 };
      const prev = this.last?.[i];
      let x = lm.x;
      let y = lm.y;
      let z = lm.z;
      if (prev && lm.visibility < 0.15) {
        x = prev.x;
        y = prev.y;
        z = prev.z;
      } else if (prev) {
        const jump = Math.hypot(x - prev.x, y - prev.y);
        if (jump > 0.45) {
          x = prev.x;
          y = prev.y;
          z = prev.z;
        }
      }
      const filters = this.filters[i];
      if (!filters) continue;
      const next: Landmark = {
        x: filters[0]!.filter(tMs, x),
        y: filters[1]!.filter(tMs, y),
        z: filters[2]!.filter(tMs, z),
        visibility: lm.visibility,
      };
      out.push(next);
    }
    this.last = out;
    return out;
  }
}

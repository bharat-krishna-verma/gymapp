import { POSE_CONNECTIONS, type JointTone, type Landmark } from '@gymcoach/form-engine';

export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  landmarks: Landmark[],
  tones: Record<number, JointTone>,
  mapPoint: (x: number, y: number) => { x: number; y: number },
  width: number,
  height: number,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [start, end] of POSE_CONNECTIONS) {
    const a = landmarks[start];
    const b = landmarks[end];
    if (!a || !b || a.visibility < 0.5 || b.visibility < 0.5) continue;
    const p1 = mapPoint(a.x, a.y);
    const p2 = mapPoint(b.x, b.y);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.strokeStyle = toneColor(worse(tones[start], tones[end]));
    ctx.lineWidth = 5;
    ctx.stroke();
  }
  landmarks.forEach((landmark, index) => {
    if (landmark.visibility < 0.5) return;
    if (!POSE_CONNECTIONS.some(([a, b]) => a === index || b === index)) return;
    const point = mapPoint(landmark.x, landmark.y);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = toneColor(tones[index]);
    ctx.fill();
  });
}

export function coverPoint(
  x: number,
  y: number,
  videoW: number,
  videoH: number,
  boxW: number,
  boxH: number,
  mirror: boolean,
): { x: number; y: number } {
  const nx = mirror ? 1 - x : x;
  const scale = Math.max(boxW / Math.max(videoW, 1), boxH / Math.max(videoH, 1));
  const drawnW = videoW * scale;
  const drawnH = videoH * scale;
  return {
    x: (boxW - drawnW) / 2 + nx * drawnW,
    y: (boxH - drawnH) / 2 + y * drawnH,
  };
}

export function fitCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; width: number; height: number } | null {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const bitmapW = Math.round(width * dpr);
  const bitmapH = Math.round(height * dpr);
  if (canvas.width !== bitmapW || canvas.height !== bitmapH) {
    canvas.width = bitmapW;
    canvas.height = bitmapH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width, height };
}

function toneColor(tone: JointTone | undefined): string {
  if (tone === 'red') return '#ff513a';
  if (tone === 'amber') return '#ffb020';
  if (tone === 'dim') return 'rgba(243,240,232,0.45)';
  return '#c6f25a';
}

function worse(a: JointTone | undefined, b: JointTone | undefined): JointTone | undefined {
  const rank: Record<JointTone, number> = { dim: 0, green: 1, amber: 2, red: 3 };
  if (!a) return b;
  if (!b) return a;
  return rank[a] >= rank[b] ? a : b;
}

import { alpha, mix } from './color';
import { blend, css, type Rgb } from './paint-colors';
import type { Bead } from './patterns';
import type { Colors } from './plan';
import { rng } from './rng';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export function trace(ctx: Ctx, pts: [number, number][]) {
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  }
  ctx.lineTo(...pts[pts.length - 1]);
}

const LIGHT: Rgb = [-0.498, -0.647, 0.577];
const SHADOW: Rgb = [112, 35, 154];

export function bead(ctx: Ctx, { r, n, shade }: Bead, x: number, y: number, cos: number, sin: number, color: Rgb) {
  const nx = n[0] * cos - n[1] * sin, ny = n[0] * sin + n[1] * cos;
  const light = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + n[2] * LIGHT[2]) * shade, k = 0.36 + light * 0.94;
  const c = blend(color, SHADOW, Math.max(0, 0.5 - light) * 0.9);
  ctx.beginPath();
  ctx.arc(x + r * 0.18, y + r * 0.3, r * 1.05, 0, TAU);
  ctx.fillStyle = 'rgba(6,4,14,.38)';
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.42, r * 0.1, x, y, r);
  g.addColorStop(0, css(blend(c, [255, 255, 255], 0.28), k * 1.12));
  g.addColorStop(0.55, css(c, k * 0.92));
  g.addColorStop(1, css(c, k * 0.48));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = g;
  ctx.fill();
}

export function background(ctx: Ctx, w: number, h: number, { bg, ground: { kind, angle, seed, glow } }: Colors) {
  ctx.fillStyle = bg[0];
  if (kind === 'linear' || kind === 'radial') {
    const a = (angle / 180) * Math.PI, dx = Math.cos(a), dy = Math.sin(a), half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    const fade = kind === 'linear'
      ? ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half)
      : ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
    for (let i = 0; i <= 10; i++) fade.addColorStop(i / 10, mix(bg[0], bg[1], i / 10));
    ctx.fillStyle = fade;
  }
  ctx.fillRect(0, 0, w, h);
  if (kind !== 'mood') return;
  const r = rng(`${seed}:paint`), reach = Math.max(w, h);
  const light = (color: string, strength: number, size: number) => {
    const x = r() * w, y = r() * h, g = ctx.createRadialGradient(x, y, 0, x, y, reach * size);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, alpha(color, strength * (1 - i / 6) ** 1.6));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  light(bg[1], 1, 0.95);
  light(bg[1], 0.8, 0.7);
  if (glow) { r(); light(glow, 0.55, 0.75); }
}

/** Film-like grain. The tile covers a fixed number of units, so it looks the same at every size. */
export function grain(ctx: Ctx, w: number, h: number, amount: number, seed: string) {
  if (!amount) return;
  const size = 512, r = rng(`${seed}:grain`);
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const tctx = tile.getContext('2d')!, img = tctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = (r() + r()) * 127.5;
    img.data[i + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat')!;
  pattern.setTransform(new DOMMatrix().scale(140 / size));
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = amount * 0.45;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

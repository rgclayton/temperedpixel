import { alpha, mix } from './color';
import type { Family } from './recipe';
import { int, range, rng, type Rng } from './rng';

export type Ctx = CanvasRenderingContext2D;

export interface Paint {
  a: string;
  b: string;
  c: string;
  line: string;
  paper: string;
  /** 0 is flat color, 1 is a full gradient */
  gradient: number;
}

const TAU = Math.PI * 2;

/** Lit-from-above radial gradient for a shape of radius `r`. */
function glow(ctx: Ctx, color: string, to: string, p: Paint, r = 1) {
  const g = ctx.createRadialGradient(-0.25 * r, -0.3 * r, 0, 0, 0, r * 1.05);
  g.addColorStop(0, mix(color, p.paper, 0.5 * p.gradient));
  g.addColorStop(0.45, color);
  g.addColorStop(1, mix(color, to, 0.75 * p.gradient));
  return g;
}

function along(ctx: Ctx, from: string, to: string, p: Paint, y0 = 0, y1 = -1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, mix(from, to, 0.5 - 0.5 * p.gradient));
  g.addColorStop(1, mix(from, to, 0.5 + 0.5 * p.gradient));
  return g;
}

function disc(ctx: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function petal(ctx: Ctx, len: number, w: number, from = 0) {
  ctx.beginPath();
  ctx.moveTo(0, -from);
  ctx.bezierCurveTo(w, -from - (len - from) * 0.25, w * 0.95, -len * 0.88, 0, -len);
  ctx.bezierCurveTo(-w * 0.95, -len * 0.88, -w, -from - (len - from) * 0.25, 0, -from);
}

function smooth(ctx: Ctx, pts: [number, number][]) {
  const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  ctx.beginPath();
  ctx.moveTo(...mid(pts[pts.length - 1], pts[0]));
  pts.forEach((pt, i) => ctx.quadraticCurveTo(pt[0], pt[1], ...mid(pt, pts[(i + 1) % pts.length])));
  ctx.closePath();
}

export function blobPoints(r: Rng, wobble = 0.35): [number, number][] {
  const n = int(r, 7, 11);
  return Array.from({ length: n }, (_, i) => {
    const d = 1 - r() * wobble;
    return [Math.cos((i / n) * TAU) * d * 1.05, Math.sin((i / n) * TAU) * d * 1.05];
  });
}

export const blobPath = (ctx: Ctx, pts: [number, number][]) => smooth(ctx, pts);

type Draw = (ctx: Ctx, p: Paint, r: Rng) => void;

const bloom: Draw = (ctx, p, r) => {
  const n = int(r, 5, 12), layers = int(r, 2, 4);
  const colors = [p.a, p.b, p.c, p.a];
  const width = range(r, 0.9, 1.5) * (2.2 / n);
  for (let l = 0; l < layers; l++) {
    const len = 1 - l * (0.72 / layers);
    const fill = along(ctx, colors[l + 1] ?? p.b, colors[l], p, 0, -len);
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.rotate(((i + (l % 2) / 2) / n) * TAU);
      petal(ctx, len, width * len);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 0.012;
      ctx.strokeStyle = alpha(p.line, 0.55);
      ctx.stroke();
      ctx.beginPath();
      for (let v = -1; v <= 1; v++) {
        ctx.moveTo(0, -len * 0.25);
        ctx.quadraticCurveTo(v * width * len * 0.35, -len * 0.5, v * width * len * 0.18, -len * 0.8);
      }
      ctx.lineWidth = 0.008;
      ctx.strokeStyle = alpha(p.line, 0.35);
      ctx.stroke();
      ctx.restore();
    }
  }
  disc(ctx, 0, 0, 0.19, glow(ctx, p.c, p.line, p, 0.19));
  const seeds = 14;
  for (let i = 0; i < seeds; i++) {
    const a = i * 2.39996, d = 0.15 * Math.sqrt(i / seeds);
    disc(ctx, Math.cos(a) * d, Math.sin(a) * d, 0.014, p.paper);
  }
};

const eye: Draw = (ctx, p, r) => {
  const lashes = int(r, 9, 17), tall = range(r, 0.45, 0.62);
  ctx.lineCap = 'round';
  ctx.strokeStyle = p.line;
  for (let i = 0; i < lashes; i++) {
    const t = (i + 0.5) / lashes, x = (t - 0.5) * 1.7;
    const y = -tall * Math.sin(t * Math.PI) * 0.95;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x * 1.12, y - 0.16, x * 1.3, y - 0.12 - 0.22 * Math.sin(t * Math.PI));
    ctx.lineWidth = 0.032;
    ctx.stroke();
  }
  const lid = (k: number) => {
    ctx.beginPath();
    ctx.moveTo(-k, 0);
    ctx.quadraticCurveTo(0, -tall * 2 * k, k, 0);
    ctx.quadraticCurveTo(0, tall * 2 * k, -k, 0);
    ctx.closePath();
  };
  lid(1);
  ctx.fillStyle = glow(ctx, p.a, p.b, p);
  ctx.fill();
  ctx.save();
  lid(0.84);
  ctx.fillStyle = p.paper;
  ctx.fill();
  ctx.clip();
  const ir = tall * 0.78;
  const iris = ctx.createRadialGradient(0, 0, ir * 0.25, 0, 0, ir);
  iris.addColorStop(0, p.c);
  iris.addColorStop(0.65, mix(p.c, p.b, p.gradient));
  iris.addColorStop(1, p.line);
  disc(ctx, 0, 0, ir, iris);
  ctx.beginPath();
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU, e = range(r, 0.72, 0.94);
    ctx.moveTo(Math.cos(a) * ir * 0.45, Math.sin(a) * ir * 0.45);
    ctx.lineTo(Math.cos(a) * ir * e, Math.sin(a) * ir * e);
  }
  ctx.lineWidth = 0.01;
  ctx.strokeStyle = alpha(p.paper, 0.5);
  ctx.stroke();
  disc(ctx, 0, 0, ir * 0.42, p.line);
  disc(ctx, ir * 0.3, -ir * 0.34, ir * 0.16, p.paper);
  ctx.restore();
  lid(0.84);
  ctx.lineWidth = 0.03;
  ctx.strokeStyle = p.line;
  ctx.stroke();
};

const blob: Draw = (ctx, p, r) => {
  const pts = blobPoints(r), rings = int(r, 2, 5);
  smooth(ctx, pts);
  ctx.fillStyle = glow(ctx, p.a, p.b, p);
  ctx.fill();
  for (let i = 1; i <= rings; i++) {
    const k = 1 - i * (0.75 / rings);
    ctx.save();
    ctx.scale(k, k);
    smooth(ctx, pts);
    if (i % 2) { ctx.fillStyle = alpha(i % 4 === 1 ? p.b : p.c, 0.75); ctx.fill(); }
    ctx.lineWidth = 0.018 / k;
    ctx.strokeStyle = alpha(p.paper, 0.6);
    ctx.stroke();
    ctx.restore();
  }
};

const rings: Draw = (ctx, p, r) => {
  const n = int(r, 4, 8), colors = [p.a, p.paper, p.b, p.c, p.line];
  const start = int(r, 0, 4);
  for (let i = 0; i < n; i++) {
    const rad = 1 - i / n;
    disc(ctx, 0, 0, rad, glow(ctx, colors[(start + i) % colors.length], p.b, p, rad));
  }
  const dots = int(r, 14, 30), at = 1 - 0.5 / n;
  for (let i = 0; i < dots; i++) disc(ctx, Math.cos((i / dots) * TAU) * at, Math.sin((i / dots) * TAU) * at, 0.022, p.line);
};

const rays: Draw = (ctx, p, r) => {
  const n = int(r, 10, 24), inner = range(r, 0.25, 0.45), long = range(r, 0.6, 0.85);
  const fills = [along(ctx, p.a, p.b, p), along(ctx, p.c, p.a, p)];
  for (let i = 0; i < n * 2; i++) {
    ctx.save();
    ctx.rotate((i / (n * 2)) * TAU);
    const w = (Math.PI / (n * 2)) * 0.95, len = i % 2 ? long : 1;
    ctx.beginPath();
    ctx.moveTo(-w * inner, -inner * 0.9);
    ctx.lineTo(0, -len);
    ctx.lineTo(w * inner, -inner * 0.9);
    ctx.lineTo(w * 1.1, -len * 0.62);
    ctx.lineTo(0, -len);
    ctx.lineTo(-w * 1.1, -len * 0.62);
    ctx.closePath();
    ctx.fillStyle = fills[i % 2];
    ctx.fill();
    ctx.restore();
  }
  disc(ctx, 0, 0, inner, glow(ctx, p.b, p.line, p, inner));
  disc(ctx, 0, 0, inner * 0.68, p.paper);
  disc(ctx, 0, 0, inner * 0.5, glow(ctx, p.c, p.a, p, inner * 0.5));
};

const nest: Draw = (ctx, p, r) => {
  const sides = int(r, 3, 6), n = int(r, 7, 13), twist = range(r, 0.06, 0.2) * (r() < 0.5 ? -1 : 1);
  const colors = [p.a, p.b, p.paper, p.c];
  let k = 1;
  for (let i = 0; i < n; i++) {
    ctx.save();
    ctx.rotate(i * twist);
    ctx.beginPath();
    for (let s = 0; s < sides; s++) ctx.lineTo(Math.sin((s / sides) * TAU) * k, -Math.cos((s / sides) * TAU) * k);
    ctx.closePath();
    ctx.fillStyle = along(ctx, colors[i % 4], mix(colors[i % 4], p.b, 0.6), p, k, -k);
    ctx.fill();
    ctx.restore();
    // The largest polygon that still fits inside the last one once twisted
    k *= Math.cos(Math.PI / sides) / Math.cos(Math.PI / sides - Math.abs(twist));
    k *= 0.93;
  }
};

const scales: Draw = (ctx, p, r) => {
  const n = int(r, 4, 7), spread = range(r, 0.5, 1) * Math.PI;
  const colors = [p.a, p.b, p.c, p.paper];
  ctx.translate(0, 0.45);
  for (let i = 0; i < n; i++) {
    const rad = 1.4 * (1 - i / n);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, rad, -Math.PI / 2 - spread / 2, -Math.PI / 2 + spread / 2);
    ctx.closePath();
    ctx.fillStyle = glow(ctx, colors[i % 4], p.b, p, rad);
    ctx.fill();
  }
};

const gem: Draw = (ctx, p, r) => {
  const n = int(r, 6, 10), squash = range(r, 0.65, 1);
  const at = (i: number, k: number) => [Math.cos((i / n) * TAU) * k * squash, Math.sin((i / n) * TAU) * k] as const;
  const tones = [p.a, p.b, p.c, mix(p.a, p.paper, 0.45), mix(p.b, p.line, 0.35)];
  const face = (pts: (readonly [number, number])[], tone: string) => {
    ctx.beginPath();
    pts.forEach((pt) => ctx.lineTo(...pt));
    ctx.closePath();
    ctx.fillStyle = tone;
    ctx.fill();
    ctx.lineWidth = 0.012;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = alpha(p.paper, 0.55);
    ctx.stroke();
  };
  for (let i = 0; i < n; i++) {
    face([at(i, 1), at(i + 1, 1), at(i + 0.5, 0.58)], tones[int(r, 0, 4)]);
    face([at(i - 0.5, 0.58), at(i + 0.5, 0.58), at(i, 1)], tones[int(r, 0, 4)]);
    face([at(i - 0.5, 0.58), at(i + 0.5, 0.58), [0, 0]], tones[int(r, 0, 4)]);
  }
};

const fern: Draw = (ctx, p, r) => {
  const n = int(r, 8, 14), bend = range(r, -0.5, 0.5);
  const at = (t: number) => [bend * t * t, 1 - 2 * t] as const;
  const fill = along(ctx, p.a, p.b, p, 0, -0.55);
  ctx.beginPath();
  ctx.moveTo(...at(0));
  ctx.quadraticCurveTo(0, 0, ...at(1));
  ctx.lineWidth = 0.035;
  ctx.lineCap = 'round';
  ctx.strokeStyle = p.c;
  ctx.stroke();
  for (let i = 0; i <= n; i++) {
    const t = 0.12 + (i / n) * 0.88, size = 0.62 * Math.sin(Math.PI * (0.18 + t * 0.78));
    for (const side of i === n ? [0] : [-1, 1]) {
      ctx.save();
      ctx.translate(...at(t));
      ctx.rotate(side * 1.05 + bend * t);
      petal(ctx, Math.max(0.12, size), 0.1);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 0.01;
      ctx.strokeStyle = alpha(p.line, 0.4);
      ctx.stroke();
      ctx.restore();
    }
  }
};

const paisley: Draw = (ctx, p, r) => {
  const flip = r() < 0.5 ? -1 : 1;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(0.5, -1);
    ctx.bezierCurveTo(-0.05, -0.95, -0.75, -0.35, -0.7, 0.32);
    ctx.bezierCurveTo(-0.66, 0.86, -0.12, 1.02, 0.24, 0.86);
    ctx.bezierCurveTo(0.8, 0.6, 0.78, -0.1, 0.32, -0.32);
    ctx.bezierCurveTo(0.08, -0.46, 0.12, -0.8, 0.5, -1);
    ctx.closePath();
  };
  ctx.scale(flip, 1);
  [p.a, p.paper, p.b, p.c].forEach((color, i) => {
    const k = 1 - i * 0.2;
    ctx.save();
    ctx.translate(0, i * 0.07);
    ctx.scale(k, k);
    path();
    ctx.fillStyle = glow(ctx, color, p.b, p);
    ctx.fill();
    ctx.restore();
  });
  const n = int(r, 6, 9);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    disc(ctx, Math.cos(a) * 0.17 - 0.02, 0.36 + Math.sin(a) * 0.17, 0.035, p.paper);
  }
  disc(ctx, -0.02, 0.36, 0.08, p.line);
};

const beads: Draw = (ctx, p, r) => {
  const n = int(r, 7, 13), turn = range(r, 1.4, 4.5);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), a = t * turn, d = 0.86 - t * 0.5, size = 0.15 * (1 - t * 0.72);
    ctx.save();
    ctx.translate(Math.cos(a) * d, Math.sin(a) * d);
    disc(ctx, 0, 0, size, glow(ctx, [p.a, p.b, p.c][i % 3], p.line, p, size));
    disc(ctx, -size * 0.3, -size * 0.35, size * 0.2, p.paper);
    ctx.restore();
  }
};

const mushroom: Draw = (ctx, p, r) => {
  const w = range(r, 0.7, 0.98), lean = range(r, -0.15, 0.15);
  ctx.beginPath();
  ctx.moveTo(-0.16, -0.12);
  ctx.quadraticCurveTo(-0.1, 0.5, -0.26 + lean, 1);
  ctx.quadraticCurveTo(lean, 1.08, 0.26 + lean, 1);
  ctx.quadraticCurveTo(0.1, 0.5, 0.16, -0.12);
  ctx.closePath();
  ctx.fillStyle = along(ctx, mix(p.paper, p.c, 0.45), p.paper, p, 1, -0.1);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -0.08, w * 0.96, 0.17, 0, 0, TAU);
  ctx.fillStyle = mix(p.c, p.line, 0.3);
  ctx.fill();
  ctx.beginPath();
  for (let i = -8; i <= 8; i++) { ctx.moveTo(i * 0.018, -0.1); ctx.lineTo((i / 8) * w * 0.86, -0.02); }
  ctx.lineWidth = 0.012;
  ctx.strokeStyle = alpha(p.paper, 0.55);
  ctx.stroke();
  const cap = () => {
    ctx.beginPath();
    ctx.moveTo(-w, -0.08);
    ctx.bezierCurveTo(-w, -0.72, -0.42, -1, 0, -1);
    ctx.bezierCurveTo(0.42, -1, w, -0.72, w, -0.08);
    ctx.quadraticCurveTo(0, -0.26, -w, -0.08);
    ctx.closePath();
  };
  cap();
  ctx.fillStyle = along(ctx, p.b, p.a, p, -0.1, -1);
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let i = 0; i < 9; i++) {
    const x = range(r, -0.85, 0.85) * w, y = range(r, -0.95, -0.25), s = range(r, 0.05, 0.13);
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * 0.75, x * 0.6, 0, TAU);
    ctx.fillStyle = p.paper;
    ctx.fill();
  }
  ctx.restore();
};

const tentacle: Draw = (ctx, p, r) => {
  const curl = range(r, 2.2, 4.6) * (r() < 0.5 ? -1 : 1), steps = 34;
  const pts: [number, number, number][] = [];
  let x = 0, y = 1, a = -Math.PI / 2 - curl * 0.12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([x, y, a]);
    a += (curl / steps) * (0.25 + t * 1.9);
    x += Math.cos(a) * (2.5 / steps) * (1 - t * 0.45);
    y += Math.sin(a) * (2.5 / steps) * (1 - t * 0.45);
  }
  const half = (i: number) => 0.19 * (1 - i / steps) ** 0.8 + 0.008;
  const side = (i: number, k: number) => {
    const [px, py, pa] = pts[i];
    return [px - Math.sin(pa) * half(i) * k, py + Math.cos(pa) * half(i) * k] as const;
  };
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) ctx.lineTo(...side(i, 1));
  for (let i = steps; i >= 0; i--) ctx.lineTo(...side(i, -1));
  ctx.closePath();
  ctx.fillStyle = along(ctx, p.a, p.b, p, 1, -1);
  ctx.fill();
  ctx.lineWidth = 0.014;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = alpha(p.line, 0.6);
  ctx.stroke();
  for (let i = 1; i < steps - 3; i += 2) {
    const [sx, sy] = side(i, 0.45 * Math.sign(curl)), s = half(i) * 0.34;
    disc(ctx, sx, sy, s, p.paper);
    disc(ctx, sx, sy, s * 0.55, p.c);
  }
};

const motifs = { bloom, eye, blob, rings, rays, nest, scales, gem, fern, paisley, beads, mushroom, tentacle };
export type Motif = keyof typeof motifs;

export const familyMotifs: Record<Family, Motif[]> = {
  geometric: ['rings', 'rays', 'nest', 'scales', 'gem'],
  botanical: ['bloom', 'fern', 'paisley', 'beads', 'mushroom', 'bloom'],
  creature: ['eye', 'tentacle', 'blob', 'tentacle'],
};
/** Motifs that hold up at the center of a piece */
export const heroMotifs: Record<Family, Motif[]> = {
  geometric: ['rings', 'rays', 'nest', 'gem'],
  botanical: ['bloom'],
  creature: ['eye'],
};

/** Draw a motif of radius 1 at the origin. */
export function drawMotif(ctx: Ctx, kind: Motif, paint: Paint, seed: string) {
  ctx.save();
  motifs[kind](ctx, paint, rng(seed));
  ctx.restore();
}

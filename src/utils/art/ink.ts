import { noise } from './field';
import { lerp, rng } from './rng';

type Ctx = CanvasRenderingContext2D;
type Point = [number, number];
const TAU = Math.PI * 2;

/** How a hand strays from a perfect drawing. Everything depends on position, so runs of one line still meet. */
export interface Hand {
  bend: (x: number, y: number) => Point;
  /** Times the usual size at this spot. `i` sets one mark apart from its neighbors. */
  swell: (x: number, y: number, i: number) => number;
  amount: number;
}
export function handOf(amount: number, seed: string): Hand {
  const slow = noise(rng(`${seed}:hand`)), press = noise(rng(`${seed}:press`));
  return {
    amount,
    bend: (x, y) => [
      x + amount * (slow(x * 0.019, y * 0.019) * 5 + slow(x * 0.1 + 40, y * 0.1) * 0.9),
      y + amount * (slow(x * 0.019 + 70, y * 0.019 + 30) * 5 + slow(x * 0.1, y * 0.1 + 90) * 0.9),
    ],
    swell: (x, y, i) => Math.max(0.3, 1 + amount * press(x * 0.032 + (i % 97) * 7.3, y * 0.032) * 1.5),
  };
}

export interface Inked { pts: Point[]; normals: Point[]; widths: number[] }
/** Work out a whole line's path and weight, thinning toward loose ends. */
export function ink({ bend, swell, amount }: Hand, pts: Point[], i: number, tapers = true): Inked {
  const path = pts.map(([x, y]) => bend(x, y)), last = path.length - 1;
  const loop = Math.hypot(pts[0][0] - pts[last][0], pts[0][1] - pts[last][1]) < 1;
  const along = [0];
  for (let k = 1; k <= last; k++) along.push(along[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
  const long = along[last], tail = Math.min(26, long * 0.45) || 1;
  return {
    pts: path,
    normals: path.map((_, k) => {
      const a = path[k ? k - 1 : loop ? last - 1 : 0], b = path[k < last ? k + 1 : loop ? 1 : last];
      const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
      return [-dy / d, dx / d];
    }),
    widths: path.map(([x, y], k) => {
      const t = tapers && !loop ? Math.min(1, Math.min(along[k], long - along[k]) / tail) : 1;
      return swell(x, y, i) * lerp(1, 0.12 + 0.88 * Math.sin((t * Math.PI) / 2), Math.min(1, amount * 1.6));
    }),
  };
}

/** Fill part of an inked line with the current fill color. */
export function drawInk(ctx: Ctx, { pts, normals, widths }: Inked, width: number, from = 0, to = pts.length - 1, round = true) {
  if (to <= from) return;
  const side = (k: number, s: number): Point => { const r = (widths[k] * width * s) / 2; return [pts[k][0] + normals[k][0] * r, pts[k][1] + normals[k][1] * r]; };
  const curve = (s: number, a: number, b: number, step: number) => {
    for (let k = a + step; k !== b; k += step) {
      const [x, y] = side(k, s), [u, v] = side(k + step, s);
      ctx.quadraticCurveTo(x, y, (x + u) / 2, (y + v) / 2);
    }
    ctx.lineTo(...side(b, s));
  };
  const cap = (k: number, turn: number) => {
    if (!round) return;
    const a = Math.atan2(normals[k][1], normals[k][0]) + turn;
    ctx.arc(pts[k][0], pts[k][1], (widths[k] * width) / 2, a, a - Math.PI, true);
  };
  ctx.beginPath();
  ctx.moveTo(...side(from, 1));
  curve(1, from, to, 1);
  cap(to, 0);
  ctx.lineTo(...side(to, -1));
  curve(-1, to, from, -1);
  cap(from, Math.PI);
  ctx.closePath();
  ctx.fill();
}

/** A circle as points, for drawing by hand. */
export const ringOf = (x: number, y: number, r: number): Point[] => {
  const n = Math.max(12, Math.ceil(r * 1.6));
  return Array.from({ length: n + 1 }, (_, k) => [x + Math.cos((k / n) * TAU) * r, y + Math.sin((k / n) * TAU) * r]);
};

/** Break up long straight stretches so they can bend. */
export function fine(pts: Point[], most = 6): Point[] {
  return pts.flatMap((p, k): Point[] => {
    if (!k) return [p];
    const [x, y] = pts[k - 1], n = Math.ceil(Math.hypot(p[0] - x, p[1] - y) / most);
    return n < 2 ? [p] : Array.from({ length: n }, (_, j) => [lerp(x, p[0], (j + 1) / n), lerp(y, p[1], (j + 1) / n)]);
  });
}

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
  /** Past 100%, how much it looks scratched into a plate: 0 to 1 */
  rough: number;
  /** Ragged edge on one side of a line, as a share of its width. Below 0 the ink skips. */
  burr: (x: number, y: number, side: number) => number;
}
export function handOf(amount: number, seed: string): Hand {
  const slow = noise(rng(`${seed}:hand`)), press = noise(rng(`${seed}:press`)), rough = Math.max(0, amount - 1);
  amount = Math.min(1, amount);
  const shake = (x: number, y: number) => (rough ? slow(x * 0.33, y * 0.33) * 0.7 * rough : 0);
  return {
    amount, rough,
    // One side cuts clean, the other throws up jagged metal that holds ink
    burr: (x, y, side) => 1 + rough * ((side > 0 ? 0.1 : 0.35) + press(x * 0.9 + side * 50, y * 0.9) * (side > 0 ? 0.8 : 2.4) + Math.max(0, slow(x * 1.7, y * 1.7 + side * 9)) * (side > 0 ? 0.5 : 2) - Math.max(0, press(x * 0.045, y * 0.045 + 60) - 0.16) * 4.5),
    bend: (x, y) => [
      x + amount * (slow(x * 0.019, y * 0.019) * 5 + slow(x * 0.1 + 40, y * 0.1) * 0.9) + shake(x + 20, y),
      y + amount * (slow(x * 0.019 + 70, y * 0.019 + 30) * 5 + slow(x * 0.1, y * 0.1 + 90) * 0.9) + shake(x, y + 20),
    ],
    swell: (x, y, i) => Math.max(0.3, 1 + (amount + rough * 0.5) * press(x * 0.032 + (i % 97) * 7.3, y * 0.032) * 1.5),
  };
}

export interface Inked { pts: Point[]; normals: Point[]; widths: number[]; /** Each edge's own width, when rough */ edges?: [number[], number[]] }
/** Work out a whole line's path and weight, thinning toward loose ends. */
export function ink({ bend, swell, amount, rough, burr }: Hand, pts: Point[], i: number, tapers = true): Inked {
  const path = pts.map(([x, y]) => bend(x, y)), last = path.length - 1;
  const loop = Math.hypot(pts[0][0] - pts[last][0], pts[0][1] - pts[last][1]) < 1;
  const along = [0];
  for (let k = 1; k <= last; k++) along.push(along[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
  const long = along[last], tail = Math.min(26, long * 0.45) || 1;
  const edge = (side: number) => path.map(([x, y]) => Math.max(0, burr(x, y, side)));
  return {
    pts: path, ...(rough ? { edges: [edge(1), edge(-1)] } : {}),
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

/** The same line cut again beside itself, never quite on the first pass. */
export function again({ bend, rough }: Hand, line: Inked, width: number, pass: number): Inked {
  const off = (x: number, y: number) => { const [a, b] = bend(x * 0.7 + pass * 90, y * 0.7); return Math.sin((a - x * 0.7) * 1.3 + (b - y * 0.7) * 0.9 + pass * 2) * (width * 0.5 + 1.3); };
  const thin = Math.min(1, rough * 3) * (0.5 + 0.4 * rough) / Math.max(0.4, width);
  return {
    normals: line.normals, edges: line.edges,
    pts: line.pts.map(([x, y], k): Point => { const d = off(x, y); return [x + line.normals[k][0] * d, y + line.normals[k][1] * d]; }),
    widths: line.widths.map((v) => Math.min(1, v) * thin),
  };
}

/** Fill part of an inked line with the current fill color. */
export function drawInk(ctx: Ctx, { pts, normals, widths, edges }: Inked, width: number, from = 0, to = pts.length - 1, round = true) {
  if (to <= from) return;
  const side = (k: number, s: number): Point => { const r = (widths[k] * width * s * (edges ? edges[s > 0 ? 0 : 1][k] : 1)) / 2; return [pts[k][0] + normals[k][0] * r, pts[k][1] + normals[k][1] * r]; };
  const curve = (s: number, a: number, b: number, step: number) => {
    for (let k = a + step; k !== b; k += step) {
      const [x, y] = side(k, s), [u, v] = side(k + step, s);
      ctx.quadraticCurveTo(x, y, (x + u) / 2, (y + v) / 2);
    }
    ctx.lineTo(...side(b, s));
  };
  const cap = (k: number, turn: number) => {
    if (!round || edges) return;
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

/** Loose scratches in bundles, mostly one way, like a well-used plate. */
export function scratches(seed: string, w: number, h: number, rough: number): { pts: Point[]; width: number; deep: number }[] {
  const r = rng(`${seed}:plate`), lean = r() * Math.PI, out: ReturnType<typeof scratches> = [];
  for (let n = Math.round((w * h * rough) / 2600); n > 0; n--) {
    const a = lean + (r() - 0.5) * (r() < 0.2 ? 3 : 0.5), long = lerp(14, 110, r() ** 2), x = r() * w, y = r() * h, bow = (r() - 0.5) * 0.12;
    const lines = 1 + Math.floor(r() ** 1.5 * 8), gap = lerp(1.6, 4, r()), dx = Math.cos(a), dy = Math.sin(a);
    for (let k = 0; k < lines; k++) {
      const size = long * lerp(0.6, 1, r()), slip = (r() - 0.5) * long * 0.4, steps = Math.ceil(size / 5);
      out.push({
        width: lerp(0.4, 1.4, r() ** 2), deep: lerp(0.45, 1, r()),
        pts: Array.from({ length: steps + 1 }, (_, i): Point => {
          const t = (i / steps - 0.5) * size, u = k * gap + t * t * bow * 0.05;
          return [x + dx * (t + slip) - dy * u, y + dy * (t + slip) + dx * u];
        }),
      });
    }
  }
  return out;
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

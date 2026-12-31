import { noise, type Field } from './field';
import { clamp, lerp, rng, type Rng } from './rng';
import type { ShapeId } from './silhouettes';

const TAU = Math.PI * 2;
type Point = [number, number];

export interface Line { kind: 'line'; pts: Point[]; width: number }
export interface Circle { kind: 'circle'; x: number; y: number; r: number; width: number }
/** `n` is the surface direction, so light can come from the same side however the shape is turned. */
export interface Bead { kind: 'bead'; x: number; y: number; r: number; n: [number, number, number]; shade: number }
/** A small copy of a shape. `size` is half its longest side. */
export interface Stamp { kind: 'stamp'; shape: ShapeId; x: number; y: number; size: number; rot: number }
export type Mark = Line | Circle | Bead | Stamp;

export interface PatternOptions { seed: string; gap: number; chaos: number; /** What Tiny shapes is made of */ tiny?: ShapeId[]; /** Times the usual size */ tinySize?: number }

export const patterns = {
  flow: { label: 'Flow lines', draw: (f: Field, o: PatternOptions) => flow(f, { ...o, wrap: 16, edge: 1.4, least: 10 }) },
  contour: { label: 'Contour rings', draw: contourInside },
  coral: { label: 'Coral', draw: coral },
  circles: { label: 'Packed circles', draw: packed },
  cells: { label: 'Cells', draw: cells },
  reaction: { label: 'Reaction', draw: reaction },
  raised: { label: 'Raised lines', draw: raised },
  spiral: { label: 'Spiral', draw: spiral },
  weave: { label: 'Woven arcs', draw: weave },
  beads: { label: 'Fine beads', draw: beads },
  tiny: { label: 'Tiny shapes', draw: tinyShapes },
} satisfies Record<string, { label: string; draw: (f: Field, o: PatternOptions, tiny: Tiny[]) => Mark[] }>;
export type PatternId = keyof typeof patterns;
export const patternIds = Object.keys(patterns) as PatternId[];
/** The deck for older recipes. Adding to it would change their art. */
export const firstPatterns = patternIds.filter((id) => id !== 'tiny');

const lines = (list: Point[][], width: number): Line[] => list.map((pts) => ({ kind: 'line', pts, width }));

/** Evenly spaced lines that follow the edge up close and drift with noise further away. */
export function flow(f: Field, { seed, gap, chaos, wrap, edge, least, outside = false }: PatternOptions & { wrap: number; edge: number; least: number; outside?: boolean }): Line[] {
  const r = rng(seed), bend = noise(rng(`${seed}:bend`));
  const swirl = Math.PI * lerp(1.1, 2.3, chaos), zoom = outside ? lerp(0.0022, 0.0045, chaos) : lerp(0.004, 0.009, chaos);
  const step = 1.5, own = Math.ceil((gap * 3) / step), cols = Math.ceil(f.w / gap) + 3;
  type Stop = [number, number, number, number];
  const grid = new Map<number, Stop[]>();
  const cell = (x: number, y: number) => (Math.floor(y / gap) + 1) * cols + Math.floor(x / gap) + 1;
  // A line also keeps clear of its own older points, or swirls tighten into knots
  const crowded = (x: number, y: number, d: number, line: number, i: number) => {
    const home = cell(x, y);
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const p of grid.get(home + j * cols + k) ?? []) {
        if (p[2] === line && Math.abs(p[3] - i) < own) continue;
        if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < d * d) return true;
      }
    }
    return false;
  };
  const open = (x: number, y: number) => {
    if (x < 0 || y < 0 || x > f.w || y > f.h) return false;
    const d = f.at(x, y);
    return outside ? d < -edge : d > edge;
  };
  const heading = (x: number, y: number): Point => {
    const [sx, sy] = f.slope(x, y), k = Math.exp(-Math.abs(f.at(x, y)) / wrap);
    const a = bend(x * zoom, y * zoom) * swirl;
    const vx = -sy * k + Math.cos(a) * (1 - k * 0.98), vy = sx * k + Math.sin(a) * (1 - k * 0.98), l = Math.hypot(vx, vy) || 1;
    return [vx / l, vy / l];
  };

  const out: Point[][] = [];
  const tries = ((f.w * f.h) / (gap * gap)) * 2.4;
  for (let t = 0; t < tries; t++) {
    const x0 = r() * f.w, y0 = r() * f.h;
    if (!open(x0, y0) || crowded(x0, y0, gap, -1, 0)) continue;
    const used: Stop[][] = [];
    const mark = (x: number, y: number, i: number) => {
      const key = cell(x, y);
      let list = grid.get(key);
      if (!list) grid.set(key, (list = []));
      list.push([x, y, out.length, i]);
      used.push(list);
    };
    const walk = (dir: number) => {
      const pts: Point[] = [];
      let x = x0, y = y0, [px, py] = heading(x, y);
      px *= dir; py *= dir;
      for (let i = 1; i < 420; i++) {
        let [u, v] = heading(x, y);
        if (u * px + v * py < 0) { u = -u; v = -v; }
        // Sudden turns read as jitter
        if (u * px + v * py < 0.55) break;
        px = u; py = v;
        x += u * step; y += v * step;
        if (!open(x, y) || crowded(x, y, gap * 0.74, out.length, i * dir)) break;
        pts.push([x, y]);
        mark(x, y, i * dir);
      }
      return pts;
    };
    mark(x0, y0, 0);
    const pts = [...walk(-1).reverse(), [x0, y0] as Point, ...walk(1)];
    if (pts.length * step < least) { for (const list of used) list.pop(); continue; }
    out.push(pts);
  }
  return lines(out, gap * 0.34);
}

/** Outlines where `value` crosses each level, joined into long lines. */
export function isolines(w: number, h: number, value: (x: number, y: number) => number, levels: number[], step = 1.5): Point[][] {
  const cols = Math.floor(w / step) + 1, rows = Math.floor(h / step) + 1, v = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) v[j * cols + i] = value(i * step, j * step);
  const out: Point[][] = [];
  for (const level of levels) {
    const spots = new Map<number, Point>(), links = new Map<number, number[]>();
    const link = (a: number, b: number) => { const l = links.get(a); if (l) l.push(b); else links.set(a, [b]); };
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const at = j * cols + i, a = v[at], b = v[at + 1], c = v[at + cols + 1], d = v[at + cols];
      const code = +(a > level) | (+(b > level) << 1) | (+(c > level) << 2) | (+(d > level) << 3);
      if (code === 0 || code === 15) continue;
      const cross: number[] = [];
      const edge = (p: number, q: number, key: number, x: number, y: number, dx: number, dy: number) => {
        if (p > level === q > level) return;
        const t = (level - p) / (q - p);
        spots.set(key, [(x + dx * t) * step, (y + dy * t) * step]);
        cross.push(key);
      };
      edge(a, b, at * 2, i, j, 1, 0);
      edge(b, c, (at + 1) * 2 + 1, i + 1, j, 0, 1);
      edge(d, c, (at + cols) * 2, i, j + 1, 1, 0);
      edge(a, d, at * 2 + 1, i, j, 0, 1);
      for (let k = 0; k + 1 < cross.length; k += 2) { link(cross[k], cross[k + 1]); link(cross[k + 1], cross[k]); }
    }
    const seen = new Set<number>();
    const trace = (start: number) => {
      const pts: Point[] = [spots.get(start)!];
      seen.add(start);
      let now = start;
      for (;;) {
        const next = links.get(now)!.find((n) => !seen.has(n));
        if (next === undefined) break;
        seen.add(next);
        pts.push(spots.get(next)!);
        now = next;
      }
      if (pts.length > 2 && links.get(now)!.includes(start)) pts.push(pts[0]);
      if (pts.length > 4) out.push(pts);
    };
    // Open lines first, from their ends
    for (const [key, l] of links) if (l.length === 1 && !seen.has(key)) trace(key);
    for (const key of links.keys()) if (!seen.has(key)) trace(key);
  }
  return out;
}

const outline = (f: Field, gap: number) => lines(isolines(f.w, f.h, f.at, [1]), gap * 0.34);

function contourInside(f: Field, { seed, gap, chaos }: PatternOptions): Mark[] {
  const n = noise(rng(seed)), wobble = lerp(2, 26, chaos);
  const value = (x: number, y: number) => {
    const s = f.at(x, y);
    return s < 0 ? s : s + n(x * 0.012, y * 0.012) * Math.min(wobble, s * 0.8);
  };
  return lines(isolines(f.w, f.h, value, Array.from({ length: Math.ceil(300 / gap) }, (_, i) => 1 + i * gap * 1.3)), gap * 0.36);
}

/** Rings spreading out from the shape across the page. */
export function contourOutside(f: Field, { seed, gap, chaos }: PatternOptions): Line[] {
  const n = noise(rng(seed)), wobble = lerp(12, 60, chaos);
  const value = (x: number, y: number) => {
    const s = f.at(x, y);
    return s >= 0 ? 5 : s + n(x * 0.008, y * 0.008) * Math.min(wobble, -s * 0.6);
  };
  const levels: number[] = [];
  for (let i = 0, d = 6; d < Math.hypot(f.w, f.h); i++, d += gap * (1.25 + i * 0.09)) levels.push(-d);
  return lines(isolines(f.w, f.h, value, levels, 2), gap * 0.2);
}

/** One wandering loop: the outline of a random tree that reaches every part of the shape. */
export function coral(f: Field, { seed, gap, chaos }: PatternOptions): Mark[] {
  const r = rng(seed), cell = gap * 2.9, cols = Math.ceil(f.w / cell) + 6, rows = Math.ceil(f.h / cell) + 6;
  const sway = noise(rng(`${seed}:sway`)), pull = cell * lerp(1.1, 2.1, chaos), wave = 0.3 / cell;
  // Bending the whole grid turns a square maze into something grown
  const bent = (x: number, y: number): Point => [x + sway(x * wave, y * wave) * pull, y + sway(x * wave + 40, y * wave + 40) * pull];
  const nodes: (Point | null)[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = (i - 2.5 + (r() - 0.5) * 0.3) * cell, y = (j - 2.5 + (r() - 0.5) * 0.3) * cell;
    const p = bent(x, y);
    nodes.push(f.at(...p) > gap * 1.1 ? p : null);
  }
  const joins: [number, number, number][] = [];
  nodes.forEach((p, i) => {
    if (!p) return;
    for (const j of [(i + 1) % cols ? i + 1 : -1, i + cols]) {
      const q = nodes[j];
      if (q && f.at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) > gap) joins.push([r(), i, j]);
    }
  });
  joins.sort((a, b) => a[0] - b[0]);
  const parent = nodes.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const step = 1.4, w = Math.ceil(f.w / step) + 1, h = Math.ceil(f.h / step) + 1;
  const near = new Float32Array(w * h).fill(99);
  const stroke = (a: Point, b: Point) => {
    const pad = cell * 0.7, dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy || 1;
    const x1 = Math.min(w - 1, Math.ceil((Math.max(a[0], b[0]) + pad) / step)), y1 = Math.min(h - 1, Math.ceil((Math.max(a[1], b[1]) + pad) / step));
    for (let j = Math.max(0, Math.floor((Math.min(a[1], b[1]) - pad) / step)); j <= y1; j++) {
      for (let i = Math.max(0, Math.floor((Math.min(a[0], b[0]) - pad) / step)); i <= x1; i++) {
        const x = i * step, y = j * step, t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / len, 0, 1);
        const d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
        if (d < near[j * w + i]) near[j * w + i] = d;
      }
    }
  };
  const alone = new Set(nodes.flatMap((p, i) => (p ? [i] : [])));
  for (const [, i, j] of joins) {
    const a = root(i), b = root(j);
    if (a === b) continue;
    parent[a] = b;
    alone.delete(i); alone.delete(j);
    stroke(nodes[i]!, nodes[j]!);
  }
  for (const i of alone) stroke(nodes[i]!, nodes[i]!);
  const value = (x: number, y: number) => near[Math.round(y / step) * w + Math.round(x / step)];
  return [...outline(f, gap), ...lines(isolines(f.w, f.h, value, [cell * 0.23], step).map(round), gap * 0.36)];
}

/** Cut corners once, for a softer line. */
function round(pts: Point[]): Point[] {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    return [(a[0] + p[0] * 2 + b[0]) / 4, (a[1] + p[1] * 2 + b[1]) / 4];
  });
}

function packed(f: Field, { seed, gap }: PatternOptions): Mark[] {
  const r = rng(seed), size = 40, biggest = gap * 6, smallest = gap * 0.36, tries = Math.min(90000, f.w * f.h * 0.6);
  const grid = new Map<number, number[][]>(), all: number[][] = [];
  for (let t = 0; t < tries; t++) {
    const x = r() * f.w, y = r() * f.h;
    let room = Math.min(f.at(x, y) - 0.5, biggest * (1 - (0.88 * t) / tries), size);
    if (room < smallest) continue;
    const X = Math.floor(x / size), Y = Math.floor(y / size);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      for (const c of grid.get((Y + j) * 999 + X + i) ?? []) room = Math.min(room, Math.hypot(c[0] - x, c[1] - y) - c[2] - gap * 0.18);
    }
    if (room < smallest) continue;
    const c = [x, y, room], key = Y * 999 + X;
    all.push(c);
    const list = grid.get(key);
    if (list) list.push(c); else grid.set(key, [c]);
  }
  const out: Mark[] = [];
  for (const [x, y, room] of all) for (let q = room; q > gap * 0.2; q -= gap * 0.95) out.push({ kind: 'circle', x, y, r: q, width: gap * 0.3 });
  return out;
}

function cells(f: Field, { seed, gap, chaos }: PatternOptions): Mark[] {
  const r = rng(seed), n = noise(rng(`${seed}:size`)), wide = gap * 7.5, points: Point[] = [];
  for (let t = 0; t < 7000; t++) {
    const x = r() * f.w, y = r() * f.h, apart = wide * (1 + n(x * 0.008, y * 0.008) * lerp(0.15, 0.7, chaos));
    if (f.at(x, y) > -wide * 0.6 && points.every((p) => Math.hypot(p[0] - x, p[1] - y) > apart)) points.push([x, y]);
  }
  const value = (x: number, y: number) => {
    const s = f.at(x, y);
    if (s < 0) return s;
    let a = 1e9, b = 1e9;
    for (const p of points) {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return Math.min((b - a) / 2, s);
  };
  return lines(isolines(f.w, f.h, value, [0.32, 1, 1.7, 2.4, 3.1].map((k) => k * gap)), gap * 0.32);
}

/** Gray-Scott reaction-diffusion: two imaginary chemicals that settle into a maze. */
function reaction(f: Field, { seed, gap }: PatternOptions): Mark[] {
  const r = rng(seed), s = gap * 0.52, w = Math.ceil(f.w / s) + 2, h = Math.ceil(f.h / s) + 2;
  let u = new Float32Array(w * h).fill(1), v = new Float32Array(w * h), u2 = new Float32Array(w * h).fill(1), v2 = new Float32Array(w * h);
  const live: number[] = [];
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) if (f.at(i * s, j * s) > 1) live.push(j * w + i);
  if (!live.length) return outline(f, gap);
  for (let n = 0; n < live.length / 60; n++) {
    const c = live[Math.floor(r() * live.length)];
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const k = c + j * w + i;
      if (k >= 0 && k < v.length) { v[k] = 0.5; u[k] = 0.4; }
    }
  }
  const inside = new Uint8Array(w * h);
  for (const k of live) inside[k] = 1;
  for (let k = 0; k < w * h; k++) if (!inside[k]) { u[k] = 1; v[k] = 0; }
  const cells = Int32Array.from(live);
  for (let t = 0; t < 2400; t++) {
    for (let c = 0; c < cells.length; c++) {
      const k = cells[c], a = u[k], b = v[k], q = a * b * b;
      const lu = (u[k - 1] + u[k + 1] + u[k - w] + u[k + w]) * 0.2 + (u[k - w - 1] + u[k - w + 1] + u[k + w - 1] + u[k + w + 1]) * 0.05 - a;
      const lv = (v[k - 1] + v[k + 1] + v[k - w] + v[k + w]) * 0.2 + (v[k - w - 1] + v[k - w + 1] + v[k + w - 1] + v[k + w + 1]) * 0.05 - b;
      u2[k] = a + lu - q + 0.037 * (1 - a);
      v2[k] = b + lv * 0.5 + q - 0.097 * b;
    }
    [u, u2] = [u2, u];
    [v, v2] = [v2, v];
  }
  const value = (x: number, y: number) => {
    x = Math.min(w - 1.01, x / s); y = Math.min(h - 1.01, y / s);
    const X = x | 0, Y = y | 0, a = x - X, b = y - Y, k = Y * w + X;
    return (v[k] * (1 - a) + v[k + 1] * a) * (1 - b) + (v[k + w] * (1 - a) + v[k + w + 1] * a) * b;
  };
  return [...outline(f, gap), ...lines(isolines(f.w, f.h, value, [0.13, 0.25]).map(round), gap * 0.32)];
}

/** Rows pushed up by the shape's height. Rows in front hide the ones behind. */
function raised(f: Field, { seed, gap, chaos }: PatternOptions): Mark[] {
  const n = noise(rng(seed)), out: Point[][] = [], step = 1.2, cols = Math.ceil(f.w / step) + 1;
  const skyline = new Float32Array(cols).fill(1e9), lift = gap * lerp(1.8, 5, chaos);
  for (let y = f.h - 1; y > 0; y -= gap * 1.05) {
    let run: Point[] = [];
    const end = () => { if (run.length > 3) out.push(run); run = []; };
    for (let i = 0; i < cols; i++) {
      const x = i * step, s = f.at(x, y);
      if (s <= 0.8) { end(); continue; }
      const rise = Math.min(1, s / (gap * 4)) ** 0.7;
      // Stay inside: near the top edge there is less room to rise
      const top = y - Math.min(s - 0.8, rise * lift * (1.2 + n(x * 0.02, y * 0.02)) + rise * n(x * 0.09, y * 0.09) * gap * 0.9);
      if (top < skyline[i] - gap * 0.22) { run.push([x, top]); skyline[i] = top; } else end();
    }
    end();
  }
  return [...outline(f, gap), ...lines(out, gap * 0.32)];
}

/** Keep only the parts of a line inside the shape, or outside it when `side` is -1. */
export function clip(f: Field, pts: Point[], edge = 1, side = 1): Point[][] {
  const out: Point[][] = [];
  let run: Point[] = [];
  for (const p of pts) {
    if (p[0] > 0 && p[1] > 0 && p[0] < f.w && p[1] < f.h && f.at(p[0], p[1]) * side > edge) run.push(p);
    else { if (run.length > 1) out.push(run); run = []; }
  }
  if (run.length > 1) out.push(run);
  return out;
}

function spiral(f: Field, { seed, gap, chaos }: PatternOptions): Mark[] {
  const r = rng(seed), n = noise(rng(`${seed}:wave`)), pts: Point[] = [];
  const cx = f.w * lerp(0.5, 0.3 + r() * 0.4, chaos), cy = f.h * lerp(0.5, 0.3 + r() * 0.4, chaos);
  const petals = 3 + Math.floor(r() * 7), wave = lerp(0.03, 0.14, chaos) * r(), pitch = gap * 1.25;
  const last = Math.hypot(f.w, f.h) * 1.1;
  for (let a = 0.5; (a / TAU) * pitch < last; a += Math.min(0.2, 1.6 / Math.max(1, (a / TAU) * pitch))) {
    const base = (a / TAU) * pitch;
    const d = base * (1 + Math.sin(a * petals) * wave) + n(Math.cos(a) * 1.4 + 5, Math.sin(a) * 1.4 + base * 0.004) * Math.min(base * 0.3, chaos * 22);
    pts.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d]);
  }
  return [...outline(f, gap), ...lines(clip(f, pts), gap * 0.4)];
}

/** Truchet tiles: every tile holds the same arcs, turned at random, and the ends always meet. */
function weave(f: Field, { seed, gap }: PatternOptions): Mark[] {
  const r = rng(seed), tile = gap * 5, rings = [1, 2, 3, 4].map((k) => (k * tile) / 5), out: Point[][] = [];
  for (let y = 0; y < f.h; y += tile) for (let x = 0; x < f.w; x += tile) {
    const flip = r() < 0.5;
    const corners = flip ? [[x, y, 0], [x + tile, y + tile, Math.PI]] : [[x + tile, y, Math.PI / 2], [x, y + tile, -Math.PI / 2]];
    corners.forEach(([cx, cy, from], c) => {
      for (const d of rings) {
        const pts: Point[] = [];
        for (let i = 0; i <= 14; i++) {
          const a = from + (i / 14) * (Math.PI / 2), px = cx + Math.cos(a) * d, py = cy + Math.sin(a) * d;
          const [ox, oy] = corners[0];
          // The second set passes behind the first
          if (c && Math.hypot(px - ox, py - oy) < rings[3] + gap * 0.3) { out.push(...clip(f, pts)); pts.length = 0; } else pts.push([px, py]);
        }
        out.push(...clip(f, pts));
      }
    });
  }
  return [...outline(f, gap), ...lines(out, gap * 0.36)];
}

function beads(f: Field, { seed, gap }: PatternOptions): Mark[] {
  const r = rng(seed), size = noise(rng(`${seed}:size`)), bumps = noise(rng(`${seed}:bumps`));
  const small = gap * 0.2, big = gap * 1.12, puff = clamp(Math.min(f.w, f.h) * 0.13, 12, 60), cell = big * 2;
  const height = (x: number, y: number) => {
    const s = f.at(x, y);
    return s <= 0 ? 0 : puff * Math.sqrt(1 - (1 - Math.min(1, s / puff)) ** 2) + bumps(x * 0.018, y * 0.018) * puff * 0.19 * Math.min(1, s / 12);
  };
  const grid = new Map<number, number[][]>(), out: (Bead & { z: number })[] = [];
  const tries = Math.min(420000, (f.w * f.h) / (gap * gap) * 14);
  for (let t = 0; t < tries; t++) {
    const x = r() * f.w, y = r() * f.h, s = f.at(x, y);
    if (s < 0.6) continue;
    const q = Math.max(0, size(x * 0.013 + 4, y * 0.013) * 0.9 + 0.5);
    const radius = Math.min(small + (big - small) * q * q * (0.6 + 0.6 * r()), s + 1);
    const X = Math.floor(x / cell), Y = Math.floor(y / cell);
    let hit = false;
    for (let j = -1; j <= 1 && !hit; j++) for (let i = -1; i <= 1 && !hit; i++) {
      hit = (grid.get((Y + j) * 9999 + X + i) ?? []).some((c) => (c[0] - x) ** 2 + (c[1] - y) ** 2 < ((c[2] + radius) * 0.74) ** 2);
    }
    if (hit) continue;
    const key = Y * 9999 + X, list = grid.get(key);
    if (list) list.push([x, y, radius]); else grid.set(key, [[x, y, radius]]);
    const nx = (height(x - 3, y) - height(x + 3, y)) / 6, ny = (height(x, y - 3) - height(x, y + 3)) / 6, l = Math.hypot(nx, ny, 1);
    out.push({ kind: 'bead', x, y, r: radius, n: [nx / l, ny / l, 1 / l], shade: Math.min(1, 0.42 + s / 22), z: height(x, y) });
  }
  // Loose beads drifting off the edge
  const loose = scatter(f, out, r);
  out.sort((a, b) => a.z - b.z);
  return [...out, ...loose].map(({ z, ...bead }) => bead);
}

function scatter(f: Field, from: Bead[], r: Rng) {
  const out: (Bead & { z: number })[] = [];
  for (let i = 0; i < from.length * 0.04; i++) {
    const c = from[Math.floor(r() * from.length)];
    if (f.at(c.x, c.y) > 14) continue;
    const [sx, sy] = f.slope(c.x, c.y), d = 12 + r() ** 2.5 * 120;
    out.push({ ...c, x: c.x - sx * d + (r() - 0.5) * 18, y: c.y - sy * d + (r() - 0.5) * 18, r: c.r * (0.35 + r() * 0.45), n: [0, 0, 1], shade: 1, z: 0 });
  }
  return out;
}

/** A small shape, ready to pack: its field drawn at `TINY` size, and points to test for a fit. */
export interface Tiny { shape: ShapeId; field: Field; points: Point[] }
export const TINY = 40;

export function tinyFrom(shape: ShapeId, field: Field): Tiny {
  const edge = isolines(field.w, field.h, field.at, [0.5], 1).flat(), every = Math.max(1, Math.floor(edge.length / 90));
  const points = edge.filter((_, i) => i % every === 0);
  for (let y = 0; y < field.h; y += 9) for (let x = 0; x < field.w; x += 9) if (field.at(x, y) > 0) points.push([x, y]);
  return { shape, field, points: points.map(([x, y]) => [x - field.w / 2, y - field.h / 2]) };
}

/** Pack small shapes by their real outlines, biggest first, down to slivers that sharpen the edge. */
function tinyShapes(f: Field, { seed, gap, chaos, tinySize = 1 }: PatternOptions, tiny: Tiny[]): Mark[] {
  const r = rng(seed), out: Stamp[] = [], step = 0.8, cols = Math.ceil(f.w / step) + 1, rows = Math.ceil(f.h / step) + 1;
  const taken = new Uint8Array(cols * rows), inside: Point[] = [];
  let deep = 0;
  for (let y = 1; y < f.h; y += 2) for (let x = 1; x < f.w; x += 2) {
    const s = f.at(x, y);
    if (s > 1) inside.push([x, y]);
    deep = Math.max(deep, s);
  }
  if (!inside.length || !tiny.length) return [];
  // Slivers grow more slowly than the rest, so edges stay crisp
  const smallest = gap * 0.5 * Math.sqrt(tinySize), biggest = Math.max(smallest, Math.min(gap * 4.6, deep * 0.62) * tinySize), room = gap * 0.17;
  for (let size = biggest; size >= smallest; size *= 0.84) {
    const k = size / TINY, late = 1 - (size - smallest) / (biggest - smallest || 1);
    // Big ones leave space between them, so sizes stay mixed
    const tries = Math.min(26000, (inside.length * 4 * lerp(1.6, 7, late)) / (size * size) * 9), most = (inside.length * 4 * 0.2) / (size * size * 2);
    for (let t = 0, placed = 0; t < tries && placed < Math.max(3, most); t++) {
      const spot = inside[Math.floor(r() * inside.length)], x = spot[0] + (r() - 0.5) * 2, y = spot[1] + (r() - 0.5) * 2;
      const { shape, field, points } = tiny[Math.floor(r() * tiny.length)];
      const rot = (r() - 0.5) * TAU * Math.min(1, chaos * 0.9 + late * 0.5), cos = Math.cos(rot) * k, sin = Math.sin(rot) * k;
      const fits = points.every(([a, b]) => {
        const u = x + a * cos - b * sin, v = y + a * sin + b * cos;
        return u > 0 && v > 0 && u < f.w && v < f.h && f.at(u, v) > 0.3 && !taken[Math.round(v / step) * cols + Math.round(u / step)];
      });
      if (!fits) continue;
      placed++;
      out.push({ kind: 'stamp', shape, x, y, size, rot });
      const reach = Math.hypot(field.w, field.h) / 2 * k + room, c = Math.cos(rot) / k, s = Math.sin(rot) / k;
      for (let j = Math.max(0, Math.floor((y - reach) / step)); j <= Math.min(rows - 1, (y + reach) / step); j++) {
        for (let i = Math.max(0, Math.floor((x - reach) / step)); i <= Math.min(cols - 1, (x + reach) / step); i++) {
          const dx = i * step - x, dy = j * step - y, u = dx * c + dy * s + field.w / 2, v = dy * c - dx * s + field.h / 2;
          if (u < 0 || v < 0 || u > field.w || v > field.h) continue;
          if (field.at(u, v) * k > -room) taken[j * cols + i] = 1;
        }
      }
    }
  }
  return out;
}

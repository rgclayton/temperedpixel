import { noise, type Field } from './field';
import { clip, contourOutside, coral, flow, isolines, type Mark, type PatternOptions } from './patterns';
import { clamp, lerp, rng } from './rng';

const TAU = Math.PI * 2;
type Point = [number, number];

/** Filled outlines. Loops inside other loops are holes. */
export interface Area { kind: 'area'; loops: Point[][] }
export interface Dot { kind: 'dot'; x: number; y: number; r: number }
/** `near` sets how bold a mark is, 0 to 1. Left out, it follows the distance to the closest shape. */
export type BackMark = (Exclude<Mark, { kind: 'bead' | 'circle' | 'stamp' }> | Area | Dot) & { near?: number };
export interface Source { x: number; y: number; size: number }

export interface BackgroundStyle {
  label: string;
  /** `from` lists where shapes sit, main one first */
  draw: (page: Field, o: PatternOptions, from: Source[]) => BackMark[];
  /** How far from a shape lines stay bold */
  reach: number;
  /** Lines get thinner further away */
  thins?: boolean;
  /** Lines are cut into runs that meet end to end */
  joined?: boolean;
  /** Eases back solid styles, which would drown the shapes at full color */
  soft?: number;
}

export type BackgroundId = 'flow' | 'contour' | 'sunburst' | 'ripples' | 'raised' | 'waves' | 'halftone' | 'stars' | 'coral';
export const backgroundStyles: Record<BackgroundId, BackgroundStyle> = {
  flow: { label: 'Flow lines', reach: 60, thins: true, draw: (f, o) => flow(f, { ...o, wrap: 58, edge: 4, least: 36, outside: true }) },
  contour: { label: 'Contour rings', reach: 220, draw: contourOutside },
  sunburst: { label: 'Sunburst', reach: 420, soft: 0.6, draw: sunburst },
  ripples: { label: 'Ripples', reach: 220, draw: ripples },
  raised: { label: 'Raised lines', reach: 200, joined: true, draw: raised },
  waves: { label: 'Op-art waves', reach: 420, soft: 0.6, draw: waves },
  halftone: { label: 'Halftone dots', reach: 220, soft: 0.85, draw: halftone },
  stars: { label: 'Stars and specks', reach: 420, draw: stars },
  coral: { label: 'Coral', reach: 260, joined: true, draw: grown },
};

/** Clear space left around every shape. */
const EDGE = 5;

const isLoop = (pts: Point[]) => Math.hypot(pts[0][0] - pts.at(-1)![0], pts[0][1] - pts.at(-1)![1]) < 0.01;

/** Short runs, so color and boldness can change along a long line. */
function runs(list: Point[][], width: number, size = 16): BackMark[] {
  return list.flatMap((pts) => {
    const half = (k: number): Point => [(pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2];
    const last = pts.length - 1, loop = isLoop(pts), out: BackMark[] = [];
    // Meeting halfway between points gives both runs the same direction, so bends don't crack
    for (let from = 0; from < last; from += size) {
      const to = Math.min(last, from + size);
      const start = from || loop ? half(from) : pts[0], end = to < last ? [half(to)] : loop ? [half(0)] : [];
      out.push({ kind: 'line', pts: [start, ...pts.slice(from + 1, to + 1), ...end], width });
    }
    return out;
  });
}

/** Everywhere `value` is above zero, kept clear of the shapes. */
function areas(f: Field, value: (x: number, y: number, away: number) => number): Area[] {
  const over = 8, w = f.w + over * 2, h = f.h + over * 2;
  const loops = isolines(w, h, (x, y) => {
    // Close every outline just past the edge of the page
    if (x < 2 || y < 2 || x > w - 5 || y > h - 5) return -1;
    const away = -f.at(x - over, y - over);
    return away <= EDGE ? away - EDGE : Math.min(away - EDGE, value(x - over, y - over, away));
  }, [0], 2).map((pts) => pts.map(([x, y]): Point => [x - over, y - over]));
  const size = (pts: Point[]) => Math.abs(pts.reduce((s, [x, y], i) => { const [a, b] = pts[(i + 1) % pts.length]; return s + x * b - a * y; }, 0)) / 2;
  const sized = loops.map((pts) => ({ pts, size: size(pts) })).filter((l) => l.size > 6).sort((a, b) => b.size - a.size);
  const out: Area[] = [];
  sized.forEach(({ pts }, i) => {
    const around = sized.slice(0, i).filter((l) => within(l.pts, pts[0]));
    const parent = around.length % 2 ? out.find((a) => a.loops[0] === around.at(-1)!.pts) : undefined;
    if (parent) parent.loops.push(pts); else out.push({ kind: 'area', loops: [pts] });
  });
  return out;
}

function within(loop: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function sunburst(f: Field, { seed, gap, chaos }: PatternOptions, [{ x: cx, y: cy }]: Source[]): BackMark[] {
  const r = rng(seed), n = noise(rng(`${seed}:rays`)), count = Math.round(110 / gap), start = r() * TAU;
  const swirl = (r() < 0.5 ? -1 : 1) * lerp(0, 1.1, chaos * chaos) / Math.max(f.w, f.h);
  return areas(f, (x, y) => {
    const d = Math.hypot(x - cx, y - cy), a = Math.atan2(y - cy, x - cx) + start + d * swirl;
    // Uneven rays look hand cut
    return ((Math.sin(a * count) + n(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9) * chaos * 0.7) * d) / count;
  });
}

function waves(f: Field, { seed, gap, chaos }: PatternOptions): BackMark[] {
  const r = rng(seed), n = noise(rng(`${seed}:warp`)), pitch = gap * 3.6, turn = (r() - 0.5) * 1.2, c = Math.cos(turn), s = Math.sin(turn);
  const warp = lerp(35, 110, chaos), zoom = lerp(0.0028, 0.0048, chaos), bulge = pitch * lerp(1.6, 3, chaos);
  return areas(f, (x, y, away) => {
    const across = y * c - x * s + n(x * zoom, y * zoom) * warp + Math.exp(-away / 45) * bulge;
    return ((Math.sin((across / pitch) * TAU) + n(x * 0.004 + 40, y * 0.004) * 0.7) * pitch) / TAU;
  });
}

function ripples(f: Field, { seed, gap, chaos }: PatternOptions, from: Source[]): BackMark[] {
  const n = noise(rng(seed)), out: BackMark[] = [], far = Math.hypot(f.w, f.h), [main] = from;
  // Many centers cross a lot, so spread the rings out
  const apart = gap * (1.7 + Math.min(2.2, from.length * 0.09));
  from.forEach(({ x, y, size }, at) => {
    const first = at === 0, reach = first ? far : Math.max(size * 3, far * 0.24);
    for (let i = 0, d = size * (first ? 0.7 : 0.8); d < reach; i++, d += apart + gap * i * 0.05) {
      const steps = Math.ceil((d * TAU) / 5), wobble = chaos * Math.min(9, d * 0.05);
      const pts = Array.from({ length: steps + 1 }, (_, k): Point => {
        const a = (k / steps) * TAU, q = d + n(Math.cos(a) * 1.5 + at * 7 + 5, Math.sin(a) * 1.5 + d * 0.006) * wobble;
        return [x + Math.cos(a) * q, y + Math.sin(a) * q];
      });
      const near = first ? Math.exp(-(d - main.size) / 420) : (1 - d / reach) * 0.9;
      out.push(...clip(f, pts, EDGE, -1).map((part): BackMark => ({ kind: 'line', pts: part, width: gap * 0.22, near: clamp(near, 0, 1) })));
    }
  });
  return out;
}

/** Straight rows that swell into hills around shapes. Rows in front hide the ones behind. */
function raised(f: Field, { seed, gap, chaos }: PatternOptions): BackMark[] {
  const n = noise(rng(seed)), step = 2, cols = Math.ceil(f.w / step) + 1, skyline = new Float32Array(cols).fill(1e9), out: Point[][] = [];
  const lift = gap * lerp(9, 17, chaos), row = gap * 1.7;
  for (let y = f.h + lift; y > 0; y -= row) {
    let run: Point[] = [];
    const end = () => { if (run.length > 2) out.push(run); run = []; };
    for (let i = 0; i < cols; i++) {
      const x = i * step, near = Math.exp(-Math.max(0, -f.at(x, y)) / 60);
      const top = y - near * lift * (0.35 + 1.5 * Math.abs(n(x * 0.02, y * 0.012))) - near * n(x * 0.07, y * 0.4) * gap * 0.9;
      const shows = top < skyline[i] - gap * 0.25;
      if (shows) skyline[i] = top;
      if (shows && f.at(x, top) < -EDGE) run.push([x, top]); else end();
    }
    end();
  }
  return runs(out, gap * 0.26, 14);
}

function halftone(f: Field, { seed, gap, chaos }: PatternOptions): BackMark[] {
  const r = rng(seed), n = noise(rng(`${seed}:size`)), apart = gap * 2, turn = lerp(0.2, 0.8, r()), c = Math.cos(turn), s = Math.sin(turn);
  const out: BackMark[] = [], half = Math.ceil(Math.hypot(f.w, f.h) / apart / 2) + 1;
  for (let j = -half; j <= half; j++) for (let i = -half; i <= half; i++) {
    const x = f.w / 2 + (i * c - j * s) * apart, y = f.h / 2 + (i * s + j * c) * apart;
    if (x < -apart || y < -apart || x > f.w + apart || y > f.h + apart) continue;
    const away = -f.at(x, y), full = 0.12 + 0.72 * Math.exp(-away / 75) + n(x * 0.006, y * 0.006) * lerp(0.25, 0.6, chaos);
    const radius = Math.min(apart * 0.5 * clamp(full, 0, 0.94), away - EDGE + 2);
    if (radius > apart * 0.05) out.push({ kind: 'dot', x, y, r: radius, near: 0.8 });
  }
  return out;
}

function stars(f: Field, { seed, gap, chaos }: PatternOptions): BackMark[] {
  const r = rng(seed), taken: [number, number, number][] = [], out: BackMark[] = [], tries = 5000;
  for (let t = 0; t < tries; t++) {
    const x = r() * f.w, y = r() * f.h, roll = r(), turn = (r() - 0.5) * chaos * 1.6;
    // Biggest first, so specks fill what's left
    const late = t / tries, size = gap * (late < 0.03 ? lerp(2.6, 4, roll) : late < 0.12 ? lerp(1.2, 2.2, roll) : lerp(0.2, 0.5, roll));
    const room = size + gap * (late < 0.12 ? 2.4 : 1.5);
    if (-f.at(x, y) < size + EDGE || taken.some(([a, b, q]) => Math.hypot(a - x, b - y) < q + room)) continue;
    taken.push([x, y, size]);
    if (late >= 0.12) { out.push({ kind: 'dot', x, y, r: size, near: 0.9 }); continue; }
    const tips = r() < 0.6 ? 4 : r() < 0.6 ? 5 : 8, waist = tips === 5 ? 0.42 : tips === 4 ? 0.2 : 0.34;
    const loop = Array.from({ length: tips * 2 }, (_, k): Point => {
      const a = turn - Math.PI / 2 + (k * Math.PI) / tips, q = size * (k % 2 ? waist : tips === 8 && k % 4 ? 0.6 : 1);
      return [x + Math.cos(a) * q, y + Math.sin(a) * q];
    });
    out.push({ kind: 'area', loops: [loop], near: 1 });
  }
  return out;
}

/** Average each point with its neighbors until corners turn into curves. */
function soften(pts: Point[]): Point[] {
  const last = pts.length - 1, closed = isLoop(pts);
  for (let k = 0; k < 14; k++) {
    pts = pts.map((p, i) => {
      if (!closed && (i === 0 || i === last)) return p;
      const a = pts[i ? i - 1 : last - 1], b = pts[i < last ? i + 1 : 1];
      return [(a[0] + p[0] * 2 + b[0]) / 4, (a[1] + p[1] * 2 + b[1]) / 4];
    });
  }
  return pts;
}

function grown(f: Field, o: PatternOptions): BackMark[] {
  const open: Field = { ...f, at: (x, y) => -f.at(x, y) - EDGE, slope: (x, y, reach) => { const [a, b] = f.slope(x, y, reach); return [-a, -b]; } };
  // Tiny leftovers look like dirt in print
  const long = (pts: Point[]) => pts.reduce((d, [x, y], i) => (i ? d + Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]) : 0), 0) > o.gap * 14;
  return coral(open, { ...o, gap: o.gap * 1.35 }).flatMap((m) => (m.kind === 'line' && long(m.pts) ? runs([soften(m.pts)], o.gap * 0.36, 20) : []));
}

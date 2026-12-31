import { isolines } from './patterns';
import type { ShapeFile } from './silhouettes';

type Point = [number, number];
/** Longest side of the working copy, in pixels */
const WORK = 1200;
const PAD = 4;
/** Coordinates per working pixel in the saved outline */
const FINE = 4;
const MAX_POINTS = 3000;
const MAX_LOOPS = 400;

export interface Traced { path: string; box: [number, number, number, number]; thin: boolean }

/** Turn a mask (0 to 1 per pixel, empty around the edge) into a filled outline. Holes stay open. Null if there's nothing to trace. */
export function trace(mask: ArrayLike<number>, w: number, h: number): Traced | null {
  const all = isolines(w, h, (x, y) => mask[Math.min(h - 1, y) * w + Math.min(w - 1, x)], [0.5], 1)
    .map((pts) => ({ pts, area: Math.abs(areaOf(pts)) })).sort((a, b) => b.area - a.area);
  if (!all.length || all[0].area < 16) return null;
  // Dust and pinholes
  const [bx0, by0, bx1, by1] = boxOf(all[0].pts), least = Math.max(6, (Math.max(bx1 - bx0, by1 - by0) * 0.01) ** 2);
  const loops = all.filter((l) => l.area >= least).slice(0, MAX_LOOPS).map((l) => l.pts);
  if (!loops.length) return null;
  const box = boxOf(loops.flat());

  let slack = 0.2, slim = loops;
  do { slim = loops.map((pts) => simplify(pts, slack)); slack *= 1.5; } while (slim.reduce((n, l) => n + l.length, 0) > MAX_POINTS);
  const at = ([x, y]: Point) => `${Math.round((x - box[0]) * FINE)} ${Math.round((y - box[1]) * FINE)}`;
  const path = slim.filter((l) => l.length > 2).map((l) => `M${l.map(at).join('L')}Z`).join('');

  let ink = 0;
  for (let i = 0; i < w * h; i++) if (mask[i] > 0.5) ink++;
  const edge = loops.reduce((sum, l) => sum + l.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : n), 0), 0);
  return path ? { path, box, thin: (2 * ink) / edge < Math.max(box[2] - box[0], box[3] - box[1]) * 0.012 } : null;
}

const areaOf = (pts: Point[]) => pts.reduce((sum, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return sum + x * v - u * y; }, 0) / 2;
function boxOf(pts: Point[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

/** Drop points that sit within `slack` of a straight line (Douglas-Peucker) from a closed loop. */
function simplify(loop: Point[], slack: number): Point[] {
  const pts = loop.slice(0, -1), n = pts.length, keep = new Uint8Array(n + 1);
  const far = pts.reduce((best, p, i) => (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > Math.hypot(pts[best][0] - pts[0][0], pts[best][1] - pts[0][1]) ? i : best), 0);
  const spans = [[0, far], [far, n]];
  keep[0] = keep[far] = 1;
  while (spans.length) {
    const [from, to] = spans.pop()!, [ax, ay] = pts[from], [bx, by] = pts[to % n], long = Math.hypot(bx - ax, by - ay) || 1;
    let worst = slack, at = -1;
    for (let i = from + 1; i < to; i++) {
      const away = Math.abs((pts[i][0] - ax) * (by - ay) - (pts[i][1] - ay) * (bx - ax)) / long;
      if (away > worst) { worst = away; at = i; }
    }
    if (at > 0) { keep[at] = 1; spans.push([from, at], [at, to]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export type Backing = { kind: 'clear'; most: number } | { kind: 'plain'; color: number[]; most: number };

/** How to tell the graphic from what's behind it: see-through pixels, or a plain color around the edge. Returns why not if neither works. */
export function backingOf(data: ArrayLike<number>, w: number, h: number): Backing | 'empty' | 'busy' {
  let clear = 0, most = 0;
  for (let i = 3; i < w * h * 4; i += 4) { if (data[i] < 128) clear++; most = Math.max(most, data[i]); }
  if (most < 8) return 'empty';
  if (clear > w * h * 0.005 || most < 128) return { kind: 'clear', most: most / 255 };

  const rim: number[] = [];
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) rim.push(y * w, y * w + w - 1);
  const color = [0, 1, 2].map((c) => rim.map((i) => data[i * 4 + c]).sort((a, b) => a - b)[rim.length >> 1]);
  if (rim.filter((i) => apart(data, i * 4, color) > 0.12).length > rim.length * 0.35) return 'busy';
  // The strongest color, ignoring stray pixels
  const seen = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) seen[Math.round(apart(data, i * 4, color) * 255)]++;
  let top = 255;
  for (let n = 0; top > 0 && (n += seen[top]) < w * h * 0.001;) top--;
  return top < 38 ? 'empty' : { kind: 'plain', color, most: top / 255 };
}
const apart = (d: ArrayLike<number>, i: number, [r, g, b]: number[]) => Math.hypot(d[i] - r, d[i + 1] - g, d[i + 2] - b) / 442;

/** 0 to 1 per pixel, where 0.5 is the edge of the graphic. */
export function maskOf(data: ArrayLike<number>, w: number, h: number, backing: Backing): Float32Array {
  const raw = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = PAD; y < h - PAD; y++) for (let x = PAD; x < w - PAD; x++) {
    const i = y * w + x;
    // A lower bar for plain backgrounds keeps mid colors but still drops soft shadows
    raw[i] = Math.min(1, backing.kind === 'clear' ? data[i * 4 + 3] / 255 / backing.most : apart(data, i * 4, backing.color) / backing.most / 0.8);
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    out[i] = (4 * raw[i] + 2 * (raw[i - 1] + raw[i + 1] + raw[i - w] + raw[i + w]) + raw[i - w - 1] + raw[i - w + 1] + raw[i + w - 1] + raw[i + w + 1]) / 16;
  }
  return out;
}

const problems = {
  empty: 'has no clear shape in it. Use dark art on white, or a transparent background.',
  busy: 'has a busy background. Use a plain or transparent one.',
};

/** Read an uploaded graphic as a shape. Throws an Error with a message for the visitor. */
export async function readShape(file: File): Promise<ShapeFile & { note: string }> {
  let art: Opened;
  try { art = await open(file); } catch { throw new Error(`${file.name} couldn't be opened. Try an SVG or PNG.`); }
  try { return shapeFrom(art, file); } finally { if ('close' in art.image) art.image.close(); }
}

interface Opened { image: ImageBitmap | HTMLImageElement; w: number; h: number }
function shapeFrom(art: Opened, file: File): ShapeFile & { note: string } {
  const fail = (why: string) => new Error(`${file.name} ${why}`);
  const draw = (x: number, y: number, w: number, h: number) => {
    const k = (WORK - PAD * 2) / Math.max(w, h), canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * k) + PAD * 2; canvas.height = Math.ceil(h * k) + PAD * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(art.image, PAD - x * k, PAD - y * k, art.w * k, art.h * k);
    return { ctx, k, w: canvas.width, h: canvas.height };
  };
  const first = draw(0, 0, art.w, art.h);
  const inner = [first.w - PAD * 2, first.h - PAD * 2] as const;
  const backing = backingOf(first.ctx.getImageData(PAD, PAD, ...inner).data, ...inner);
  if (typeof backing === 'string') throw fail(problems[backing]);
  const traced = ({ ctx, w, h }: typeof first) => trace(maskOf(ctx.getImageData(0, 0, w, h).data, w, h, backing), w, h);
  let result = traced(first);
  if (!result) throw fail(problems.empty);

  // A small graphic on a big page gets a closer look
  const [x0, y0, x1, y1] = result.box, long = Math.max(x1 - x0, y1 - y0);
  if (long < WORK * 0.8) {
    const edge = 3, near = draw((x0 - PAD - edge) / first.k, (y0 - PAD - edge) / first.k, (x1 - x0 + edge * 2) / first.k, (y1 - y0 + edge * 2) / first.k);
    result = traced(near) ?? result;
  }
  const note = result.thin ? 'has very thin lines, so it may look faint. A solid version works better.'
    : !isSvg(file) && long / first.k < 400 ? 'is a small image, so its edges may look rough. Aim for at least 1,000 pixels.' : '';
  const name = file.name.replace(/\.[^.]*$/, '').replace(/[\s_-]+/g, ' ').trim().slice(0, 24).trim() || 'My shape';
  return { label: name[0].toUpperCase() + name.slice(1), path: result.path, note };
}

async function open(file: File): Promise<Opened> {
  if (!isSvg(file)) {
    const image = await createImageBitmap(file);
    return { image, w: image.width, h: image.height };
  }
  // Set a real size: some browsers won't draw an SVG without one
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml'), svg = doc.documentElement;
  if (svg.localName !== 'svg') throw new Error('Not an SVG');
  const size = (key: string) => { const v = svg.getAttribute(key); return v && !v.includes('%') ? parseFloat(v) : NaN; };
  const view = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  let [w, h] = view.length === 4 && view[2] > 0 && view[3] > 0 ? [view[2], view[3]] : [size('width'), size('height')];
  if (!(w > 0 && h > 0)) [w, h] = [300, 150];
  if (view.length !== 4) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const k = WORK / Math.max(w, h);
  w *= k; h *= k;
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, w, h };
  } finally { URL.revokeObjectURL(url); }
}

export const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);

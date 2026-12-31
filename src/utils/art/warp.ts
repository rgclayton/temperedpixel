import type { Field } from './field';
import { noise } from './field';
import type { Warp } from './layers';
import type { Art, Group } from './plan';
import { clamp, lerp, rng } from './rng';

/** For any spot on the page, how far away the picture that shows there comes from. In page units. */
export interface Bent { cols: number; rows: number; dx: Float32Array; dy: Float32Array }

const STEP = 1.25;
const smooth = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

function flat(w: number, h: number): Bent {
  const cols = Math.ceil(w / STEP) + 2, rows = Math.ceil(h / STEP) + 2;
  return { cols, rows, dx: new Float32Array(cols * rows), dy: new Float32Array(cols * rows) };
}

/** Where the picture at a spot comes from. */
export function sourceOf({ cols, rows, dx, dy }: Bent, x: number, y: number): [number, number] {
  const gx = clamp(x / STEP, 0, cols - 1.001), gy = clamp(y / STEP, 0, rows - 1.001), X = gx | 0, Y = gy | 0, u = gx - X, v = gy - Y, i = Y * cols + X;
  const at = (d: Float32Array) => (d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + cols] * (1 - u) + d[i + cols + 1] * u) * v;
  return [x + at(dx), y + at(dy)];
}

/** Where a spot in the picture ends up. */
export function landing(bent: Bent, x: number, y: number): [number, number] {
  let a = x, b = y;
  for (let i = 0; i < 24; i++) {
    const [sx, sy] = sourceOf(bent, a, b);
    a += (x - sx) * 0.6; b += (y - sy) * 0.6;
  }
  return [a, b];
}

/** Bend what's already bent a little more, inside a box. */
function push(bent: Bent, x0: number, y0: number, x1: number, y1: number, by: (x: number, y: number) => [number, number] | null) {
  const { cols, rows, dx, dy } = bent, left = Math.max(0, Math.floor(x0 / STEP)), right = Math.min(cols - 1, Math.ceil(x1 / STEP));
  const top = Math.max(0, Math.floor(y0 / STEP)), bottom = Math.min(rows - 1, Math.ceil(y1 / STEP)), wide = right - left + 1;
  if (wide < 1 || bottom < top) return;
  const next = new Float32Array(wide * (bottom - top + 1) * 2);
  for (let j = top, n = 0; j <= bottom; j++) for (let i = left; i <= right; i++, n += 2) {
    const x = i * STEP, y = j * STEP, d = by(x, y), k = j * cols + i;
    if (!d) { next[n] = dx[k]; next[n + 1] = dy[k]; continue; }
    const [sx, sy] = sourceOf(bent, x + d[0], y + d[1]);
    next[n] = sx - x; next[n + 1] = sy - y;
  }
  for (let j = top, n = 0; j <= bottom; j++) for (let i = left; i <= right; i++, n += 2) { dx[j * cols + i] = next[n]; dy[j * cols + i] = next[n + 1]; }
}

/** One drip: hangs `long` below `edge`, stretching the last `reach` above it. Sizes are half widths. */
interface Drip { x: number; edge: number; reach: number; wide: number; long: number }

function dripAt({ x, edge, reach, wide, long }: Drip, u: number, v: number): number {
  const top = edge - reach, tip = edge + long, end = tip + long * 2.2;
  if (v <= top || v >= end || Math.abs(u - x) > wide * 1.8) return 0;
  // Narrow in the middle, with a bead at the tip
  const down = (v - top) / (tip - top), neck = lerp(1.35, 0.72, smooth(down * 1.25)) + 0.38 * Math.exp(-(((v - tip + wide * 0.7) / (wide * 0.9)) ** 2));
  const across = Math.exp(-(((u - x) / (wide * neck)) ** 4));
  return long * across * (v < tip ? smooth(down) : 1 - smooth((v - tip) / (end - tip)));
}

/** Drips along the underside of a shape drawn `k` times the size of its field. `down` is which way is down, seen from the shape itself. */
function dripsOf(field: Field, size: number, k: number, amount: number, seed: string, down: number): Drip[] {
  const r = rng(seed), cos = Math.cos(down), sin = Math.sin(down), far = (Math.hypot(field.w, field.h) / 2) * k, drips: Drip[] = [];
  const inside = (u: number, v: number) => {
    const x = (u * cos + v * sin) / k + field.w / 2, y = (v * cos - u * sin) / k + field.h / 2;
    return x > 0 && y > 0 && x < field.w && y < field.h && field.at(x, y) > 0;
  };
  const gap = clamp(size * 0.24, 9, 40);
  for (let u = -far + gap * r(); u < far; u += gap * lerp(0.65, 1.5, r())) {
    const wide = gap * lerp(0.2, 0.42, r()), long = size * lerp(0.12, 1.05, r() ** 2) * amount;
    let edge = far;
    while (edge > -far && !inside(u, edge)) edge -= 2;
    if (edge > -far) drips.push({ x: u, edge, reach: Math.max(long * 1.3, size * 0.35), wide, long });
  }
  return drips;
}

/** Everything that bends the page: melting shapes first, then the warp brush over the top. */
export function bender({ w, h, groups: first }: Art, { amount: melt, seed }: { amount: number; seed: string }, fields: Field[], ids: number[]) {
  const round = first.some((g) => g.spots.length > 1), short = Math.min(w, h), drips = new Map<string, Drip[]>();
  const melted = (groups: Group[], order: number[]): Bent => {
    const bent = flat(w, h);
    if (!melt) return bent;
    // A kaleidoscope has to match all the way round, so only its shapes melt, each one its own way down
    if (!round) {
      const sway = noise(rng(`${seed}:sway`)), lift = noise(rng(`${seed}:lift`)), much = short * 0.055 * melt, k = 2.1 / short;
      // Eases off at the edges, so nothing is pulled in from past them
      const ease = (v: number, most: number) => smooth(Math.min(v, most - v) / (much * 3));
      push(bent, 0, 0, w, h, (x, y) => [sway(x * k, y * k) * much * ease(x, w), lift(x * k, y * k) * much * ease(y, h)]);
    }
    for (const g of order) for (const { x, y, rot } of groups[g].spots) {
      const down = round ? 0 : rot, grown = groups[g].size / first[g].size, key = `${g}:${groups[g].size}:${down}`;
      let own = drips.get(key);
      if (!own) drips.set(key, (own = dripsOf(fields[g], groups[g].size, grown, melt, `${seed}:${ids[g]}:drips`, -down)));
      const turn = round ? rot : 0, cos = Math.cos(turn), sin = Math.sin(turn), far = ((Math.hypot(fields[g].w, fields[g].h) * grown) / 2 + groups[g].size * 3.4 * melt);
      push(bent, x - far, y - far, x + far, y + far, (px, py) => {
        const u = (px - x) * cos + (py - y) * sin, v = (py - y) * cos - (px - x) * sin;
        let pull = 0;
        for (const drip of own) pull = Math.max(pull, dripAt(drip, u, v));
        return pull ? [pull * sin, -pull * cos] : null;
      });
    }
    return bent;
  };

  const brush = (bent: Bent, { kind, size, pts }: Warp) => {
    const at = (i: number): [number, number] => [pts[i] * w, pts[i + 1] * h], r = (size * short) / 2;
    const near = (x: number, y: number, by: (dx: number, dy: number, k: number) => [number, number]) => push(bent, x - r, y - r, x + r, y + r, (px, py) => {
      const d = Math.hypot(px - x, py - y) / r;
      return d < 1 ? by(px - x, py - y, (1 - d * d) ** 2) : null;
    });
    if (kind === 'drip') {
      const [x, y] = at(0), long = at(pts.length - 2)[1] - y;
      if (long < 1) return;
      const drip: Drip = { x, edge: y, reach: Math.max(long * 1.3, r), wide: r * 0.62, long };
      push(bent, x - r * 1.5, y - drip.reach, x + r * 1.5, y + long * 3.3, (u, v) => { const pull = dripAt(drip, u, v); return pull ? [0, -pull] : null; });
      return;
    }
    for (let i = 0; i < pts.length; i += 2) {
      const [x, y] = at(i);
      if (kind === 'push') {
        if (!i) continue;
        const [a, b] = at(i - 2), n = Math.ceil(Math.hypot(x - a, y - b) / (r * 0.25)), mx = (x - a) / n, my = (y - b) / n;
        for (let s = 1; s <= n; s++) near(a + mx * s, b + my * s, (_, __, k) => [-mx * k, -my * k]);
      } else if (kind === 'back') {
        const { cols, rows, dx, dy } = bent;
        for (let j = Math.max(0, Math.floor((y - r) / STEP)); j <= Math.min(rows - 1, (y + r) / STEP); j++) for (let c = Math.max(0, Math.floor((x - r) / STEP)); c <= Math.min(cols - 1, (x + r) / STEP); c++) {
          const d = Math.hypot(c * STEP - x, j * STEP - y) / r;
          if (d < 1) { const keep = 1 - 0.3 * (1 - d * d) ** 2; dx[j * cols + c] *= keep; dy[j * cols + c] *= keep; }
        }
      } else near(x, y, (dx, dy, k) => {
        if (kind === 'swell' || kind === 'pinch') { const s = (kind === 'swell' ? -0.07 : 0.07) * k; return [dx * s, dy * s]; }
        const t = (kind === 'left' ? 0.13 : -0.13) * k, cos = Math.cos(t), sin = Math.sin(t);
        return [dx * cos - dy * sin - dx, dx * sin + dy * cos - dy];
      });
    }
  };

  let base: { from: Bent; warps: Warp[]; bent: Bent } | null = null;
  const copy = (b: Bent): Bent => ({ ...b, dx: b.dx.slice(), dy: b.dy.slice() });
  return {
    melted,
    /** The newest stroke is redone each time, so it can grow under the pointer */
    brushed(from: Bent, warps: Warp[]): Bent {
      if (!warps.length) return from;
      const before = warps.slice(0, -1);
      if (base?.from !== from || base.warps.length !== before.length || base.warps.some((s, i) => s !== before[i])) {
        const bent = copy(from);
        for (const s of before) brush(bent, s);
        base = { from, warps: before, bent };
      }
      const bent = copy(base.bent);
      brush(bent, warps[warps.length - 1]);
      return bent;
    },
  };
}

/** Draw a picture bent. `from` can be bigger than the page, which keeps stretched parts sharp. */
export function drawBent(to: CanvasRenderingContext2D, from: HTMLCanvasElement, bent: Bent, px: number) {
  const { width, height } = to.canvas, { cols, rows, dx, dy } = bent, k = from.width / width, cell = 1 / (px * STEP);
  to.save();
  to.setTransform(1, 0, 0, 1, 0, 0);
  to.imageSmoothingQuality = 'high';
  to.drawImage(from, 0, 0, width, height);
  to.restore();
  const source = from.getContext('2d')!, W = from.width, H = from.height, tall = 128;
  for (let top = 0; top < height; top += tall) {
    const high = Math.min(tall, height - top), j0 = Math.floor(top * cell), j1 = Math.min(rows - 1, Math.ceil((top + high) * cell) + 1);
    let left = cols, right = -1, lo = 0, hi = 0;
    for (let j = j0; j <= j1; j++) for (let i = 0, n = j * cols; i < cols; i++, n++) if (Math.abs(dx[n]) > 0.01 || Math.abs(dy[n]) > 0.01) {
      left = Math.min(left, i); right = Math.max(right, i); lo = Math.min(lo, dy[n]); hi = Math.max(hi, dy[n]);
    }
    if (right < 0) continue;
    const x0 = Math.max(0, Math.floor((left - 1) / cell)), x1 = Math.min(width, Math.ceil((right + 1) / cell)), wide = x1 - x0;
    if (wide < 1) continue;
    // Past the edge of the page, the picture reflects
    const flip = (v: number, most: number) => { v = v < 0 ? -v : v; return v > most ? Math.max(0, 2 * most - v) : v; };
    const over = (v: number) => clamp(v, 0, H);
    const y0 = Math.floor(over(Math.min(top * k + lo * px * k, 2 * H - (top + high) * k - hi * px * k)) - 2), y1 = Math.ceil(over(Math.max((top + high) * k + hi * px * k, -top * k - lo * px * k)) + 3);
    const a = Math.max(0, y0), b = Math.min(H, y1), read = new Uint32Array(source.getImageData(0, a, W, b - a).data.buffer);
    const img = to.createImageData(wide, high), put = new Uint32Array(img.data.buffer), mostX = W - 1.001, mostY = H - 1.001;
    for (let y = 0, n = 0; y < high; y++) {
      const gy = (y + top + 0.5) * cell, J = Math.min(rows - 2, gy | 0), v = gy - J, row = J * cols;
      for (let x = 0; x < wide; x++, n++) {
        const gx = (x + x0 + 0.5) * cell, I = Math.min(cols - 2, gx | 0), u = gx - I, i = row + I, p = (1 - u) * (1 - v), q = u * (1 - v), r = (1 - u) * v, s = u * v;
        const sx = flip((x + x0 + 0.5 + (dx[i] * p + dx[i + 1] * q + dx[i + cols] * r + dx[i + cols + 1] * s) * px) * k - 0.5, mostX);
        const sy = flip((y + top + 0.5 + (dy[i] * p + dy[i + 1] * q + dy[i + cols] * r + dy[i + cols + 1] * s) * px) * k - 0.5, mostY);
        const X = sx | 0, Y = sy | 0, e = ((sx - X) * 256) | 0, f = ((sy - Y) * 256) | 0, at = (Y - a) * W + X;
        const A = read[at], B = read[at + 1], C = read[at + W], D = read[at + W + 1];
        const pa = (256 - e) * (256 - f), pb = e * (256 - f), pc = (256 - e) * f, pd = e * f;
        put[n] = 0xff000000
          | ((((A & 255) * pa + (B & 255) * pb + (C & 255) * pc + (D & 255) * pd) >>> 16))
          | ((((A >>> 8 & 255) * pa + (B >>> 8 & 255) * pb + (C >>> 8 & 255) * pc + (D >>> 8 & 255) * pd) >>> 16) << 8)
          | ((((A >>> 16 & 255) * pa + (B >>> 16 & 255) * pb + (C >>> 16 & 255) * pc + (D >>> 16 & 255) * pd) >>> 16) << 16);
      }
    }
    to.putImageData(img, x0, top);
  }
}

import type { Rng } from './rng';

/** Distance to a shape's edge at any point: positive inside, negative outside. */
export interface Field {
  w: number;
  h: number;
  at: (x: number, y: number) => number;
  /** Direction of increasing distance. Shorter than 1 along ridges, where the direction is unclear. */
  slope: (x: number, y: number, reach?: number) => [number, number];
}

const FAR = 1e9;

/** Build a field from the shape's opacity (0-255 per pixel). */
export function fieldFrom(alpha: ArrayLike<number>, w: number, h: number): Field {
  const outer = new Float64Array(w * h), inner = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    // Partly covered edge pixels place the edge between pixels, which keeps lines smooth in print
    const a = alpha[i] / 255;
    outer[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2;
    inner[i] = a <= 0 ? 0 : a >= 1 ? FAR : Math.max(0, a - 0.5) ** 2;
  }
  spread(outer, w, h);
  spread(inner, w, h);
  const raw = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) raw[i] = Math.min(Math.sqrt(inner[i]), 2000) - Math.min(Math.sqrt(outer[i]), 2000);
  const d = soften(raw, w, h);

  const at = (x: number, y: number) => {
    x = Math.max(0, Math.min(w - 1.01, x - 0.5));
    y = Math.max(0, Math.min(h - 1.01, y - 0.5));
    const X = x | 0, Y = y | 0, u = x - X, v = y - Y, i = Y * w + X;
    return (d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + w] * (1 - u) + d[i + w + 1] * u) * v;
  };
  return {
    w, h, at,
    slope: (x, y, reach = 4) => [(at(x + reach, y) - at(x - reach, y)) / (2 * reach), (at(x, y + reach) - at(x, y - reach)) / (2 * reach)],
  };
}

/** Exact squared distances (Felzenszwalb and Huttenlocher), columns then rows. */
function spread(g: Float64Array, w: number, h: number) {
  const n = Math.max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), f = new Float64Array(n);
  const pass = (count: number, start: number, step: number) => {
    for (let q = 0; q < count; q++) f[q] = g[start + q * step];
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < count; q++) {
      let s: number;
      do {
        const p = v[k];
        s = (f[q] + q * q - f[p] - p * p) / (2 * (q - p));
      } while (s <= z[k] && --k > -1);
      k++;
      v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, i = 0; q < count; q++) {
      while (z[i + 1] < q) i++;
      g[start + q * step] = (q - v[i]) ** 2 + f[v[i]];
    }
  };
  for (let x = 0; x < w; x++) pass(h, x, w);
  for (let y = 0; y < h; y++) pass(w, y * w, 1);
}

function soften(d: Float32Array, w: number, h: number): Float32Array {
  const out = d.slice();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    out[i] = (4 * d[i] + 2 * (d[i - 1] + d[i + 1] + d[i - w] + d[i + w]) + d[i - w - 1] + d[i - w + 1] + d[i + w - 1] + d[i + w + 1]) / 16;
  }
  return out;
}

export type Noise = (x: number, y: number) => number;

/** Smooth random hills, roughly -1 to 1. */
export function noise(r: Rng): Noise {
  const size = 128, grid = Float32Array.from({ length: size * size }, () => r());
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const layer = (x: number, y: number) => {
    const X = Math.floor(x), Y = Math.floor(y), u = ease(x - X), v = ease(y - Y);
    const g = (a: number, b: number) => grid[(b & (size - 1)) * size + (a & (size - 1))];
    return (g(X, Y) * (1 - u) + g(X + 1, Y) * u) * (1 - v) + (g(X, Y + 1) * (1 - u) + g(X + 1, Y + 1) * u) * v;
  };
  return (x, y) => (layer(x, y) * 0.6 + layer(x * 2.03 + 9, y * 2.03 + 5) * 0.28 + layer(x * 4.1 + 3, y * 4.1 + 7) * 0.12) * 2 - 1;
}

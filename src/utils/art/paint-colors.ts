import { chroma, labToHex, mix, rgbToLab } from './color';
import { photoRect } from './compose';
import type { PhotoLook } from './layers';
import { lerp } from './rng';

/** `amount` is how strongly the photo's light and dark show; `tint` is how much of its color comes along (0 to 1). */
export interface PhotoSource { bitmap: ImageBitmap; spot: [number, number]; amount: number; tint: number; /** Set when the photo is on the page, so colors line up with it */ look: PhotoLook | null }

export type Rgb = [number, number, number];
export const toRgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
export const css = (c: Rgb, k = 1, a = 1) => `rgba(${c.map((v) => Math.max(0, Math.min(255, v * k)) | 0).join(',')},${a.toFixed(3)})`;
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Smooth color scale through the inks. A low gradient setting turns it into flat steps. */
export function ramp(inks: string[], gradient: number): (t: number) => Rgb {
  const last = inks.length - 1;
  const table = Array.from({ length: 256 }, (_, i) => {
    const t = (i / 255) * last, near = Math.round(t), s = lerp(near, t, gradient), k = Math.min(last - 1, Math.floor(s));
    return toRgb(last ? mix(inks[k], inks[k + 1], s - k) : inks[0]);
  });
  return (t) => table[Math.max(0, Math.min(255, Math.round(t * 255)))];
}

export function photoReader({ bitmap, spot, look }: PhotoSource, w: number, h: number): (x: number, y: number) => Rgb {
  // Cover the page with a little room to spare, and aim the busiest part at the middle
  const k = Math.max(w / bitmap.width, h / bitmap.height) * 1.2, small = Math.min(1, 700 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  const cw = (canvas.width = Math.max(2, Math.round(w * small))), ch = (canvas.height = Math.max(2, Math.round(h * small)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const pw = bitmap.width * k, ph = bitmap.height * k;
  const place = (view: number, full: number, at: number) => Math.max(view - full, Math.min(0, view / 2 - at * full));
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingQuality = 'high';
  const at = look ? photoRect(bitmap, look, w, h) : { x: place(w, pw, spot[0]), y: place(h, ph, spot[1]), w: pw, h: ph };
  ctx.drawImage(bitmap, at.x * small, at.y * small, at.w * small, at.h * small);
  return sampler(ctx, small);
}

export function sampler(ctx: CanvasRenderingContext2D, small: number): (x: number, y: number) => Rgb {
  const { width: cw, height: ch } = ctx.canvas, { data } = ctx.getImageData(0, 0, cw, ch);
  return (x, y) => {
    const i = (Math.max(0, Math.min(ch - 1, Math.round(y * small))) * cw + Math.max(0, Math.min(cw - 1, Math.round(x * small)))) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
}
export const brightness = (c: Rgb) => (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;

export const hexOf = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** How much real color a photo pixel has, so grey areas keep the palette's color instead of dulling it. */
export const hueIn = (c: Rgb) => Math.min(1, Math.max(0, (chroma(rgbToLab(...c)) - 0.015) / 0.06));

/** Photo colors look dull once drawn as beads or lines, so turn them up. */
export function vivid(c: Rgb): Rgb {
  const [l, a, b] = rgbToLab(...c), k = Math.min(2.2, 0.2 / Math.max(0.001, Math.hypot(a, b)));
  return toRgb(labToHex([Math.max(0.62, l), a * Math.max(1, k), b * Math.max(1, k)]));
}

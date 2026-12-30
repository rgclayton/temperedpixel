import { clamp, lerp } from './rng';

export type Lab = [number, number, number];

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** sRGB (0-255) to OKLab, where mixes stay vivid and lightness is even across hues. */
export function rgbToLab(r8: number, g8: number, b8: number): Lab {
  const r = toLinear(r8 / 255), g = toLinear(g8 / 255), b = toLinear(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToLinear([L, a, b]: Lab): Lab {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function labToHex(lab: Lab): string {
  let [L, a, b] = lab;
  L = clamp(L, 0, 1);
  // Reduce chroma until the color fits sRGB, so hue survives instead of clipping
  let rgb = labToLinear([L, a, b]);
  for (let i = 0; i < 24 && rgb.some((v) => v < -0.0005 || v > 1.0005); i++) {
    a *= 0.93; b *= 0.93;
    rgb = labToLinear([L, a, b]);
  }
  return '#' + rgb.map((v) => Math.round(toGamma(clamp(v, 0, 1)) * 255).toString(16).padStart(2, '0')).join('');
}

export function hexToLab(hex: string): Lab {
  const n = parseInt(hex.slice(1), 16);
  return rgbToLab(n >> 16, (n >> 8) & 255, n & 255);
}

export const chroma = ([, a, b]: Lab) => Math.hypot(a, b);

export function mix(a: string, b: string, t: number): string {
  const x = hexToLab(a), y = hexToLab(b);
  return labToHex([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)]);
}

/** Shift hue (degrees), lightness (added) and chroma (multiplied). */
export function adjust(hex: string, { hue = 0, light = 0, sat = 1 }): string {
  const [L, a, b] = hexToLab(hex);
  const h = Math.atan2(b, a) + (hue * Math.PI) / 180;
  const c = Math.hypot(a, b) * sat;
  return labToHex([L + light, Math.cos(h) * c, Math.sin(h) * c]);
}

export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1).toFixed(3)})`;
}

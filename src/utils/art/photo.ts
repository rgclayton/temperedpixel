import { chroma, labToHex, rgbToLab, type Lab } from './color';
import { rng } from './rng';

export interface PhotoTraits {
  light: number;
  contrast: number;
  /** Positive is warm, negative is cool */
  warmth: number;
  green: number;
  chroma: number;
  colors: { hex: string; weight: number }[];
  /** One vivid sample of each hue, strongest first */
  hues: { hex: string; weight: number }[];
  /** Most detailed places in the photo, as 0-1 coordinates */
  spots: [number, number][];
  /** What could stand in front of line work, with how clearly it splits from the space above */
  subject?: { front: 'dark' | 'light'; amount: number; split: number };
}

/** Read a small RGBA copy of the photo: overall feel, main colors and where the detail is. */
export function readPhoto(data: Uint8ClampedArray, w: number, h: number): PhotoTraits {
  const labs: Lab[] = [];
  for (let i = 0; i < w * h; i++) labs.push(rgbToLab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]));
  const mean = (f: (l: Lab) => number) => labs.reduce((s, l) => s + f(l), 0) / labs.length;
  const light = mean((l) => l[0]);
  // Vivid areas set the mood, so a grey sky can't cancel out a sunset
  const total = labs.reduce((s, l) => s + chroma(l), 0) || 1;
  const vivid = (f: (l: Lab) => number) => labs.reduce((s, l) => s + f(l) * chroma(l), 0) / total;
  return {
    light,
    contrast: Math.sqrt(mean((l) => (l[0] - light) ** 2)),
    warmth: vivid((l) => l[2] + l[1] * 0.4),
    green: vivid((l) => -l[1]),
    chroma: vivid(chroma),
    colors: mainColors(labs),
    hues: mainHues(labs),
    spots: detailSpots(labs, w, h),
    subject: findSubject(data, w, h),
  };
}

/** Try brightness cut-offs for the one that covers the lower photo most and the upper middle least. */
function findSubject(data: Uint8ClampedArray, w: number, h: number): NonNullable<PhotoTraits['subject']> {
  const above: number[] = [], below: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, light = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    if (y > h * 0.6) below.push(light);
    else if (x > w * 0.2 && x < w * 0.8) above.push(light);
  }
  const share = (list: number[], hit: (l: number) => boolean) => list.filter(hit).length / Math.max(1, list.length);
  let best = { front: 'dark' as 'dark' | 'light', amount: 0.3, split: -1 };
  for (const front of ['dark', 'light'] as const) for (let amount = 0.1; amount < 0.75; amount += 0.05) {
    const hit = front === 'dark' ? (l: number) => l < 15 + amount * 200 : (l: number) => l > 240 - amount * 200;
    const split = share(below, hit) - share(above, hit) * 1.3;
    if (split > best.split) best = { front, amount, split };
  }
  return best;
}

/** Averages turn grey, so sample each part of the color wheel on its own and favor its vivid pixels. */
function mainHues(labs: Lab[], slices = 14): PhotoTraits['hues'] {
  const sums = Array.from({ length: slices }, () => [0, 0, 0, 0, 0]);
  for (const l of labs) {
    const c = chroma(l);
    if (c < 0.03) continue;
    const s = sums[Math.floor(((Math.atan2(l[2], l[1]) / (Math.PI * 2) + 1) % 1) * slices)], k = c * c;
    s[0] += l[0] * k; s[1] += l[1] * k; s[2] += l[2] * k; s[3] += k; s[4]++;
  }
  return sums
    .filter((s) => s[4] / labs.length > 0.004)
    .map((s) => ({ lab: [s[0] / s[3], s[1] / s[3], s[2] / s[3]] as Lab, weight: s[4] / labs.length }))
    .sort((a, b) => Math.sqrt(b.weight) * chroma(b.lab) - Math.sqrt(a.weight) * chroma(a.lab))
    .map(({ lab, weight }) => ({ hex: labToHex(lab), weight }));
}

function mainColors(labs: Lab[], k = 8): PhotoTraits['colors'] {
  const r = rng('colors');
  // Chroma counts extra so small vivid areas get their own group
  const dist = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + 5 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
  const nearest = (l: Lab, list: Lab[]) => list.reduce((best, c, i) => (dist(l, c) < dist(l, list[best]) ? i : best), 0);

  const centers: Lab[] = [labs[Math.floor(r() * labs.length)]];
  while (centers.length < k) {
    const far = labs.reduce<{ d: number; l: Lab }>((best, l) => {
      const d = dist(l, centers[nearest(l, centers)]);
      return d > best.d ? { d, l } : best;
    }, { d: 0, l: labs[0] });
    if (far.d < 0.002) break;
    centers.push(far.l);
  }
  let counts: number[] = [];
  for (let pass = 0; pass < 8; pass++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const l of labs) {
      const s = sums[nearest(l, centers)];
      s[0] += l[0]; s[1] += l[1]; s[2] += l[2]; s[3]++;
    }
    counts = sums.map((s) => s[3]);
    sums.forEach((s, i) => { if (s[3]) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  return centers
    .map((c, i) => ({ hex: labToHex(c), weight: counts[i] / labs.length }))
    .filter((c) => c.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}

function detailSpots(labs: Lab[], w: number, h: number, count = 6): [number, number][] {
  const n = 8;
  const cells: { x: number; y: number; v: number }[] = [];
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    let v = 0, samples = 0, light = 0;
    for (let y = Math.floor((cy * h) / n); y < Math.floor(((cy + 1) * h) / n) - 1; y++) {
      for (let x = Math.floor((cx * w) / n); x < Math.floor(((cx + 1) * w) / n) - 1; x++) {
        const l = labs[y * w + x];
        v += Math.abs(l[0] - labs[y * w + x + 1][0]) + Math.abs(l[0] - labs[(y + 1) * w + x][0]) + chroma(l) * 0.6;
        light += l[0];
        samples++;
      }
    }
    // Noise in near-black areas isn't detail worth showing
    const lit = Math.min(1, 0.15 + (light / Math.max(1, samples)) * 2);
    // Subjects tend to sit near the middle
    const off = Math.hypot((cx + 0.5) / n - 0.5, (cy + 0.5) / n - 0.5);
    cells.push({ x: (cx + 0.5) / n, y: (cy + 0.5) / n, v: (v / Math.max(1, samples)) * (1.2 - off) * lit });
  }
  cells.sort((a, b) => b.v - a.v);
  const spots: [number, number][] = [];
  for (const c of cells) {
    if (spots.length < count && spots.every(([x, y]) => Math.hypot(x - c.x, y - c.y) > 0.2)) spots.push([c.x, c.y]);
  }
  return spots;
}

/** Plain-language summary of what the photo reading found. */
export function describePhoto(t: PhotoTraits): string {
  const parts = [
    t.light > 0.62 ? 'bright' : t.light < 0.4 ? 'dark' : 'mid-toned',
    t.contrast > 0.2 ? 'high contrast' : t.contrast < 0.13 ? 'soft contrast' : 'balanced contrast',
    t.chroma < 0.03 ? 'nearly colorless' : t.warmth > 0.03 ? 'warm' : t.warmth < -0.02 ? 'cool' : 'neutral',
  ];
  return parts.join(', ');
}

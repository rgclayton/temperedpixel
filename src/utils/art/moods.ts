import { adjust, chroma, hexToLab, labToHex, type Lab } from './color';
import type { PhotoTraits } from './photo';
import { rng, clamp, pick, range, type Rng } from './rng';

export interface Palette {
  /** Background gradient, start and end */
  bg: [string, string];
  inks: string[];
}

export const INK_COUNT = 5;

type Range = [number, number];
interface Mood {
  label: string;
  palettes: Palette[];
  density: Range;
  chaos: Range;
  texture: Range;
  /** Chroma multiplier when colors come from a photo */
  sat: number;
  /** Typical photo: lightness, contrast, warmth, green, chroma */
  like: [number, number, number, number, number];
}

const p = (a: string, b: string, ...inks: string[]): Palette => ({ bg: [a, b], inks });

export const moods = {
  midnight: {
    label: 'Midnight', density: [0.5, 0.85], chaos: [0.3, 0.6], texture: [0.15, 0.35], sat: 1.6,
    like: [0.24, 0.17, 0.03, -0.04, 0.08],
    palettes: [
      p('#141023', '#5a1f3d', '#12b5b8', '#ffe3a3', '#ff9340', '#f5336f', '#8a3ff0'),
      p('#120f1f', '#0f3440', '#00a6b4', '#7fe3c0', '#ffd66b', '#ff7a45', '#f0337a'),
      p('#0f1430', '#4a1a52', '#3f8cff', '#8fe0ff', '#ffe0b0', '#ff6f91', '#b03aef'),
    ],
  },
  vintage: {
    label: 'Vintage ink', density: [0.5, 0.85], chaos: [0.2, 0.55], texture: [0.2, 0.45], sat: 1.1,
    like: [0.8, 0.2, 0.02, 0, 0.035],
    palettes: [
      p('#f2eadb', '#fff6e6', '#1b2142', '#6b2457', '#b32c45', '#d8432f', '#f0a03a'),
      p('#f3ead2', '#fbf3df', '#123c4a', '#1f7a78', '#c9a227', '#d95f2b', '#8c1f3f'),
      p('#efe3d0', '#fff4e2', '#2b1b3d', '#3f3f8f', '#8c3a86', '#d9476b', '#f08a4b'),
    ],
  },
  euphoric: {
    label: 'Euphoric', density: [0.55, 0.95], chaos: [0.3, 0.7], texture: [0.1, 0.35], sat: 1.7,
    like: [0.62, 0.2, 0.06, -0.06, 0.11],
    palettes: [
      p('#2b0a5e', '#ff3d81', '#ffd23f', '#ff6b35', '#f72585', '#3ddad7', '#7209b7'),
      p('#ff9e00', '#ff3c6f', '#fff275', '#00c2a8', '#6a0dad', '#ff5da2', '#1f3bff'),
      p('#08255c', '#0fb5ae', '#ff4d6d', '#ffbe0b', '#f8f7ff', '#8338ec', '#ff7b00'),
    ],
  },
  dreamy: {
    label: 'Dreamy', density: [0.25, 0.6], chaos: [0.15, 0.5], texture: [0.3, 0.6], sat: 1.15,
    like: [0.72, 0.12, 0, 0, 0.06],
    palettes: [
      p('#f3d9e8', '#a9c7f0', '#f08fb0', '#7d8fd6', '#f9c784', '#8fd3c7', '#5a4b8a'),
      p('#1d2a52', '#8a6fae', '#f6c6a8', '#e88fb4', '#9fd6e6', '#f4e3b5', '#5a68b8'),
      p('#f7e6c8', '#e6b8a2', '#d98f6f', '#6f9a94', '#e9c46a', '#b5838d', '#4a5a78'),
    ],
  },
  eerie: {
    label: 'Eerie', density: [0.3, 0.7], chaos: [0.45, 0.95], texture: [0.4, 0.8], sat: 1.1,
    like: [0.25, 0.16, 0, 0, 0.03],
    palettes: [
      p('#0b1512', '#1f4a3d', '#b7e04a', '#e8e3c4', '#7a2e4d', '#3f8f7a', '#d9622b'),
      p('#180f1f', '#4b1d3f', '#c9d66b', '#8a4f7d', '#e6d5b8', '#4a7c7e', '#b3243b'),
      p('#d9d4b4', '#8fa38a', '#2f4a3e', '#a63d40', '#c9a227', '#5b4b66', '#6b8f71'),
    ],
  },
  sweet: {
    label: 'Sweet but strange', density: [0.35, 0.75], chaos: [0.1, 0.45], texture: [0.25, 0.55], sat: 1.2,
    like: [0.62, 0.17, 0.06, -0.01, 0.07],
    palettes: [
      p('#f6ead6', '#f0c9c4', '#d8747f', '#b8924a', '#8fb3a5', '#7a3b3b', '#e9b7a9'),
      p('#f4dfe0', '#cfe0d8', '#c94f5d', '#d9b36c', '#7fa59a', '#f0a6b0', '#5e4038'),
      p('#3a1f22', '#8c4a48', '#f2c9b8', '#d9b36c', '#a7c4b5', '#e07a7f', '#f7ead0'),
    ],
  },
  electric: {
    label: 'Electric', density: [0.5, 0.95], chaos: [0.3, 0.8], texture: [0.05, 0.3], sat: 2,
    like: [0.35, 0.2, -0.08, -0.02, 0.12],
    palettes: [
      p('#050014', '#1a0b5e', '#00f5d4', '#f15bb5', '#fee440', '#9b5de5', '#00bbf9'),
      p('#0a0a0f', '#3d0066', '#ff006e', '#3a86ff', '#b8ff00', '#ff9f1c', '#8338ec'),
      p('#001a2c', '#00425c', '#ff2e63', '#08d9d6', '#eaeaea', '#ffde59', '#7b2ff7'),
    ],
  },
  molten: {
    label: 'Molten', density: [0.4, 0.85], chaos: [0.4, 0.9], texture: [0.2, 0.5], sat: 1.6,
    like: [0.38, 0.22, 0.09, -0.05, 0.12],
    palettes: [
      p('#1a0505', '#7a1408', '#ff7b00', '#ffd000', '#d00036', '#ff4d6d', '#5c2a9d'),
      p('#2a0f2e', '#c2410c', '#ffb703', '#fb5607', '#ffe8c2', '#b5179e', '#3a0ca3'),
    ],
  },
  lush: {
    label: 'Lush', density: [0.55, 0.95], chaos: [0.25, 0.65], texture: [0.2, 0.5], sat: 1.5,
    like: [0.46, 0.17, 0.03, 0.03, 0.06],
    palettes: [
      p('#06281f', '#14694f', '#f4a259', '#e63973', '#b5e48c', '#ffd166', '#2ec4b6'),
      p('#e9f0cf', '#8cc7a1', '#e4572e', '#1b7f5c', '#f3a712', '#8e3b8f', '#2e5e9e'),
    ],
  },
} satisfies Record<string, Mood>;

export type MoodId = keyof typeof moods;
export const moodIds = Object.keys(moods) as MoodId[];

/** The mood whose typical photo is closest to this one. */
export function moodForPhoto(t: PhotoTraits): MoodId {
  const v = [t.light, t.contrast, t.warmth, t.green, t.chroma];
  const weight = [1, 1, 4, 5, 3.5];
  const distance = (id: MoodId) => moods[id].like.reduce((sum, x, i) => sum + ((x - v[i]) * weight[i]) ** 2, 0);
  return moodIds.reduce((best, id) => (distance(id) < distance(best) ? id : best));
}

export function moodPalette(id: MoodId, seed: string): Palette {
  const r = rng(seed);
  const base = pick(r, moods[id].palettes as Palette[]);
  const hue = range(r, -10, 10);
  const bg = base.bg.map((c) => adjust(c, { hue })) as [string, string];
  return { bg: r() < 0.5 ? bg : [bg[1], bg[0]], inks: rampOrder(r, base.inks.map((c) => adjust(c, { hue }))) };
}

/** Order inks so neighbors blend well: the shortest path through all of them, in either direction. */
export function rampOrder(r: Rng, inks: string[]): string[] {
  const labs = inks.map(hexToLab);
  let best: number[] = [], shortest = Infinity;
  const visit = (path: number[], length: number) => {
    if (length >= shortest) return;
    if (path.length === inks.length) { best = path; shortest = length; return; }
    for (let i = 0; i < inks.length; i++) {
      if (path.includes(i)) continue;
      const a = labs[path[path.length - 1]], b = labs[i];
      visit([...path, i], length + (a ? Math.hypot(a[0] - b[0], (a[1] - b[1]) * 2, (a[2] - b[2]) * 2) : 0));
    }
  };
  visit([], 0);
  const order = best.map((i) => inks[i]);
  return r() < 0.5 ? order : order.reverse();
}

/** Half the photo's colors, half the mood's, on the photo's background. */
export function blendPalettes(photo: Palette, mood: Palette, seed: string): Palette {
  const inks = [photo.inks[0], photo.inks[2], photo.inks[4], mood.inks[1], mood.inks[3]];
  return { bg: photo.bg, inks: rampOrder(rng(`${seed}:blend`), inks) };
}

/** Build a palette from a photo's own colors, pushed toward the mood's intensity. */
export function photoPalette(t: PhotoTraits, id: MoodId, seed: string): Palette {
  const r = rng(seed);
  const { sat } = moods[id];
  const push = ([, a, b]: Lab, light: number, minChroma: number): string => {
    const c = Math.max(1e-4, Math.hypot(a, b));
    const k = clamp(c * sat, minChroma, 0.27) / c;
    return labToHex([light, a * k, b * k]);
  };
  const labs = t.colors.map(({ hex, weight }) => ({ lab: hexToLab(hex), weight }));
  const ranked = [...labs].sort((x, y) => score(y) - score(x));

  const inks: string[] = [];
  const apart = (lab: Lab) => inks.every((h) => {
    const o = hexToLab(h);
    return Math.hypot(o[0] - lab[0], (o[1] - lab[1]) * 2, (o[2] - lab[2]) * 2) > 0.13;
  });
  // Distinct hues first, turned up to art strength
  const angle = ([, a, b]: Lab) => Math.atan2(b, a);
  for (const lab of t.hues.map((h) => hexToLab(h.hex))) {
    const near = inks.some((h) => Math.cos(angle(hexToLab(h)) - angle(lab)) > 0.9);
    if (inks.length < INK_COUNT - 1 && !near) inks.push(push(lab, clamp(lab[0], 0.5, 0.86), 0.13));
  }
  let greys = 0;
  for (const { lab } of ranked) {
    if (chroma(lab) < 0.025 && greys++) continue;
    // Near-greys carry no real hue, so don't tint them
    const ink = push(lab, clamp(lab[0], 0.38, 0.88), chroma(lab) < 0.025 ? 0 : 0.07);
    if (inks.length < INK_COUNT - 1 && apart(hexToLab(ink))) inks.push(ink);
  }
  // Fill gaps (and always add one spark) from the mood, so quiet photos still sing
  for (const ink of moodPalette(id, seed).inks) {
    if (inks.length < INK_COUNT && apart(hexToLab(ink))) inks.push(ink);
  }
  while (inks.length < INK_COUNT) inks.push(adjust(inks[inks.length - 1], { hue: 50, light: 0.08 }));

  const dark = t.light < 0.55;
  const common = [...labs].sort((x, y) => y.weight - x.weight);
  const base = common[0].lab, other = (common[1] ?? common[0]).lab;
  const bg: [string, string] = dark
    ? [push(base, range(r, 0.16, 0.24), 0.03), push(other, range(r, 0.34, 0.46), 0.06)]
    : [push(base, range(r, 0.88, 0.94), 0.02), push(other, range(r, 0.7, 0.8), 0.05)];
  return { bg, inks: rampOrder(r, inks) };
}

const score = ({ lab, weight }: { lab: Lab; weight: number }) => Math.sqrt(weight) * (0.02 + chroma(lab));

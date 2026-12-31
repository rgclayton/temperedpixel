import { blendPalettes, INK_COUNT, moodForPhoto, moodIds, moodPalette, moods, photoPalette, type MoodId, type Palette } from './moods';
import { patternIds, type PatternId } from './patterns';
import type { PhotoTraits } from './photo';
import { clamp, lerp, pick, type Rng } from './rng';
import { shapeIds, type ShapeId } from './silhouettes';

export const looks = { beads: 'Beads and flow', lines: 'Line art', cut: 'Color shapes' } as const;
export type Look = keyof typeof looks;
export const layouts = { hero: 'One big shape', group: 'Group', kaleidoscope: 'Kaleidoscope' } as const;
export type Layout = keyof typeof layouts;
export const backdrops = { flow: 'Flow lines', contour: 'Contour rings', none: 'None' } as const;
export type Backdrop = keyof typeof backdrops;
/** Where a palette comes from */
export const sources = { palette: 'The mood', photo: 'My photo', both: 'Both' } as const;
export type Source = keyof typeof sources;

export const DPI = 300;
export const MIN_INCHES = 4;
export const MAX_INCHES = 36;
/** A 24 x 36 in poster; bigger canvases run out of memory in some browsers */
export const MAX_AREA = 24 * 36;

export interface PhotoRef { name: string; spots: [number, number][] }

/** Everything needed to redraw a piece exactly, apart from the photo file itself. */
export interface Recipe {
  version: 2;
  look: Look;
  layout: Layout;
  backdrop: Backdrop;
  mood: MoodId;
  width: number;
  height: number;
  seeds: { layout: string; color: string; shapes: string };
  palette: Palette;
  source: Source;
  /** The user picked the background, so don't adapt it to the look */
  ownBackground: boolean;
  /** Empty means any */
  shapes: ShapeId[];
  patterns: PatternId[];
  density: number;
  scale: number;
  chaos: number;
  symmetry: number;
  gradient: number;
  texture: number;
  photoAmount: number;
  /** How much of the build is drawn; below 1 when it was stopped early */
  stop: number;
  photo: PhotoRef | null;
}

export interface Locks { layout: boolean; color: boolean; shapes: boolean }
export interface Wishes { look: Look | 'any'; layout: Layout | 'any'; mood: MoodId | 'any' | 'photo' }
export const anything: Wishes = { look: 'any', layout: 'any', mood: 'any' };

const seed = (r: Rng) => Math.floor(r() * 36 ** 6).toString(36).padStart(6, '0');
const round = (v: number) => Math.round(v * 100) / 100;

export function firstRecipe(r: Rng = Math.random): Recipe {
  const base: Recipe = {
    version: 2, look: 'beads', layout: 'hero', backdrop: 'flow', mood: 'midnight', width: 8, height: 10,
    seeds: { layout: seed(r), color: seed(r), shapes: seed(r) },
    palette: moodPalette('midnight', 'first'), source: 'palette', ownBackground: false, shapes: [], patterns: [],
    density: 0.6, scale: 0.5, chaos: 0.4, symmetry: 8, gradient: 0.7, texture: 0.3, photoAmount: 0.6, stop: 1, photo: null,
  };
  return reroll(base, { layout: false, color: false, shapes: false }, anything, null, r);
}

/** New recipe with everything that isn't locked changed. */
export function reroll(now: Recipe, locks: Locks, wishes: Wishes, photo: PhotoTraits | null, r: Rng = Math.random): Recipe {
  const next: Recipe = { ...now, seeds: { ...now.seeds }, stop: 1 };
  const between = ([lo, hi]: readonly number[]) => round(lerp(lo, hi, r()));

  if (!locks.color) {
    next.seeds.color = seed(r);
    if (photo && wishes.mood === 'photo') next.mood = moodForPhoto(photo);
    else if (wishes.mood === 'any' || wishes.mood === 'photo') next.mood = moodIds[Math.floor(r() * moodIds.length)];
    else next.mood = wishes.mood;
    next.palette = paletteFor(next.mood, next.source, photo, next.seeds.color);
    next.ownBackground = false;
    next.gradient = between([0.7, 1]);
    next.texture = between(moods[next.mood].texture);
  }
  if (!locks.layout) {
    next.seeds.layout = seed(r);
    next.look = wishes.look === 'any' ? pick(r, ['beads', 'beads', 'lines', 'lines', 'cut']) : wishes.look;
    next.layout = wishes.layout === 'any' ? pick(r, ['hero', 'hero', 'group', 'kaleidoscope']) : wishes.layout;
    next.backdrop = pick(r, usualBackdrops[next.look]);
    next.density = between(moods[next.mood].density);
    next.chaos = between(moods[next.mood].chaos);
    next.scale = between([0.25, 0.8]);
    next.symmetry = 5 + Math.floor(r() * 8);
  }
  if (!locks.shapes) next.seeds.shapes = seed(r);
  return next;
}

const usualBackdrops: Record<Look, Backdrop[]> = {
  beads: ['flow', 'flow', 'flow', 'contour'], lines: ['contour', 'contour', 'flow'], cut: ['none', 'none', 'contour', 'flow'],
};

export function paletteFor(mood: MoodId, source: Source, photo: PhotoTraits | null, colorSeed: string): Palette {
  const own = moodPalette(mood, colorSeed);
  if (!photo || source === 'palette') return own;
  const from = photoPalette(photo, mood, colorSeed);
  return source === 'photo' ? from : blendPalettes(from, own, colorSeed);
}

/** Check a recipe file from disk. Returns null if it isn't one; clamps numbers that are out of range. */
export function parseRecipe(text: string): Recipe | null {
  let raw: any;
  try { raw = JSON.parse(text); } catch { return null; }
  if (raw?.version !== 2 || !Object.hasOwn(looks, raw.look) || !Object.hasOwn(layouts, raw.layout) || !Object.hasOwn(backdrops, raw.backdrop) || !moodIds.includes(raw.mood)) return null;

  const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const { bg, inks } = raw.palette ?? {};
  if (!Array.isArray(bg) || bg.length !== 2 || !bg.every(hex)) return null;
  if (!Array.isArray(inks) || inks.length !== INK_COUNT || !inks.every(hex)) return null;

  const num = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  const text8 = (v: unknown) => String(v ?? '').slice(0, 40);
  // Always in our own order: the order feeds the random picks
  const chosen = <T extends string>(all: T[], v: unknown): T[] => (Array.isArray(v) ? all.filter((id) => v.includes(id)) : []);
  const size = fitSize(num(raw.width, MIN_INCHES, MAX_INCHES, 8), num(raw.height, MIN_INCHES, MAX_INCHES, 10));
  const spots = Array.isArray(raw.photo?.spots)
    ? raw.photo.spots.slice(0, 12).filter(Array.isArray).map((s: unknown[]) => [num(s[0], 0, 1, 0.5), num(s[1], 0, 1, 0.5)])
    : [];
  return {
    version: 2, look: raw.look, layout: raw.layout, backdrop: raw.backdrop, mood: raw.mood, ...size,
    seeds: { layout: text8(raw.seeds?.layout), color: text8(raw.seeds?.color), shapes: text8(raw.seeds?.shapes) },
    palette: { bg: [bg[0], bg[1]], inks: [...inks] }, source: Object.hasOwn(sources, raw.source) ? raw.source : 'palette',
    ownBackground: raw.ownBackground === true, shapes: chosen(shapeIds, raw.shapes), patterns: chosen(patternIds, raw.patterns),
    density: num(raw.density, 0, 1, 0.5), scale: num(raw.scale, 0, 1, 0.5), chaos: num(raw.chaos, 0, 1, 0.5),
    symmetry: Math.round(num(raw.symmetry, 3, 12, 8)), gradient: num(raw.gradient, 0, 1, 0.7),
    texture: num(raw.texture, 0, 1, 0.3), photoAmount: num(raw.photoAmount, 0, 1, 0.6), stop: num(raw.stop, 0, 1, 1),
    photo: raw.photo ? { name: String(raw.photo.name ?? 'photo').slice(0, 200), spots } : null,
  };
}

/** Keep a custom size inside the limits. */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const w = clamp(width, MIN_INCHES, MAX_INCHES), h = clamp(height, MIN_INCHES, MAX_INCHES);
  const k = Math.min(1, Math.sqrt(MAX_AREA / (w * h)));
  return { width: round(w * k), height: round(h * k) };
}

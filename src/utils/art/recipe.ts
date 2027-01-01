import { backgroundStyles, type BackgroundId } from './backdrops';
import { parseMix, plainMix, randomStyle, styleFor, styles, type Mix, type Style } from './layers';
import { blendPalettes, INK_COUNT, moodForPhoto, moodIds, moodPalette, moods, photoPalette, type MoodId, type Palette } from './moods';
import { patternIds, type PatternId } from './patterns';
import type { PhotoTraits } from './photo';
import { backgroundOf } from './plan';
import { clamp, lerp, pick, rng, type Rng } from './rng';
import { addOwn, MAX_OWN, shapeIds, silhouettes, type ShapeId } from './silhouettes';

export const looks = { beads: 'Beads and flow', lines: 'Line art', cut: 'Color shapes' } as const;
export type Look = keyof typeof looks;
export const layouts = { hero: 'One big shape', group: 'Group', kaleidoscope: 'Kaleidoscope' } as const;
export type Layout = keyof typeof layouts;
export type Backdrop = BackgroundId | 'none';
export const backdrops = {
  ...Object.fromEntries(Object.entries(backgroundStyles).map(([id, { label }]) => [id, label])), none: 'None',
} as Record<Backdrop, string>;
export const fills = { mood: 'Soft glow', solid: 'One color', linear: 'Straight gradient', radial: 'Round gradient' } as const;
export interface Ground {
  kind: keyof typeof fills;
  /** Direction of a straight gradient, in degrees: 90 runs top to bottom */
  angle: number;
  /** Set when a soft glow is kept, so it stays the same while everything else changes */
  seed?: string;
  glow?: string | null;
}
/** Where a palette comes from */
export const sources = { palette: 'The mood', photo: 'Your photo', both: 'Both' } as const;
export type Source = keyof typeof sources;

export const DPI = 300;
export const MIN_INCHES = 4;
export const MAX_INCHES = 36;
/** A 24 x 36 in poster; bigger canvases run out of memory in some browsers */
const MAX_AREA = 24 * 36;

export const MAX_PIECES = 40;
/** Most copies of shapes in an opened recipe, all together. More than the page can make itself. */
const MAX_COPIES = 1200;
/** Most drawing those copies can add up to, in squares as wide as the page */
const MAX_COPY_WORK = 150;

export interface PhotoRef { name: string; spots: [number, number][] }

/** A shape the user has arranged by hand. Distances scale with the page and the Shape size setting. */
export interface Piece {
  /** Which random draw it came from; copies share one, so they match */
  id: number;
  /** Center, as a share of the page. Kaleidoscope rings share one center. */
  at: [number, number];
  size: number;
  /** x, y and turn of each copy, from the center */
  spots: [number, number, number][];
  shape?: ShapeId;
  pattern?: PatternId;
  /** What Tiny shapes is made of. Left out, it's picked at random. */
  tiny?: ShapeId | 'mix';
  /** Size of the tiny shapes, 0 to 1. Left out, it's 0.5. */
  tinySize?: number;
  /** 0 is far away, 1 is close up. Left out, Depth decides. */
  near?: number;
  color?: string;
}

/** Everything needed to redraw a piece exactly, apart from the photo file itself. */
export interface Recipe extends Mix {
  version: 2;
  look: Look;
  layout: Layout;
  ground: Ground;
  backdrop: Backdrop;
  /** 0.5 is the usual look */
  backdropStrength: number;
  mood: MoodId;
  width: number;
  height: number;
  seeds: { layout: string; color: string; shapes: string };
  palette: Palette;
  source: Source;
  /** The background colors were picked or kept, so don't adapt them to the look */
  ownBackground: boolean;
  /** Empty means any */
  shapes: ShapeId[];
  patterns: PatternId[];
  /** Tiny shapes is in the deck when any pattern goes. Off in recipes from before it existed. */
  tinyToo: boolean;
  density: number;
  scale: number;
  chaos: number;
  /** How far apart near and far shapes are. 0 is flat. */
  depth: number;
  /** How much the shapes drip and the page sways. 0 is solid. */
  melt: number;
  symmetry: number;
  gradient: number;
  texture: number;
  photoAmount: number;
  /** How much of the build is drawn; below 1 when it was stopped early */
  stop: number;
  photo: PhotoRef | null;
  photo2: PhotoRef | null;
  /** Middle of a one-big-shape layout */
  anchor: [number, number];
  /** Null until the user moves or edits a shape */
  pieces: Piece[] | null;
}

export interface Locks { layout: boolean; color: boolean; shapes: boolean; ground: boolean }
export interface Wishes { look: Look | 'any'; layout: Layout | 'any'; mood: MoodId | 'any' | 'photo'; style: Style | 'any'; shapes?: ShapeId[]; patterns?: PatternId[] }
export const anything: Wishes = { look: 'any', layout: 'any', mood: 'any', style: 'any' };

export const seed = (r: Rng) => Math.floor(r() * 36 ** 6).toString(36).padStart(6, '0');
const round = (v: number) => Math.round(v * 100) / 100;

export function firstRecipe(r: Rng = Math.random): Recipe {
  const base: Recipe = {
    version: 2, look: 'beads', layout: 'hero', ground: { kind: 'mood', angle: 90 }, backdrop: 'flow', backdropStrength: 0.5, mood: 'midnight', width: 8, height: 10,
    seeds: { layout: seed(r), color: seed(r), shapes: seed(r) },
    palette: moodPalette('midnight', 'first'), source: 'palette', ownBackground: false, shapes: [], patterns: [], tinyToo: true,
    density: 0.6, scale: 0.5, chaos: 0.4, depth: 0, melt: 0, symmetry: 8, gradient: 0.7, texture: 0.3, photoAmount: 0.6, stop: 1, photo: null, photo2: null,
    anchor: [0.5, 0.5], pieces: null, ...plainMix(),
  };
  return reroll(base, { layout: false, color: false, shapes: false, ground: false }, anything, null, r);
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
    next.ground = { kind: r() < 0.8 ? 'mood' : pick(r, ['linear', 'radial']), angle: Math.floor(r() * 24) * 15 };
    next.gradient = between([0.7, 1]);
    next.texture = between(moods[next.mood].texture);
    next.feel = { ...now.feel, angle: Math.floor(rng(`${next.seeds.color}:slip`)() * 72) * 5 };
  }
  if (!locks.layout) {
    next.seeds.layout = seed(r);
    next.look = wishes.look === 'any' ? pick(r, ['beads', 'beads', 'lines', 'lines', 'cut']) : wishes.look;
    next.layout = wishes.layout === 'any' ? pick(r, ['hero', 'hero', 'group', 'kaleidoscope']) : wishes.layout;
    const backdrop = pick(r, usualBackdrops[next.look].filter((b) => next.layout !== 'kaleidoscope' || !slanted.includes(b)));
    if (!locks.ground) Object.assign(next, { backdrop, backdropStrength: 0.5 });
    next.density = between(moods[next.mood].density);
    next.chaos = between(moods[next.mood].chaos);
    next.scale = between([0.25, 0.8]);
    next.symmetry = 5 + Math.floor(r() * 8);
    next.anchor = [0.5, 0.5];
    next.pieces = null;
    next.strokes = now.strokes.filter((s) => s.on !== 'lines');
    next.warps = [];
    // Beads would hide a photo that fills the shapes
    if (locks.ground && photo && wishes.look === 'any' && next.look === 'beads' && next.layers.some((l) => l.use === 'shape')) next.look = 'lines';
    if (photo && !locks.ground) Object.assign(next, restyle(next, wishes.style === 'any' ? randomStyle(photo, r) : wishes.style, photo, wishes.look === 'any', r));
  }
  if (locks.ground) Object.assign(next, keepGround(now, next.palette));
  else if (locks.layout && locks.color) {
    // The background is the part being changed, so make sure it does
    next.backdrop = pick(r, usualBackdrops[now.look].filter((b) => b !== now.backdrop && (now.layout !== 'kaleidoscope' || !slanted.includes(b))));
    next.backdropStrength = 0.5;
    next.ground = { ...now.ground, kind: pick(r, ['mood', 'mood', 'linear', 'radial']), angle: Math.floor(r() * 24) * 15 };
  }
  if (!locks.shapes) {
    next.seeds.shapes = seed(r);
    next.shapes = wishes.shapes ?? now.shapes;
    next.patterns = wishes.patterns ?? now.patterns;
    next.tinyToo = true;
  }
  return next;
}

/** Hold the background as it looks now, whatever happens to the other colors. */
export function keepGround(now: Recipe, palette: Palette): Pick<Recipe, 'palette' | 'ownBackground' | 'ground'> {
  const { pair, glow } = backgroundOf(now);
  return { palette: { ...palette, bg: pair }, ownBackground: true, ground: { ...now.ground, seed: now.ground.seed ?? now.seeds.color, glow } };
}

/** Apply a photo style. `anyLook` lets it pick the look too. */
export function restyle(now: Recipe, style: Style, photo: PhotoTraits, anyLook: boolean, r: Rng = Math.random): Partial<Recipe> {
  const { photo: first, lines, look, backdrop, anchor } = styleFor(style, now.layers[0], photo, r);
  return { layers: [first, now.layers[1]], lines, anchor, ...(anyLook && look ? { look } : {}), ...(backdrop ? { backdrop } : {}) };
}
export { styles };

export const usualBackdrops: Record<Look, Backdrop[]> = {
  beads: ['flow', 'flow', 'flow', 'contour', 'coral', 'ripples', 'raised', 'halftone', 'stars', 'sunburst'],
  lines: ['contour', 'contour', 'flow', 'flow', 'sunburst', 'ripples', 'raised', 'waves', 'halftone', 'stars'],
  cut: ['none', 'none', 'contour', 'flow', 'sunburst', 'waves', 'halftone', 'stars', 'coral'],
};

/** These run in one direction, which breaks up a kaleidoscope. */
export const slanted: Backdrop[] = ['raised', 'waves'];

export function paletteFor(mood: MoodId, source: Source, photo: PhotoTraits | null, colorSeed: string): Palette {
  const own = moodPalette(mood, colorSeed);
  if (!photo || source === 'palette') return own;
  const from = photoPalette(photo, mood, colorSeed);
  return source === 'photo' ? from : blendPalettes(from, own, colorSeed);
}

/** Uploaded shapes the recipe uses. Keep this order: it feeds the random picks. */
export const ownIn = (recipe: Recipe): ShapeId[] =>
  [...new Set([...recipe.shapes, ...(recipe.pieces ?? []).flatMap((p) => p.shape ?? []), ...(recipe.pieces ?? []).flatMap((p) => (p.tiny && p.tiny !== 'mix' ? p.tiny : []))])].filter((id) => !shapeIds.includes(id));

/** The recipe as a file, with the outlines of any uploaded shapes. */
export function recipeText(recipe: Recipe): string {
  const own = ownIn(recipe).map((id) => ({ label: silhouettes[id].label, path: silhouettes[id].path }));
  return JSON.stringify(own.length ? { ...recipe, own } : recipe, null, 2);
}

/** Check a recipe file from disk. Returns null if it isn't one; clamps numbers that are out of range. */
export function parseRecipe(text: string): Recipe | null {
  try { return readRecipe(JSON.parse(text)); } catch { return null; }
}
function readRecipe(raw: any): Recipe | null {
  if (raw?.version !== 2 || !Object.hasOwn(looks, raw.look) || !Object.hasOwn(layouts, raw.layout) || !Object.hasOwn(backdrops, raw.backdrop) || !moodIds.includes(raw.mood)) return null;

  const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const { bg, inks } = raw.palette ?? {};
  if (!Array.isArray(bg) || bg.length !== 2 || !bg.every(hex)) return null;
  if (!Array.isArray(inks) || inks.length !== INK_COUNT || !inks.every(hex)) return null;

  const num = (v: unknown, lo: number, hi: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  // Seeds end up in file names
  const text8 = (v: unknown) => String(v ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 40);
  // Always in our own order: the order feeds the random picks
  const chosen = <T extends string>(all: T[], v: unknown): T[] => (Array.isArray(v) ? all.filter((id) => v.includes(id)) : []);
  const own = (Array.isArray(raw.own) ? raw.own.slice(0, MAX_OWN + MAX_PIECES) : []).flatMap((v: any): ShapeId[] => { const id = addOwn(v); return id ? [id] : []; });
  const allShapes = [...shapeIds, ...own];
  const size = fitSize(num(raw.width, MIN_INCHES, MAX_INCHES, 8), num(raw.height, MIN_INCHES, MAX_INCHES, 10));
  const pair = (v: any): [number, number] => [num(v?.[0], 0, 1, 0.5), num(v?.[1], 0, 1, 0.5)];
  const photoRef = (v: any): PhotoRef | null => v ? {
    name: String(v.name ?? 'photo').slice(0, 200), spots: Array.isArray(v.spots) ? v.spots.slice(0, 12).filter(Array.isArray).map(pair) : [],
  } : null;
  let copies = MAX_COPIES, work = MAX_COPY_WORK;
  const melt = num(raw.melt, 0, 1, 0);
  const spots = (v: unknown, size: number): Piece['spots'] => {
    const each = size * size + (melt ? 0.1 + size * 0.6 : 0.02);
    const list = (Array.isArray(v) ? v : []).slice(0, Math.max(1, Math.min(200, copies, Math.floor(work / each))));
    copies -= list.length;
    work -= list.length * each;
    return list.length ? list.map((s: any) => [num(s?.[0], -9, 9, 0), num(s?.[1], -9, 9, 0), num(s?.[2], -99, 99, 0)]) : [[0, 0, 0]];
  };
  const pieces = Array.isArray(raw.pieces) && raw.pieces.length ? raw.pieces.slice(0, MAX_PIECES).map((v: any): Piece => ({
    id: Math.round(num(v?.id, 0, 999, 0)), at: [num(v?.at?.[0], -1, 2, 0.5), num(v?.at?.[1], -1, 2, 0.5)], size: num(v?.size, 0.01, 2, 0.2),
    spots: spots(v?.spots, num(v?.size, 0.01, 2, 0.2)),
    ...(allShapes.includes(v?.shape) ? { shape: v.shape } : {}), ...(patternIds.includes(v?.pattern) ? { pattern: v.pattern } : {}), ...(v?.tiny === 'mix' || allShapes.includes(v?.tiny) ? { tiny: v.tiny } : {}), ...(typeof v?.tinySize === 'number' ? { tinySize: num(v.tinySize, 0, 1, 0.5) } : {}), ...(typeof v?.near === 'number' ? { near: num(v.near, 0, 1, 0.5) } : {}), ...(hex(v?.color) ? { color: v.color } : {}),
  })) : null;
  const g = raw.ground ?? {};
  const ground: Ground = {
    kind: Object.hasOwn(fills, g.kind) ? g.kind : 'mood', angle: num(g.angle, 0, 360, 90),
    ...(typeof g.seed === 'string' ? { seed: text8(g.seed) } : {}), ...(g.glow === null || hex(g.glow) ? { glow: g.glow } : {}),
  };
  return {
    version: 2, look: raw.look, layout: raw.layout, ground, backdrop: raw.backdrop, backdropStrength: num(raw.backdropStrength, 0, 1, 0.5), mood: raw.mood, ...size,
    seeds: { layout: text8(raw.seeds?.layout), color: text8(raw.seeds?.color), shapes: text8(raw.seeds?.shapes) },
    palette: { bg: [bg[0], bg[1]], inks: [...inks] }, source: Object.hasOwn(sources, raw.source) ? raw.source : 'palette',
    ownBackground: raw.ownBackground === true, shapes: chosen(allShapes, raw.shapes), patterns: chosen(patternIds, raw.patterns), tinyToo: raw.tinyToo === true,
    density: num(raw.density, 0, 1, 0.5), scale: num(raw.scale, 0, 1, 0.5), chaos: num(raw.chaos, 0, 1, 0.5), depth: num(raw.depth, 0, 1, 0), melt,
    symmetry: Math.round(num(raw.symmetry, 3, 12, 8)), gradient: num(raw.gradient, 0, 1, 0.7),
    texture: num(raw.texture, 0, 1, 0.3), photoAmount: num(raw.photoAmount, 0, 1, 0.6), stop: num(raw.stop, 0, 1, 1),
    photo: photoRef(raw.photo), photo2: photoRef(raw.photo2), anchor: pair(raw.anchor), pieces, ...parseMix(raw),
  };
}

/** Keep a custom size inside the limits. */
export function fitSize(width: number, height: number): { width: number; height: number } {
  const w = clamp(width, MIN_INCHES, MAX_INCHES), h = clamp(height, MIN_INCHES, MAX_INCHES);
  const k = Math.min(1, Math.sqrt(MAX_AREA / (w * h)));
  return { width: round(w * k), height: round(h * k) };
}

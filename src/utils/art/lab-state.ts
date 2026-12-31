import type { Shown } from './compose';
import type { Tool } from './edit';
import type { Photos } from './paint';
import type { PhotoTraits } from './photo';
import type { Plan } from './plan';
import type { Locks, Recipe, Wishes } from './recipe';
import type { ShapeId } from './silhouettes';

export interface Photo { name: string; bitmap: ImageBitmap; traits: PhotoTraits }
export type Pair = [Photo | null, Photo | null];
export type Tab = 'shapes' | 'background' | 'photo' | 'color' | 'finish';
/** Where a new photo goes. "swap" takes over the old one's place; null starts a new piece. */
export type Aim = 'page' | 'shape' | 'guide' | 'swap' | null;
export interface Showing { animate?: boolean; keep?: boolean; draft?: boolean }

/** What the parts of the page share */
export interface Lab {
  $: <T extends HTMLElement>(sel: string) => T;
  all: <T extends HTMLElement>(sel: string) => T[];
  /** Aborted when the visitor leaves the page */
  signal: AbortSignal;

  recipe: Recipe;
  photos: Pair;
  /** Which photo is being adjusted */
  layer: 0 | 1;
  tool: Tool;
  selected: number | null;
  /** What Surprise me may draw from. Doesn't touch the piece on screen. */
  pool: { shapes: ShapeId[]; patterns: Recipe['patterns'] };
  /** Uploaded shapes on offer. Art keeps using one after it leaves this list. */
  mine: ShapeId[];
  /** Counts what was picked last, so a slow file can't land on top of a newer choice */
  turns: { photo: [number, number]; recipe: number };
  dropLoads: () => void;

  say: (text: string) => void;
  /** Match the controls to the recipe */
  sync: () => void;
  openTab: (id: Tab) => void;
  /** Draw the recipe. Returns false if something newer took over. A draft skips the thumbnail and undo step. */
  show: (how?: Showing) => Promise<boolean>;
  /** Redraw after a change */
  tweak: () => void;
  /** Take a changed recipe and redraw */
  accept: (next: Recipe) => void;
  /** Keep drawing the newest settings while a slider moves, then record the result once it rests */
  preview: () => Promise<void>;
  recolor: () => void;
  surprise: (set?: Partial<Recipe>) => void;

  locks: () => Locks;
  setKeep: (...ids: string[]) => void;
  wishes: () => Wishes;
  /** Clear every limit on Surprise me */
  anything: () => void;
  /** Whether the visitor asked for less motion */
  calm: () => boolean;
}

/** Marks drawn between clock checks */
export const BATCH = 12;

export const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** Plans with the same key have the same marks */
export const keyOf = (p: Plan) => JSON.stringify(p.art);

export const toggle = <T extends string>(ids: T[], on: T[], id: string) => ids.filter((x) => (x === id) !== on.includes(x));

/** Patterns a look can show */
export const allowed = (look: string, id: string) => (look === 'beads' ? id === 'beads' || id === 'tiny' : look !== 'lines' || id !== 'beads');

/** Join names as "a, b and c" */
export const list = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

export const shownFor = (r: Recipe, from: Pair): Shown[] => r.layers.flatMap((look, i) => {
  const p = from[i];
  return p && look.use !== 'guide' ? [{ bitmap: p.bitmap, look, strokes: r.strokes.filter((s) => s.on === (i ? 'photo2' : 'photo')) }] : [];
});

export const photosFor = (r: Recipe, from: Pair): Photos => ({
  guide: from[0] && {
    bitmap: from[0].bitmap, spot: r.photo?.spots[0] ?? [0.5, 0.5], amount: r.photoAmount, tint: { palette: 0, both: 0.5, photo: 1 }[r.source],
    look: r.layers[0].use === 'guide' ? null : r.layers[0],
  },
  shown: shownFor(r, from),
});

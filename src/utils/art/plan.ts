import { adjust, hexToLab, labToHex, mix } from './color';
import { firstPatterns, patternIds, type PatternId, type PatternOptions } from './patterns';
import type { Mix } from './layers';
import type { Backdrop, Ground, Look, Piece, Recipe } from './recipe';
import { clamp, lerp, pick, range, rng, shuffle, type Rng } from './rng';
import { basicShapes, shapeIds, type ShapeId } from './silhouettes';

export interface Spot { x: number; y: number; rot: number }
export interface Group {
  shape: ShapeId;
  pattern: PatternId;
  /** Half the longest side */
  size: number;
  options: PatternOptions;
  /** Copies share one drawing, which is what makes a kaleidoscope match all the way round */
  spots: Spot[];
  /** So far away that the background lines run in front of it */
  beyond?: boolean;
}
/** Everything about a piece except color. */
export interface Art {
  w: number;
  h: number;
  groups: Group[];
  backdrop: { kind: Backdrop; options: PatternOptions };
}
export interface Colors {
  bg: [string, string];
  inks: string[];
  ground: { kind: Ground['kind']; angle: number; seed: string; glow: string | null };
  seed: string;
  gradient: number;
  texture: number;
  /** A shape's own color, by group */
  own: (string | undefined)[];
  /** Which original shape each group came from, and which originals were drawn in beads */
  ids: number[];
  beads: boolean[];
}
export interface Plan { /** How close each shape is, 0 to 1. Null when the piece is flat. */ near: number[] | null; depth: number; melt: { amount: number; seed: string }; look: Look; art: Art; colors: Colors; mix: Mix; /** How bold the background pattern is; 0.5 is its usual look */ backdropStrength: number; /** Shapes were moved by hand, so they may overlap */ stacked: boolean }

/** Short side in units. Very long canvases get a smaller one, to cap the work. */
const SHORT = 600, MOST = 700_000;

/** Turn a recipe into a plan. Pure: same recipe, same plan. */
export function plan(recipe: Recipe): Plan {
  const { width, height, seeds, density, chaos } = recipe;
  const long = Math.max(width, height) / Math.min(width, height), short = Math.min(SHORT, Math.sqrt(MOST / long));
  const unit = short / Math.min(width, height), w = width * unit, h = height * unit;
  const places = recipe.pieces
    ? recipe.pieces.map((p) => ({ ...p, ...unpack(p, w, h, recipe.scale) }))
    : arrange(recipe, rng(`${seeds.layout}:${recipe.layout}`), w, h).map((p, id): Placed => ({ ...p, id }));

  const near = recipe.depth ? places.map((p) => p.near ?? distanceOf(recipe, p, w, h)) : null;
  const beyond = near?.map((n, i) => places[i].spots.length === 1 && n < 0.38 * recipe.depth) ?? [];
  if (near) places.forEach((p, i) => { p.size *= lerp(1, near[i] < 0.6 ? lerp(0.5, 1, near[i] / 0.6) : lerp(1, 1.6, (near[i] - 0.6) / 0.4), recipe.depth * (p.spots.length > 1 ? 0.3 : 1)); });

  // One shape stream per place, so moving things never changes what they are
  const cast = rng(`${seeds.shapes}:cast`);
  const shapes = recipe.shapes.length ? recipe.shapes : shapeIds;
  const flash = shapes.filter((id) => !basicShapes.includes(id));
  const lead = pick(cast, flash.length && cast() < 0.8 ? flash : shapes);
  const others = shuffle(cast, shapes.filter((id) => id !== lead)).slice(0, 3);
  const fits = (ids: PatternId[]) => ids.filter((id) => recipe.look !== 'lines' || id !== 'beads');
  const picked = fits(recipe.patterns), pool = shuffle(cast, picked.length ? picked : fits(recipe.tinyToo ? [...patternIds, 'tiny'] : firstPatterns));
  const base = lerp(6.6, 3.7, density);

  const groups = places.map(({ size, spots, id: i, ...own }, place): Group => {
    const dealt = pool[i % pool.length], wanted = own.pattern && fits([own.pattern]).length ? own.pattern : dealt;
    const pattern = recipe.look === 'beads' && wanted !== 'tiny' ? 'beads' : wanted;
    const shape = own.shape ?? (i === 0 || !others.length ? lead : others[(i - 1) % others.length]);
    return {
      shape, pattern, size, spots, ...(beyond[place] && !beyond.every(Boolean) ? { beyond: true } : {}),
      options: {
        seed: `${seeds.shapes}:${i}`, chaos, gap: base * clamp(size / (short * 0.36), 0.62, 1),
        ...(pattern === 'tiny' ? { tiny: tinyFor(own.tiny, recipe.shapes, shape, rng(`${seeds.shapes}:${i}:tiny`)), ...(own.tinySize === undefined ? {} : { tinySize: tinyGrowth(own.tinySize) }) } : {}),
      },
    };
  });
  const { bg, glow } = backgroundOf(recipe);
  return {
    near, depth: recipe.depth, melt: { amount: recipe.melt, seed: seeds.shapes }, look: recipe.look,
    art: { w, h, groups, backdrop: { kind: recipe.backdrop, options: { seed: `${seeds.layout}:backdrop`, chaos, gap: base * 1.12 } } },
    colors: { bg, inks: recipe.palette.inks, ground: { kind: recipe.ground.kind, angle: recipe.ground.angle, seed: recipe.ground.seed ?? seeds.color, glow }, seed: seeds.color, gradient: recipe.gradient, texture: recipe.texture, own: places.map((p) => p.color),
      ids: places.map((p) => p.id), beads: Array.from({ length: Math.max(0, ...places.map((p) => p.id)) + 1 }, (_, i) => recipe.look === 'beads' || pool[i % pool.length] === 'beads') },
    mix: { layers: recipe.layers, lines: recipe.lines, strokes: recipe.strokes, warps: recipe.warps, finish: recipe.finish, feel: recipe.feel, focus: recipe.focus },
    backdropStrength: recipe.backdropStrength,
    stacked: recipe.pieces !== null,
  };
}

/** How close a shape is when nobody has said. Based on its id, so moving it or its neighbors changes nothing. */
function distanceOf({ depth, focus, layout, pieces }: Recipe, { id, spots }: Placed, w: number, h: number): number {
  const usual = layout === 'kaleidoscope' ? Math.max(0.1, 0.95 - id * 0.17) : id ? (id * 0.618 + 0.3) % 1 : 0.6;
  if (!focus.amount || pieces || spots.length > 1) return usual;
  // What the eye should land on comes forward. `toPieces` keeps the result once shapes are moved.
  const away = Math.hypot(spots[0].x - focus.at[0] * w, spots[0].y - focus.at[1] * h) / Math.min(w, h);
  return lerp(usual, Math.exp(-((away / 0.4) ** 2)), focus.amount * depth * 0.5);
}

/** 0.5 is the usual size */
const tinyGrowth = (v: number) => (v < 0.5 ? lerp(0.55, 1, v * 2) : lerp(1, 3.2, v * 2 - 1));

/** Bold shapes that still read when they're very small */
export const smallShapes: ShapeId[] = ['skull', 'eye', 'moth', 'heart', 'mushroom', 'bolt', 'star', 'moon', 'hand', 'circle', 'triangle'];
function tinyFor(own: Piece['tiny'], picked: ShapeId[], shape: ShapeId, r: Rng): ShapeId[] {
  const deck = shuffle(r, picked.length ? picked : smallShapes), rest = deck.filter((id) => id !== shape);
  if (own && own !== 'mix') return [own];
  return own === 'mix' ? deck.slice(0, 4) : [rest[0] ?? shape];
}

export const growth = (scale: number) => lerp(0.75, 1.15, scale);

function unpack({ at, size, spots }: Piece, w: number, h: number, scale: number): Place {
  const k = Math.min(w, h) * growth(scale);
  return { size: size * k, spots: spots.map(([x, y, rot]) => ({ x: at[0] * w + x * k, y: at[1] * h + y * k, rot })) };
}

/** Turn the current layout into pieces the user can move. */
export function toPieces(recipe: Recipe): Piece[] {
  if (recipe.pieces) return recipe.pieces;
  const { w, h, groups } = plan({ ...recipe, depth: 0 }).art, k = Math.min(w, h) * growth(recipe.scale), rings = recipe.layout === 'kaleidoscope';
  const near = recipe.focus.amount ? plan(recipe).near : null;
  return groups.map(({ size, spots }, id) => {
    const [x, y] = rings ? [w / 2, h / 2] : [spots[0].x, spots[0].y];
    return { id, at: [x / w, y / h], size: size / k, spots: spots.map((s) => [(s.x - x) / k, (s.y - y) / k, s.rot]), ...(near ? { near: near[id] } : {}) };
  });
}

/** Middle of a shape, as a share of the page. The first shape leads the piece. */
export function middleOf(recipe: Recipe, i = 0): [number, number] {
  return toPieces(recipe)[i].at.map((v) => clamp(v, 0, 1)) as [number, number];
}

type Place = { size: number; spots: Spot[] };
type Placed = Place & Pick<Piece, 'id' | 'shape' | 'pattern' | 'tiny' | 'tinySize' | 'near' | 'color'>;

function arrange(recipe: Recipe, r: Rng, w: number, h: number): Place[] {
  const { chaos } = recipe, short = Math.min(w, h), grow = growth(recipe.scale);
  const tilt = (most: number) => (r() - 0.5) * most * chaos;

  if (recipe.layout === 'hero') {
    const [ax, ay] = recipe.anchor, off = ax !== 0.5 || ay !== 0.5, size = Math.min(short * 0.45 * grow, short * 0.49) * (off ? 0.85 : 1);
    const hero = { size, spots: [{ x: w * ax + tilt(w * 0.06), y: h * ay + tilt(h * 0.06), rot: tilt(0.5) }] };
    const extras = recipe.look === 'cut' ? 3 + Math.floor(r() * 4) : r() < 0.3 ? 2 + Math.floor(r() * 3) : 0;
    return extras ? [{ ...hero, size: size * 0.8 }, ...scatter(r, w, h, [{ ...hero.spots[0], size: size * 0.8 }], extras, short * 0.17 * grow, chaos)] : [hero];
  }

  if (recipe.layout === 'group') {
    const size = short * range(r, 0.27, 0.36) * grow;
    const first = { x: w * pick(r, [0.36, 0.5, 0.64]), y: h * pick(r, [0.33, 0.42, 0.62]), rot: tilt(1) };
    first.x = clamp(first.x, size * 0.9, w - size * 0.9);
    first.y = clamp(first.y, size * 0.9, h - size * 0.9);
    return [{ size, spots: [first] }, ...scatter(r, w, h, [{ ...first, size }], Math.round(lerp(4, 11, recipe.density)), size * 0.72, chaos)];
  }

  // Rings of copies around the middle, each turned to face outward
  const n = recipe.symmetry, x = w / 2, y = h / 2, middle = short * range(r, 0.17, 0.25) * grow;
  const out: Place[] = [{ size: middle, spots: [{ x, y, rot: 0 }] }];
  const reach = Math.hypot(w, h) / 2;
  let edge = middle * 1.02;
  for (let ring = 0; ring < 6 && edge < reach * 0.96; ring++) {
    const share = Math.sin(Math.PI / n);
    // Size and radius depend on each other: touching neighbors, touching the ring inside
    const size = Math.min((edge * share) / Math.max(0.12, 1 - share), short * 0.2 * grow) * range(r, 0.82, 1);
    const radius = edge + size;
    // Wide rings have room for two or three copies per mirror
    const copies = n * Math.max(1, Math.floor((Math.PI * radius) / (size * 1.08 * n)));
    const turn = ring % 2 ? Math.PI / copies : 0, flip = r() < 0.3 ? Math.PI : 0;
    out.push({ size, spots: Array.from({ length: copies }, (_, i) => {
      const a = (i / copies) * Math.PI * 2 + turn - Math.PI / 2;
      return { x: x + Math.cos(a) * radius, y: y + Math.sin(a) * radius, rot: a + Math.PI / 2 + flip };
    }) });
    edge = radius + size * 0.8;
  }
  return out;
}

/** Fit smaller shapes into the open space, biggest first. */
function scatter(r: Rng, w: number, h: number, taken: { x: number; y: number; size: number }[], count: number, biggest: number, chaos: number): Place[] {
  const out: Place[] = [], placed = [...taken];
  for (let i = 0; i < count; i++) {
    let best: { x: number; y: number; size: number } | null = null;
    for (let t = 0; t < 220; t++) {
      const x = r() * w, y = r() * h;
      const room = Math.min(...placed.map((p) => Math.hypot(p.x - x, p.y - y) - p.size), (Math.min(x, w - x, y, h - y) + 8) * 1.05);
      const size = Math.min(room * 0.95, biggest * (1 - (i / count) * 0.6));
      if (!best || size > best.size) best = { x, y, size };
    }
    if (!best || best.size < 22) break;
    placed.push(best);
    out.push({ size: best.size, spots: [{ x: best.x, y: best.y, rot: (r() - 0.5) * (0.4 + chaos * 2) }] });
  }
  return out;
}

/** Fit the background to the look: beads glow on dark, line art needs clear dark or light paper. */
/** Background colors as they'll be painted. `pair` keeps the second color while only one shows. */
export function backgroundOf({ look, palette, ownBackground, ground, seeds }: Recipe): { bg: [string, string]; pair: [string, string]; glow: string | null } {
  const { kind } = ground;
  let pair = palette.bg;
  if (!ownBackground) {
    if (look !== 'cut') {
      const labs = palette.bg.map(hexToLab), light = (labs[0][0] + labs[1][0]) / 2;
      const pale = look === 'lines' && light > 0.62;
      pair = labs.map(([, a, b], i) => {
        const c = Math.hypot(a, b) || 1, k = Math.min(1, (pale ? 0.03 : 0.085) / c);
        return labToHex([pale ? [0.93, 0.97][i] : [0.19, 0.31][i], a * k, b * k]);
      }) as [string, string];
    }
    // The usual pair is too close together to read as a gradient
    if (kind === 'linear') pair = [pair[0], mix(pair[1], palette.inks[2], 0.5)];
    if (kind === 'radial') pair = [mix(pair[1], palette.inks[2], 0.5), pair[0]];
    if (kind === 'solid') pair = [mix(...pair, 0.5), pair[1]];
  }
  const auto = () => { const r = rng(`${seeds.color}:paint`); for (let i = 0; i < 4; i++) r(); return pick(r, palette.inks); };
  const glow = kind !== 'mood' ? null : ground.glow !== undefined ? ground.glow : look === 'cut' ? auto() : null;
  return { bg: kind === 'solid' ? [pair[0], pair[0]] : pair, pair, glow };
}

/** Push a color away from its background until it reads clearly. */
export function readable(ink: string, ground: string, gap = 0.3): string {
  const a = hexToLab(ink)[0], b = hexToLab(ground)[0];
  if (Math.abs(a - b) >= gap) return ink;
  const goal = b > 0.62 || (b > 0.45 && a < b) ? b - gap : b + gap;
  return goal > 1 || goal < 0 ? mix(ink, b > 0.5 ? '#120c1c' : '#fff6e6', 0.7) : adjust(ink, { light: goal - a });
}

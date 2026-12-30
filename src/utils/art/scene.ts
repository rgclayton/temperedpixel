import { hexToLab, mix } from './color';
import { familyMotifs, heroMotifs, type Motif, type Paint } from './motifs';
import type { Recipe } from './recipe';
import { clamp, int, lerp, pick, range, rng, type Rng } from './rng';

type Point = [number, number];

interface Base { x: number; y: number; size: number; paint: Paint; seed: string }
export type Item =
  | (Base & { kind: 'motif'; motif: Motif; rot: number; flip: boolean; shadow: boolean })
  | (Base & { kind: 'wash'; strength: number })
  | (Base & { kind: 'disc' })
  | (Base & { kind: 'dot' })
  | (Base & { kind: 'ribbon'; pts: Point[]; stripes: number })
  /** A round or blobby window onto the photo; `spot` is 0-1, `zoom` is the share of its short side shown */
  | (Base & { kind: 'photo'; spot: Point; zoom: number; shape: 'circle' | 'blob'; petals: number })
  | (Base & { kind: 'photo-fill'; spot: Point; rot: number; strength: number });

export interface Scene {
  /** Units, not pixels: the short side is always 1000 */
  w: number;
  h: number;
  bg: [string, string];
  bgAngle: number;
  line: string;
  paper: string;
  texture: number;
  seed: string;
  items: Item[];
  /** Mirror-pair count; 0 for no symmetry. Items are then placed from the center, inside one wedge. */
  symmetry: number;
  turn: number;
}

/** Turn a recipe into a list of things to draw. Pure: same recipe, same scene. */
export function compose(recipe: Recipe): Scene {
  const { width, height, palette, seeds, gradient } = recipe;
  const unit = 1000 / Math.min(width, height);
  const w = width * unit, h = height * unit;
  const all = [...palette.bg, ...palette.inks];
  const byLight = [...all].sort((a, b) => hexToLab(a)[0] - hexToLab(b)[0]);
  const line = mix(byLight[0], '#0a0610', 0.45);
  const paper = mix(byLight[byLight.length - 1], '#fffaf0', 0.55);

  // Each item gets its own color and shape stream, so locking one never disturbs the others
  let count = 0;
  const paintFor = (group: number, fade = 0): Paint => {
    const r = rng(`${seeds.color}:${count}`);
    const g = rng(`${seeds.color}:group:${group}`);
    const lead = Math.floor(g() * palette.inks.length);
    const first = r() < 0.62 ? lead : Math.floor(r() * palette.inks.length);
    const step = 1 + Math.floor(r() * (palette.inks.length - 1));
    const ink = (i: number) => {
      const c = palette.inks[i % palette.inks.length];
      return fade ? mix(c, palette.bg[1], fade) : c;
    };
    return {
      a: ink(first), b: ink(first + step), c: ink(first + step + 1 + (step === palette.inks.length - 1 ? 1 : 0)),
      line: fade ? mix(line, palette.bg[1], fade * 0.8) : line,
      paper: fade ? mix(paper, palette.bg[1], fade * 0.8) : paper,
      gradient,
    };
  };
  const shapeSeed = () => `${seeds.shapes}:${count}`;
  const motifFor = (hero: boolean): Motif => {
    const r = rng(`${seeds.shapes}:pick:${count}`);
    return pick(r, (hero ? heroMotifs : familyMotifs)[pick(r, recipe.families)]);
  };
  const items: Item[] = [];
  const add = (item: Item) => { items.push(item); count++; };
  const make = {
    motif: (x: number, y: number, size: number, rot: number, group: number, o: { fade?: number; hero?: boolean; shadow?: boolean; flip?: boolean } = {}) =>
      add({ kind: 'motif', x, y, size, rot, flip: o.flip ?? false, shadow: o.shadow ?? true, motif: motifFor(o.hero ?? false), paint: paintFor(group, o.fade), seed: shapeSeed() }),
    wash: (x: number, y: number, size: number, strength: number, group: number) =>
      add({ kind: 'wash', x, y, size, strength, paint: paintFor(group), seed: shapeSeed() }),
    disc: (size: number, group: number, fade: number) => add({ kind: 'disc', x: 0, y: 0, size, paint: paintFor(group, fade), seed: shapeSeed() }),
    dot: (x: number, y: number, size: number, group: number) => add({ kind: 'dot', x, y, size, paint: paintFor(group), seed: shapeSeed() }),
    ribbon: (pts: Point[], size: number, stripes: number, group: number) =>
      add({ kind: 'ribbon', x: 0, y: 0, pts, size, stripes, paint: paintFor(group), seed: shapeSeed() }),
    photo: (x: number, y: number, size: number, spot: Point, zoom: number, shape: 'circle' | 'blob', petals: number, group: number) =>
      add({ kind: 'photo', x, y, size, spot, zoom, shape, petals, paint: paintFor(group), seed: shapeSeed() }),
    fill: (size: number, spot: Point, rot: number, strength: number) =>
      add({ kind: 'photo-fill', x: 0, y: 0, size, spot, rot, strength, paint: paintFor(0), seed: shapeSeed() }),
  };

  const r = rng(`${seeds.layout}:${recipe.look}`);
  const scene = {
    w, h, bg: palette.bg, bgAngle: r() * Math.PI * 2, line, paper, texture: recipe.texture, seed: seeds.layout, items,
    symmetry: recipe.look === 'kaleidoscope' ? recipe.symmetry : 0, turn: 0,
  };
  if (recipe.look === 'bursts') bursts(recipe, r, w, h, make);
  else scene.turn = kaleidoscope(recipe, r, w, h, make);
  return scene;
}

type Make = {
  motif: (x: number, y: number, size: number, rot: number, group: number, o?: { fade?: number; hero?: boolean; shadow?: boolean; flip?: boolean }) => void;
  wash: (x: number, y: number, size: number, strength: number, group: number) => void;
  disc: (size: number, group: number, fade: number) => void;
  dot: (x: number, y: number, size: number, group: number) => void;
  ribbon: (pts: Point[], size: number, stripes: number, group: number) => void;
  photo: (x: number, y: number, size: number, spot: Point, zoom: number, shape: 'circle' | 'blob', petals: number, group: number) => void;
  fill: (size: number, spot: Point, rot: number, strength: number) => void;
};

function curve(r: Rng, x: number, y: number, angle: number, length: number, curl: number, wander: number): Point[] {
  const steps = 26, pts: Point[] = [[x, y]];
  const phase = r() * 6, freq = range(r, 1.5, 3.5);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    angle += (curl + Math.sin(phase + t * freq * Math.PI) * wander) / steps;
    x += (Math.cos(angle) * length) / steps;
    y += (Math.sin(angle) * length) / steps;
    pts.push([x, y]);
  }
  return pts;
}

/** Joshua Davis-style: focal points that throw out ribbons, with shapes riding along and piling up in the middle. */
function bursts(recipe: Recipe, r: Rng, w: number, h: number, make: Make) {
  const { density, chaos } = recipe;
  const scale = lerp(0.6, 1.5, recipe.scale);
  const spots = recipe.photo?.spots.length ? recipe.photo.spots : null;
  const photoAmount = spots ? recipe.photoAmount : 0;
  const spot = (): Point => (spots ? pick(r, spots) : [0.5, 0.5]);

  const foci: Point[] = [[w * pick(r, [0.38, 0.5, 0.62]), h * pick(r, [0.38, 0.5, 0.6])]];
  if (r() < 0.45) foci.push([w - foci[0][0] + range(r, -0.12, 0.12) * w, r() < 0.5 ? h * range(r, 0.12, 0.28) : h * range(r, 0.72, 0.88)]);

  for (let i = 0, n = int(r, 5, 9); i < n; i++) make.wash(r() * w, r() * h, range(r, 280, 720), range(r, 0.35, 0.8), i % 3);
  if (photoAmount) make.fill(Math.hypot(w, h) / 2, spot(), 0, photoAmount * 0.5);
  for (let i = 0, n = int(r, 4, 7); i < n; i++) {
    const [fx, fy] = pick(r, foci), a = r() * Math.PI * 2, d = range(r, 160, 520);
    make.motif(fx + Math.cos(a) * d, fy + Math.sin(a) * d, range(r, 170, 380) * scale, r() * 6.28, i % 3, { fade: range(r, 0.45, 0.72), shadow: false });
  }

  interface Placed { x: number; y: number; size: number; rot: number; group: number; far: number }
  const placed: Placed[] = [];
  foci.forEach(([fx, fy], f) => {
    const weight = f ? 0.55 : 1;
    const arms = Math.round(lerp(6, 20, density) * weight);
    const turn = r() * Math.PI * 2, curl = range(r, 0.6, 2.6) * (r() < 0.5 ? -1 : 1);
    for (let i = 0; i < arms; i++) {
      const angle = turn + (i / arms) * Math.PI * 2 + (r() - 0.5) * chaos * 1.4;
      const length = range(r, 420, 980) * lerp(1, range(r, 0.6, 1.4), chaos) * (0.6 + 0.4 * weight);
      const pts = curve(r, fx, fy, angle, length, curl * range(r, 0.6, 1.3), chaos * 5);
      const width = range(r, 10, 44) * lerp(0.8, 1.25, recipe.scale), group = i % 4;
      make.ribbon(pts, width, int(r, 2, 5), group);
      const riders = Math.round(lerp(2, 7, density));
      for (let j = 0; j < riders; j++) {
        const t = clamp((j + 0.8 + (r() - 0.5) * chaos) / riders, 0.15, 1);
        const k = Math.min(pts.length - 1, Math.round(t * (pts.length - 1)));
        const [x, y] = pts[k], [px, py] = pts[k - 1];
        const size = lerp(82, 20, t) * range(r, 0.55, 1.35) * scale * weight;
        placed.push({ x, y, size, rot: Math.atan2(y - py, x - px) + Math.PI / 2 + (r() - 0.5) * chaos * 2, group, far: t * length });
      }
    }
    const pile = Math.round(lerp(14, 62, density) * weight);
    for (let i = 0; i < pile; i++) {
      const a = i * 2.39996 + r() * chaos, d = 330 * weight * Math.sqrt((i + 1) / pile) * range(r, 0.75, 1.3);
      placed.push({
        x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, group: i % 4, far: d,
        size: lerp(105, 34, d / 430) * range(r, 0.6, 1.3) * scale * weight, rot: a + Math.PI / 2 + (r() - 0.5) * chaos * 3,
      });
    }
  });
  // Nearest to a focal point goes on top
  placed.sort((a, b) => b.far - a.far);
  const windows = Math.round(photoAmount * 9);
  const every = windows ? Math.max(1, Math.floor(placed.length / windows)) : Infinity;
  placed.forEach((p, i) => {
    if (i % every === every - 1) make.photo(p.x, p.y, clamp(p.size * 1.5, 60, 190), spot(), range(r, 0.18, 0.45), r() < 0.6 ? 'circle' : 'blob', 0, p.group);
    else make.motif(p.x, p.y, p.size, p.rot, p.group);
  });

  for (let i = 0, n = Math.round(lerp(40, 230, density)); i < n; i++) {
    const [fx, fy] = pick(r, foci), a = r() * Math.PI * 2, d = 120 + 760 * r() ** 0.8;
    make.dot(fx + Math.cos(a) * d, fy + Math.sin(a) * d, range(r, 2, 10) * lerp(0.8, 1.2, recipe.scale), i % 4);
  }
  foci.forEach(([x, y], f) => {
    const size = range(r, 135, 215) * lerp(0.8, 1.3, recipe.scale) * (f ? 0.6 : 1);
    if (photoAmount > 0.15 && !f) make.photo(x, y, size, spots![0], 0.62, 'circle', int(r, 9, 18), f);
    else make.motif(x, y, size, (r() - 0.5) * chaos, f, { hero: true });
  });
}

/** One wedge of rings, ribbons and shapes; the renderer mirrors it around the center. Returns the overall turn. */
function kaleidoscope(recipe: Recipe, r: Rng, w: number, h: number, make: Make): number {
  const { density, chaos, symmetry } = recipe;
  const scale = lerp(0.7, 1.45, recipe.scale);
  const wedge = Math.PI / symmetry, reach = Math.hypot(w, h) / 2;
  const at = (radius: number, t: number): Point => [Math.cos(t * wedge) * radius, Math.sin(t * wedge) * radius];
  const spots = recipe.photo?.spots.length ? recipe.photo.spots : null;

  const bands = int(r, 4, 7);
  for (let i = 0; i < bands; i++) make.disc(reach * (1 - i / bands) * range(r, 0.92, 1.04), i, lerp(0.6, 0.15, i / bands));
  if (spots && recipe.photoAmount) make.fill(reach, pick(r, spots), r() * 6.28, lerp(0.25, 1, recipe.photoAmount));

  const step = lerp(150, 84, density);
  const ringCount = Math.ceil(reach / step);
  // Outer rings first, so the pattern closes in toward the center
  for (let i = ringCount; i >= 1; i--) {
    const radius = i * step + (r() - 0.5) * chaos * step * 0.7;
    const arc = radius * wedge;
    const base = clamp(Math.min(step * 0.95, arc * 1.1 + 14), 16, 150) * scale;
    const slots = clamp(Math.round(arc / (step * 0.8)), 1, 4);
    if (r() < 0.55) {
      const end = at(radius + step * range(r, 0.6, 2.2), r());
      const [sx, sy] = at(radius * 0.7, r());
      make.ribbon(curve(r, sx, sy, Math.atan2(end[1] - sy, end[0] - sx), step * range(r, 1.8, 3.4), range(r, -2.4, 2.4), chaos * 4), range(r, 8, 24) * scale, int(r, 2, 4), i % 3);
    }
    for (let s = 0; s <= slots; s++) {
      // Slots on the seams (t = 0 or 1) become whole, symmetrical shapes once mirrored
      const seam = s === 0 || s === slots;
      const t = seam ? s / slots : (s + (r() - 0.5) * chaos) / slots;
      const [x, y] = at(radius, t);
      const tilt = seam ? 0 : (r() - 0.5) * chaos * 2.5;
      const size = base * range(r, 0.6, seam ? 1.15 : 0.95);
      if (spots && r() < recipe.photoAmount * 0.22) make.photo(x, y, size * 0.95, pick(r, spots), range(r, 0.2, 0.45), 'circle', 0, i % 4);
      else make.motif(x, y, size, t * wedge + Math.PI / 2 + tilt, (i + s) % 4);
    }
    const dots = Math.max(1, Math.round((arc / lerp(34, 18, density)) * 0.9));
    const dotSize = range(r, 2.5, 7) * lerp(0.8, 1.3, recipe.scale), dotRing = radius + step * 0.5;
    for (let d = 0; d < dots; d++) make.dot(...at(dotRing, (d + 0.5) / dots), dotSize, i % 4);
  }
  const core = range(r, 95, 165) * lerp(0.85, 1.25, recipe.scale);
  make.motif(0, 0, core * 1.35, 0, 1, { hero: true });
  if (spots && recipe.photoAmount > 0.15) make.photo(0, 0, core * 0.72, spots[0], 0.34, 'circle', 0, 0);
  else make.motif(0, 0, core * 0.72, 0, 0, { hero: true });
  return pick(r, [0, wedge, -Math.PI / 2]);
}

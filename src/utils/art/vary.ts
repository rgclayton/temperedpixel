import { moodIds, moods } from './moods';
import { patternIds, patterns } from './patterns';
import type { PhotoTraits } from './photo';
import { middleOf, plan, smallShapes, toPieces } from './plan';
import { backdrops, keepGround, layouts, looks, paletteFor, seed, slanted, usualBackdrops, type Locks, type Look, type Recipe, type Wishes } from './recipe';
import { clamp, shuffle, type Rng } from './rng';
import { shapeIds, silhouettes, type ShapeId } from './silhouettes';

export interface Variation { recipe: Recipe; /** What's different, in a few words */ changes: string[] }
type Move = 'color' | 'ground' | 'patterns' | 'detail' | 'look' | 'layout';

const small: Move[][] = [['color'], ['ground'], ['patterns'], ['detail'], ['color', 'ground'], ['patterns', 'color'], ['ground', 'detail'], ['color', 'detail'], ['ground', 'patterns']];
const big: Move[][] = [
  ['color', 'look'], ['color', 'layout'], ['color', 'ground', 'patterns'], ['look', 'layout', 'color'], ['color', 'patterns', 'detail'],
  ['ground', 'look', 'color'], ['layout', 'ground', 'color'], ['look', 'patterns', 'color'], ['layout', 'patterns', 'color'],
];
const needs: Record<Move, keyof Locks> = { color: 'color', ground: 'ground', patterns: 'shapes', detail: 'layout', look: 'layout', layout: 'layout' };

/** Deal without repeats until the options run out, skipping `now` when there's a choice. */
function deck<T>(r: Rng, options: readonly T[]) {
  let left: T[] = [];
  return (now?: T, ok: (v: T) => boolean = () => true): T | undefined => {
    const fits = (v: T) => v !== now && ok(v);
    if (!left.some(fits)) left = shuffle(r, options);
    const i = left.findIndex(fits);
    return i < 0 ? undefined : left.splice(i, 1)[0];
  };
}

/** Nine relatives of a piece. They keep its shapes, size, photos and finish, plus anything locked. */
export function variations(now: Recipe, locks: Locks, wishes: Wishes, photo: PhotoTraits | null, bold: boolean, r: Rng = Math.random): Variation[] {
  const shown = now.layers.some((l, i) => l.use !== 'guide' && (i ? now.photo2 : now.photo)), inside = now.layers.some((l) => l.use === 'shape');
  const free = (m: Move) => !locks[needs[m]]
    && !(m === 'look' && wishes.look !== 'any')
    // Rearranging would throw away shapes placed by hand
    && !(m === 'layout' && now.pieces);
  const spare = ([...(bold ? ['color', 'look', 'layout'] : ['color']), 'ground', 'patterns', 'detail'] as Move[]).filter(free);
  if (!spare.length) return [];

  const mood = deck(r, wishes.mood === 'any' || wishes.mood === 'photo' ? moodIds : [wishes.mood]);
  const backdrop = deck(r, [...new Set(Object.values(usualBackdrops).flat())]);
  const pattern = deck(r, wishes.patterns?.length ? wishes.patterns : [...patternIds, 'tiny' as const]);
  const tiny = deck(r, now.shapes.length > 1 ? now.shapes : smallShapes);
  const look = deck(r, (Object.keys(looks) as Look[]).filter((l) => l !== 'beads' || !inside));
  const layout = deck(r, wishes.layout === 'any' ? (Object.keys(layouts) as Recipe['layout'][]) : [wishes.layout]);
  const lead = plan(now).art.groups[0];

  const make = (moves: Move[]): Variation => {
    const next: Recipe = structuredClone({ ...now, stop: 1 }), changes: string[] = [];
    if (moves.includes('look')) {
      next.look = look(now.look) ?? now.look;
      changes.push(looks[next.look]);
    }
    if (moves.includes('layout')) {
      next.seeds.layout = seed(r);
      next.layout = layout() ?? now.layout;
      next.anchor = [0.5, 0.5];
      next.strokes = next.strokes.filter((s) => s.on !== 'lines');
      next.warps = [];
      if (next.layout === 'kaleidoscope') next.symmetry = 5 + Math.floor(r() * 8);
      changes.push(next.layout === now.layout ? 'New arrangement' : layouts[next.layout]);
    }
    if (moves.includes('ground')) {
      next.backdrop = backdrop(now.backdrop, (b) => usualBackdrops[next.look].includes(b) && (next.layout !== 'kaleidoscope' || !slanted.includes(b))) ?? now.backdrop;
      if (!shown) next.backdropStrength = Math.round((0.35 + r() * 0.35) * 100) / 100;
      changes.push(next.backdrop === 'none' ? 'Plain background' : `${backdrops[next.backdrop]} background`);
    }
    if (moves.includes('detail')) {
      const nudge = (v: number) => {
        const by = 0.25 + r() * 0.3, up = v < 0.35 || (v < 0.65 && r() < 0.5);
        return Math.round(clamp(v + (up ? by : -by), 0, 1) * 100) / 100;
      };
      next.density = nudge(now.density);
      next.chaos = nudge(now.chaos);
      changes.push(`${next.density > now.density ? 'Finer' : 'Bolder'}, ${next.chaos > now.chaos ? 'wilder' : 'calmer'}`);
    }
    if (moves.includes('patterns')) {
      // Beads cover every other pattern
      const kind = pattern(lead.pattern === 'tiny' ? undefined : lead.pattern, (p) => next.look === 'cut' || (next.look === 'lines' ? p !== 'beads' : p === 'tiny')) ?? 'tiny';
      next.patterns = [kind];
      const of = kind === 'tiny' ? tiny(lead.options.tiny?.[0], (id) => id !== lead.shape) ?? 'mix' : undefined;
      if (of || next.pieces) next.pieces = toPieces(next).map(({ pattern: _, tiny: was, ...p }) => ({ ...p, ...(of ? { pattern: kind, tiny: of } : was ? { tiny: was } : {}) }));
      changes.push(of ? `Made of tiny ${of === 'mix' ? 'shapes' : names(of)}` : `${patterns[kind].label} inside`);
    }
    if (moves.includes('color')) {
      next.seeds.color = seed(r);
      if (bold) next.mood = mood(now.mood) ?? now.mood;
      const palette = paletteFor(next.mood, next.source, photo, next.seeds.color);
      if (locks.ground) Object.assign(next, keepGround(now, palette));
      else Object.assign(next, { palette, ownBackground: false, ground: { kind: now.ground.kind, angle: now.ground.angle } });
      changes.push(next.mood === now.mood ? 'New colors' : `${moods[next.mood].label} colors`);
    } else if (locks.ground) Object.assign(next, keepGround(now, next.palette));
    // Follow the lead shape to its new place
    if (moves.includes('layout') || moves.includes('look')) next.focus.at = middleOf(next);
    return { recipe: next, changes };
  };
  return (bold ? big : small).map((moves, i) => {
    const allowed = [...new Set(moves.map((m) => (m === 'layout' && !free(m) ? 'detail' : m)))].filter(free);
    return make(allowed.length ? allowed : [spare[i % spare.length]]);
  });
}

const names = (id: ShapeId) => (shapeIds.includes(id) ? id === 'bolt' ? 'lightning bolts' : `${silhouettes[id].label.toLowerCase()}s` : 'copies of your shape');

import { describe, expect, it } from 'vitest';
import { backgroundStyles, type BackgroundId } from './backdrops';
import { fieldFrom } from './field';
import { handOf, ink } from './ink';
import { moodForPhoto } from './moods';
import { addPiece, changePiece, movePiece, stackPiece } from './edit';
import { backingOf, maskOf, trace } from './own';
import { patternIds, patterns, tinyFrom } from './patterns';
import { readPhoto } from './photo';
import { middleOf, plan, toPieces } from './plan';
import { withDpi } from './png';
import { anything, firstRecipe, fitSize, layouts, paletteFor, parseRecipe, recipeText, reroll, type Layout, type Locks } from './recipe';
import { rng } from './rng';
import { addOwn, shapeIds } from './silhouettes';
import { variations } from './vary';
import { MAX_WORK, workOf, type Stroke, type Warp } from './layers';
import { bender, landing, sourceOf } from './warp';

const open = { layout: false, color: false, shapes: false, ground: false };
const make = (layout: Layout) => {
  const r = rng('test');
  return reroll(firstRecipe(r), open, { ...anything, look: 'lines', layout }, null, r);
};

describe.each(Object.keys(layouts) as Layout[])('%s', (layout) => {
  const recipe = make(layout), before = plan(recipe);
  const again = (locks: Partial<Locks>) => plan(reroll(recipe, { ...open, ...locks }, anything, null, rng('again')));
  const places = ({ art }: typeof before) => art.groups.map(({ size, spots }) => ({ size, spots }));
  const drawings = ({ art }: typeof before) => art.groups.map(({ shape, pattern, options }) => [shape, pattern, options.seed]);

  it('redraws the same piece from a saved recipe', () => {
    expect(plan(parseRecipe(JSON.stringify(recipe))!)).toEqual(before);
  });

  it('changes only what is unlocked', () => {
    const recolored = again({ layout: true, shapes: true });
    expect(recolored.art).toEqual(before.art);
    expect(recolored.colors).not.toEqual(before.colors);

    const reshaped = again({ layout: true, color: true, ground: true });
    expect(places(reshaped)).toEqual(places(before));
    expect(reshaped.colors.inks).toEqual(before.colors.inks);
    expect(reshaped.colors.bg).toEqual(before.colors.bg);
    expect(drawings(reshaped)).not.toEqual(drawings(before));

    const moved = again({ color: true, shapes: true });
    expect(moved.colors.inks).toEqual(before.colors.inks);
    expect(places(moved)).not.toEqual(places(before));
    expect(moved.art.groups[0].shape).toBe(before.art.groups[0].shape);
  });
});

it('uses only the picked shapes and patterns', () => {
  const { art } = plan({ ...make('group'), shapes: ['skull', 'switchblade'], patterns: ['weave', 'beads'] });
  expect(new Set(art.groups.map((g) => g.shape))).toEqual(new Set(['skull', 'switchblade']));
  expect(new Set(art.groups.map((g) => g.pattern))).toEqual(new Set(['weave']));
});

it.each(patternIds)('%s fills a ring without spilling out of it', (id) => {
  const size = 200, opacity = new Uint8Array(size * size);
  for (let i = 0; i < opacity.length; i++) {
    const d = Math.hypot((i % size) - 100, Math.floor(i / size) - 100);
    opacity[i] = d < 90 && d > 40 ? 255 : 0;
  }
  const disc = Uint8Array.from({ length: 96 * 96 }, (_, i) => (Math.hypot((i % 96) - 48, Math.floor(i / 96) - 48) < 40 ? 255 : 0));
  const marks = patterns[id].draw(fieldFrom(opacity, size, size), { seed: 'ring', gap: 5, chaos: 0.5 }, [tinyFrom('circle', fieldFrom(disc, 96, 96))]);
  const points = marks.flatMap((m) => (m.kind === 'line' ? m.pts : [[m.x, m.y]]));
  expect(points.length).toBeGreaterThan(id === 'tiny' ? 50 : 100);
  const outside = points.filter(([x, y]) => { const d = Math.hypot(x - 100, y - 100); return d > 93 || d < 37; });
  // Beads scatter a few strays on purpose
  expect(outside.length / points.length).toBeLessThan(id === 'beads' ? 0.05 : 0.001);
});

it.each(Object.keys(backgroundStyles) as BackgroundId[])('%s fills the page around a shape, not over it', (id) => {
  const w = 300, h = 360, opacity = Uint8Array.from({ length: w * h }, (_, i) => (Math.hypot((i % w) - 150, Math.floor(i / w) - 180) < 80 ? 255 : 0));
  const marks = backgroundStyles[id].draw(fieldFrom(opacity, w, h), { seed: 'page', gap: 5, chaos: 0.5 }, [{ x: 150, y: 180, size: 80 }]);
  const points = marks.flatMap((m) => (m.kind === 'line' ? m.pts : m.kind === 'area' ? m.loops.flat() : [[m.x, m.y]]));
  expect(points.filter(([x, y]) => Math.hypot(x - 150, y - 180) < 81)).toEqual([]);
  for (const right of [false, true]) for (const low of [false, true]) {
    expect(points.filter(([x, y]) => x > 150 === right && y > 180 === low).length).toBeGreaterThan(20);
  }
});

describe('parseRecipe', () => {
  it('survives shapes with no copies and values that are not text', () => {
    const raw = { ...make('hero'), depth: 0.8, pieces: [{ id: 0, at: [0.5, 0.5], size: 0.3, spots: [] }] };
    expect(parseRecipe(JSON.stringify(raw))!.pieces![0].spots).toEqual([[0, 0, 0]]);
    expect(parseRecipe(JSON.stringify({ ...raw, look: { toString: 1 } }))).toBeNull();
    expect(parseRecipe(JSON.stringify({ ...raw, photo: { name: { toString: 1 } } }))).toBeNull();
  });

  it('limits how many copies a file can ask for', () => {
    const piece = { id: 0, at: [0.5, 0.5], size: 0.3, spots: Array(200).fill([0, 0, 0]) };
    const { pieces } = parseRecipe(JSON.stringify({ ...make('hero'), pieces: Array(40).fill(piece) }))!;
    expect(pieces).toHaveLength(40);
    expect(pieces!.reduce((n, p) => n + p.spots.length, 0)).toBeLessThan(1300);
  });

  it('rejects files that are not recipes', () => {
    const good = make('hero');
    for (const bad of ['nope', 'null', '{}', JSON.stringify({ ...good, look: 'toString' }), JSON.stringify({ ...good, palette: { bg: ['red', 'blue'], inks: [] } })]) {
      expect(parseRecipe(bad)).toBeNull();
    }
  });

  it('pulls out-of-range settings back inside the limits', () => {
    const fixed = parseRecipe(JSON.stringify({ ...make('hero'), width: 900, height: 900, density: 50, symmetry: -2 }))!;
    expect(fixed.width * fixed.height).toBeLessThanOrEqual(24 * 36 + 1);
    expect(fixed.density).toBe(1);
    expect(fixed.symmetry).toBe(3);
  });
});

it('fitSize keeps the shape when a print is too big', () => {
  const { width, height } = fitSize(36, 30);
  expect(width / height).toBeCloseTo(1.2, 2);
});

describe('recipes made to freeze the page', () => {
  const zigzag = Array.from({ length: 600 }, (_, i) => (i % 4 < 2 ? -5 : 5));
  const open = (extra: object) => parseRecipe(JSON.stringify({ ...make('hero'), ...extra }))!;

  it('cuts off brushing and warping that would take too long', () => {
    for (const size of [0.001, 0.03, 0.5, 3]) {
      const { strokes, warps } = open({ strokes: Array(200).fill({ on: 'lines', size, pts: zigzag }), warps: Array(60).fill({ kind: 'push', size, pts: zigzag }) });
      expect(workOf(strokes)).toBeLessThanOrEqual(MAX_WORK);
      expect(workOf(warps)).toBeLessThanOrEqual(MAX_WORK);
    }
  });

  it('keeps a lot of brushing and warping done by hand', () => {
    const pts = Array.from({ length: 200 }, (_, i) => 0.5 + 0.3 * Math.sin((i >> 1) * 0.15 + (i % 2) * 1.57));
    const strokes: Stroke[] = Array(40).fill({ on: 'lines', back: false, size: 0.2, pts }), warps: Warp[] = Array(20).fill({ kind: 'push', size: 0.35, pts });
    expect(open({ strokes, warps })).toMatchObject({ strokes, warps });
  });

  it('limits big melting copies, but keeps every shape and a full kaleidoscope', () => {
    const ring = (n: number, size: number) => ({ id: 0, at: [0.5, 0.5], size, spots: Array(n).fill([0, 0, 0]) });
    const count = (pieces: object[]) => open({ melt: 1, pieces }).pieces!.map((p) => p.spots.length);
    const huge = count(Array(6).fill(ring(200, 2)));
    expect(huge).toHaveLength(6);
    expect(huge.reduce((a, b) => a + b)).toBeLessThan(40);
    expect(count([...Array(4).fill(ring(12, 1.4)), ring(1, 1.4)])).toEqual([12, 12, 12, 12, 1]);
  });

  it('keeps anything but letters and numbers out of seeds', () => {
    expect(open({ seeds: { layout: '../"<a1B2', color: 'x', shapes: 'y' } }).seeds.layout).toBe('a1B2');
  });
});

describe('photo mood', () => {
  const photo = (color: (x: number, y: number) => number[]) => {
    const size = 48, data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < size * size; i++) data.set([...color(i % size, Math.floor(i / size)), 255], i * 4);
    return readPhoto(data, size, size);
  };

  it('lets a vivid strip of sunset outweigh a grey-blue sky', () => {
    const traits = photo((_, y) => (y > 34 ? [250, 110, 20] : y > 30 ? [15, 12, 12] : [105, 115, 128]));
    expect(['molten', 'euphoric']).toContain(moodForPhoto(traits));
  });

  it('takes colors from the photo, the mood, or both', () => {
    const red = photo((x) => (x > 24 ? [220, 30, 30] : [120, 10, 20]));
    const [mood, own, both] = (['palette', 'photo', 'both'] as const).map((s) => paletteFor('lush', s, red, 'seed').inks.join());
    expect(new Set([mood, own, both]).size).toBe(3);
    expect(paletteFor('lush', 'photo', null, 'seed').inks.join()).toBe(mood);
  });

  it('looks for detail outside near-black areas', () => {
    const traits = photo((x, y) => (y >= 24 ? [((x + y) % 2) * 26, 0, 0] : Array(3).fill(150 + ((x + y) % 2) * 30)));
    expect(traits.spots[0][1]).toBeLessThan(0.5);
  });
});

it('withDpi writes one print-size chunk and keeps the rest', async () => {
  const chunk = (type: string, body: number[]) => [0, 0, 0, body.length, ...Buffer.from(type), ...body, 0, 0, 0, 0];
  const source = [137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', Array(13).fill(1)), ...chunk('pHYs', Array(9).fill(7)), ...chunk('IDAT', [1, 2, 3]), ...chunk('IEND', [])];
  const out = Buffer.from(await (await withDpi(new Blob([new Uint8Array(source)]), 300)).arrayBuffer());
  const at = out.indexOf('pHYs');
  expect(out.indexOf('pHYs', at + 1)).toBe(-1);
  expect(at).toBeLessThan(out.indexOf('IDAT'));
  expect(out.readUInt32BE(at + 4)).toBe(11811);
  expect(out.length).toBe(source.length);
});

describe('arranging by hand', () => {
  const recipe = make('kaleidoscope'), { art } = plan(recipe);

  it('picking shapes up leaves the picture where it was', () => {
    const held = plan({ ...recipe, pieces: toPieces(recipe) }).art;
    held.groups.forEach((g, i) => {
      expect(g.size).toBeCloseTo(art.groups[i].size, 6);
      g.spots.forEach((s, k) => expect(Math.hypot(s.x - art.groups[i].spots[k].x, s.y - art.groups[i].spots[k].y)).toBeLessThan(1e-6));
    });
  });

  it('changes one shape and leaves the rest alone', () => {
    const next = plan(changePiece(movePiece(recipe, 1, { dx: 0.1, scale: 1.2 }), 1, { shape: 'eye', color: '#ff0000' }));
    expect(next.art.groups[1]).toMatchObject({ shape: 'eye', size: expect.closeTo(art.groups[1].size * 1.2, 4) });
    expect(next.art.groups[1].spots[0].x).not.toBeCloseTo(art.groups[1].spots[0].x, 0);
    expect(next.art.groups[0].spots[0].x).toBeCloseTo(art.groups[0].spots[0].x, 6);
    expect(next.colors.own.filter(Boolean)).toEqual(['#ff0000']);
  });

  it('adds a shape without touching the others', () => {
    const next = plan(addPiece(recipe, 'moth')).art.groups;
    expect(next.at(-1)).toMatchObject({ shape: 'moth', spots: [expect.anything()] });
    expect(next.slice(0, -1).map((g) => [g.shape, g.pattern, g.options.seed])).toEqual(art.groups.map((g) => [g.shape, g.pattern, g.options.seed]));
  });

  it('restacking keeps each shape and pattern', () => {
    const pieces = toPieces(recipe), kinds = (r: typeof recipe) => plan(r).art.groups.map((g) => [g.shape, g.pattern, g.options.seed]);
    expect(kinds({ ...recipe, pieces: [...pieces].reverse() })).toEqual(kinds(recipe).reverse());
  });
});

it('opens older recipes with plain collage settings, and repairs broken ones', () => {
  const { layers, lines, strokes, finish, pieces, anchor, photo2, backdropStrength, ground, ...old } = make('hero');
  const opened = parseRecipe(JSON.stringify(old))!;
  expect(opened).toMatchObject({ layers, lines, strokes: [], finish, pieces: null, anchor: [0.5, 0.5], photo2: null, backdropStrength: 0.5, ground: { kind: 'mood', angle: 90 } });
  const bad = parseRecipe(JSON.stringify({ ...old, layers: [{ zoom: 1e9, blend: 'constructor' }], strokes: [{ on: 'nope', pts: [1, 2] }, { on: 'lines', pts: [0.5, 0.5, 9] }], pieces: [] }))!;
  expect(bad.layers[0]).toMatchObject({ zoom: 5, blend: 'normal' });
  expect(bad.strokes).toEqual([{ on: 'lines', back: false, size: 0.1, pts: [0.5, 0.5] }]);
  expect(bad.pieces).toBeNull();
});

it('takes on new favorites only when shapes are not kept', () => {
  const now = make('group'), wishes = { ...anything, shapes: ['moth' as const] };
  expect(reroll(now, open, wishes, null).shapes).toEqual(['moth']);
  expect(plan(reroll(now, { layout: true, color: true, shapes: true, ground: true }, wishes, null)).art).toEqual(plan(now).art);
});

it('keeps the whole background while everything else changes', () => {
  const r = rng('background');
  for (const kind of ['mood', 'solid', 'linear'] as const) for (const look of ['beads', 'lines', 'cut'] as const) {
    const now = { ...make('hero'), look, ground: { kind, angle: 45 }, backdrop: 'waves' as const, backdropStrength: 0.8 };
    const next = reroll(now, { ...open, ground: true }, anything, null, r), later = parseRecipe(JSON.stringify(reroll(next, { ...open, ground: true }, anything, null, r)))!;
    for (const piece of [next, later]) {
      const [was, is] = [plan(now), plan(piece)];
      expect([is.colors.bg, is.colors.ground, is.art.backdrop.kind, is.backdropStrength]).toEqual([was.colors.bg, was.colors.ground, 'waves', 0.8]);
      expect(is.colors.inks).not.toEqual(was.colors.inks);
    }
  }
});

it('changes only the background when everything else is kept', () => {
  const now = make('group'), next = reroll(now, { layout: true, color: true, shapes: true, ground: false }, anything, null, rng('only'));
  const [was, is] = [plan(now), plan(next)];
  expect(is.art.groups).toEqual(was.art.groups);
  expect(is.colors.inks).toEqual(was.colors.inks);
  expect(next.backdrop).not.toBe(now.backdrop);
});

describe('hand-drawn lines', () => {
  const hand = handOf(1, 'x'), row = Array.from({ length: 80 }, (_, k): [number, number] => [k * 3, 50]);

  it('thins loose ends but keeps closed rings even', () => {
    const { widths } = ink(hand, row, 0), ring = Array.from({ length: 61 }, (_, k): [number, number] => [50 + Math.cos((k / 60) * Math.PI * 2) * 40, 50 + Math.sin((k / 60) * Math.PI * 2) * 40]);
    expect(Math.max(widths[0], widths.at(-1)!)).toBeLessThan(Math.max(...widths) * 0.3);
    const closed = ink(hand, ring, 0);
    expect(closed.widths[0]).toBeCloseTo(closed.widths[60]);
    expect(closed.pts[0][0]).toBeCloseTo(closed.pts[60][0]);
  });

  it('keeps runs of one background line meeting', () => {
    const a = ink(hand, row.slice(0, 41), 0, false), b = ink(hand, row.slice(40), 0, false);
    expect([a.pts[40], a.widths[40]]).toEqual([b.pts[0], b.widths[0]]);
  });

  it('is off in older recipes and survives saving', () => {
    const recipe = make('hero'), { feel: _, ...old } = recipe;
    expect(parseRecipe(JSON.stringify(old))!.feel).toEqual({ hand: 0, misprint: 0, angle: 35 });
    expect(parseRecipe(recipeText({ ...recipe, feel: { hand: 1.6, misprint: 7, angle: 200 } }))!.feel).toEqual({ hand: 1.6, misprint: 1, angle: 200 });
  });
});

describe('focal point', () => {
  it('is off in older recipes and survives saving', () => {
    const recipe = make('hero'), { focus: _, ...old } = recipe;
    expect(parseRecipe(JSON.stringify(old))!.focus.amount).toBe(0);
    expect(parseRecipe(recipeText({ ...recipe, focus: { at: [0.2, 9], amount: 0.5, size: 0.3 } }))!.focus).toEqual({ at: [0.2, 1], amount: 0.5, size: 0.3 });
  });

  it('moves to the lead shape when a variation rearranges the piece', () => {
    const now = { ...make('hero'), focus: { at: [0.1, 0.1] as [number, number], amount: 0.5, size: 0.3 } };
    for (const { recipe } of variations(now, open, anything, null, true, rng('v'))) {
      const moved = recipe.seeds.layout !== now.seeds.layout || recipe.look !== now.look;
      expect(recipe.focus.at).toEqual(moved ? middleOf(recipe) : now.focus.at);
    }
  });
});

it('leaves the art running past the border in older recipes', () => {
  const now = make('hero'), { outside, ...older } = now.finish;
  expect(parseRecipe(JSON.stringify({ ...now, finish: older }))!.finish.outside).toBe('art');
  expect(parseRecipe(JSON.stringify({ ...now, finish: { ...older, outside: 'white' } }))!.finish.outside).toBe('white');
});

describe('depth', () => {
  const deep = { ...make('group'), depth: 1 }, sizes = (r: typeof deep) => plan(r).art.groups.map((g) => g.size);

  it('keeps every shape the same size and distance once one is moved', () => {
    const moved = movePiece(deep, 1, { dx: 0.05 });
    sizes(moved).forEach((size, i) => expect(size).toBeCloseTo(sizes(deep)[i]));
    expect(plan(moved).near).toEqual(plan(deep).near);
    expect(sizes({ ...moved, depth: 0 })[2]).toBeCloseTo(sizes({ ...deep, depth: 0 })[2]);
  });

  it('brings a shape close when it goes to the front, and saves that', () => {
    const { recipe, at } = stackPiece(deep, 0, true);
    expect(plan(parseRecipe(recipeText(recipe))!).near![at]).toBe(1);
    expect(plan(stackPiece(recipe, at, false).recipe).near![0]).toBe(0);
  });
});

describe('variations', () => {
  const now = { ...make('group'), photoAmount: 0.4 }, moved = { ...now, pieces: toPieces(now) };
  const nine = (recipe: typeof now, locks: Partial<Locks>, big: boolean, seed = 'vary') => variations(recipe, { ...open, ...locks }, anything, null, big, rng(seed)).map((v) => v.recipe);
  const lead = (r: typeof now) => plan(r).art.groups[0].shape;
  const ground = ({ colors }: ReturnType<typeof plan>) => [colors.bg, colors.ground];

  it.each([false, true])('gives nine different pieces with the same main shape and finish (big: %s)', (big) => {
    for (const from of [now, moved]) {
      const all = nine(from, {}, big);
      expect(new Set([from, ...all].map((r) => JSON.stringify(plan(r)))).size).toBe(10);
      for (const r of all) {
        expect(lead(r)).toBe(lead(now));
        expect(r.finish).toEqual(now.finish);
        expect(parseRecipe(JSON.stringify(r))).toEqual(r);
      }
    }
  });

  it.each([false, true])('respects Keep (big: %s)', (big) => {
    const before = plan(moved), spots = (p: typeof before) => p.art.groups.map((g) => g.spots);
    for (const r of nine(moved, { color: true }, big)) expect(r.palette).toEqual(moved.palette);
    for (const r of nine(moved, { layout: true }, big)) { expect(spots(plan(r))).toEqual(spots(before)); expect(r.look).toBe(moved.look); }
    for (const r of nine(moved, { shapes: true, layout: true }, big)) expect(plan(r).art.groups).toEqual(before.art.groups);
    for (const r of nine(now, { ground: true, layout: true }, big)) { expect(ground(plan(r))).toEqual(ground(plan(now))); expect(r.backdrop).toBe(now.backdrop); }
    expect(nine(now, { layout: true, color: true, shapes: true, ground: true }, big)).toEqual([]);
  });

  it('never rearranges shapes placed by hand', () => {
    for (const r of nine(moved, {}, true)) expect(r.pieces!.map((p) => p.at)).toEqual(moved.pieces.map((p) => p.at));
  });
});

describe('uploaded shapes', () => {
  const W = 200;
  /** Black ring at 100,100 on white, with a pale shadow and a stray dot */
  const ring = (clear: boolean) => Uint8ClampedArray.from({ length: W * W * 4 }, (_, i) => {
    const x = (i >> 2) % W, y = (i >> 2) / W | 0, d = Math.hypot(x - 100, y - 100), dot = x < 12 && x > 9 && y < 12 && y > 9;
    const ink = (d < 60 && d > 25) || dot, shade = !ink && Math.hypot(x - 110, y - 110) < 60 && d >= 60;
    if (i % 4 === 3) return !clear || ink ? 255 : shade ? 60 : 0;
    return ink ? 0 : clear ? 0 : shade ? 205 : 255;
  });
  const traced = (data: Uint8ClampedArray) => {
    const backing = backingOf(data, W, W);
    return typeof backing === 'string' ? backing : trace(maskOf(data, W, W, backing), W, W);
  };

  it.each([['transparent', true], ['white', false]])('traces a graphic on a %s background, keeping holes and dropping specks and shadows', (_, clear) => {
    const result = traced(ring(clear));
    if (!result || typeof result === 'string') throw new Error('Nothing traced');
    expect(result.path.match(/M/g)).toHaveLength(2);
    [40, 40, 160, 160].forEach((v, i) => expect(Math.abs(result.box[i] - v)).toBeLessThan(2));
  });

  it('says why a file has no usable shape', () => {
    expect(traced(new Uint8ClampedArray(W * W * 4))).toBe('empty');
    expect(traced(new Uint8ClampedArray(W * W * 4).fill(255))).toBe('empty');
    const r = rng('busy');
    expect(traced(Uint8ClampedArray.from({ length: W * W * 4 }, (_, i) => (i % 4 === 3 ? 255 : r() * 255)))).toBe('busy');
  });

  it('travels inside the recipe, and is dropped when damaged', () => {
    const id = addOwn({ label: 'Kite', path: 'M100 0L200 100L100 300L0 100Z' })!;
    const recipe = addPiece({ ...make('group'), shapes: ['skull', id] }, id), file = recipeText(recipe);
    expect(parseRecipe(file)).toEqual(recipe);
    const broken = parseRecipe(file.replace('M100 0L', 'M100 0<script>L'))!;
    expect(broken.shapes).toEqual(['skull']);
    expect(plan(broken).art.groups.every((g) => shapeIds.includes(g.shape))).toBe(true);
  });
});

describe('tiny shapes', () => {
  const tiny = (set: object) => plan({ ...make('hero'), patterns: ['tiny'], ...set }).art.groups[0].options.tiny!;

  it('stays out of older recipes, so their art never changes', () => {
    const { tinyToo, ...older } = make('group');
    const opened = parseRecipe(JSON.stringify(older))!;
    const drawn = Array.from({ length: 30 }, (_, i) => plan({ ...opened, seeds: { ...opened.seeds, shapes: String(i) } }));
    expect(drawn.flatMap((p) => p.art.groups.map((g) => g.pattern))).not.toContain('tiny');
  });

  it('builds a shape from the others that were picked, or itself when alone', () => {
    const { art } = plan({ ...make('hero'), patterns: ['tiny'], shapes: ['skull', 'moth'] });
    expect([art.groups[0].shape, ...art.groups[0].options.tiny!].sort()).toEqual(['moth', 'skull']);
    expect(tiny({ shapes: ['dagger'] })).toEqual(['dagger']);
  });

  it('changes size only when asked, and keeps the size in the recipe file', () => {
    const sized = (tinySize?: number) => changePiece(make('hero'), 0, { pattern: 'tiny', tiny: 'dagger', ...(tinySize === undefined ? {} : { tinySize }) });
    expect(plan(sized()).art.groups[0].options).not.toHaveProperty('tinySize');
    expect(plan(sized(0.5)).art.groups[0].options.tinySize).toBe(1);
    expect(parseRecipe(recipeText(sized(0.9)))!.pieces![0].tinySize).toBe(0.9);
  });

  it('keeps an uploaded tiny shape in the recipe file', () => {
    const id = addOwn({ label: 'Bit', path: 'M0 0L90 0L45 80Z' })!, base = changePiece(make('hero'), 0, { pattern: 'tiny', tiny: id });
    expect(JSON.parse(recipeText(base)).own).toHaveLength(1);
    expect(parseRecipe(recipeText(base))!.pieces![0].tiny).toBe(id);
  });
});

describe('melt and warp', () => {
  const recipe = make('hero'), { art, melt } = plan(recipe);
  const swirl = { kind: 'right' as const, size: 0.5, pts: Array<number>(16).fill(0.5) };

  it('leaves the page alone until used, and changes only what is under the brush', () => {
    const bends = bender(art, melt, [], []), still = bends.melted(art.groups, []);
    expect(still.dx.some(Boolean) || still.dy.some(Boolean)).toBe(false);
    const bent = bends.brushed(still, [swirl]);
    expect(sourceOf(bent, 5, 5)).toEqual([5, 5]);
    expect(sourceOf(bent, art.w / 2 + 40, art.h / 2)[1]).not.toBeCloseTo(art.h / 2, 0);
  });

  it('finds where a bent spot shows, so clicks and handles line up', () => {
    const bends = bender(art, melt, [], []), bent = bends.brushed(bends.melted(art.groups, []), [swirl]);
    const from: [number, number] = [art.w / 2 + 60, art.h / 2 - 30], [x, y] = sourceOf(bent, ...landing(bent, ...from));
    expect(Math.hypot(x - from[0], y - from[1])).toBeLessThan(1);
  });

  it('stays in the recipe file, and drops damaged warps', () => {
    const file = recipeText({ ...recipe, melt: 0.4, warps: [swirl] });
    expect(parseRecipe(file)).toMatchObject({ melt: 0.4, warps: [swirl] });
    expect(parseRecipe(file.replace('"right"', '"nope"'))!.warps).toEqual([]);
  });
});

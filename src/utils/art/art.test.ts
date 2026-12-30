import { describe, expect, it } from 'vitest';
import { moodForPhoto } from './moods';
import { readPhoto } from './photo';
import { withDpi } from './png';
import { firstRecipe, fitSize, looks, parseRecipe, reroll, type Locks, type Look } from './recipe';
import { rng } from './rng';
import { compose, type Item } from './scene';

const open = { layout: false, color: false, shapes: false };
const make = (look: Look, seed = 'test') => {
  const r = rng(seed);
  return reroll(firstRecipe(r), open, { look, mood: 'any' }, null, r);
};
const again = (recipe: ReturnType<typeof make>, locks: Partial<Locks>) =>
  reroll(recipe, { ...open, ...locks }, { look: 'any', mood: 'any' }, null, rng('again'));

const places = (items: Item[]) => items.map(({ kind, x, y, size }) => [kind, x, y, size]);
const drawings = (items: Item[]) => items.map((i) => [i.seed, i.kind === 'motif' ? i.motif : null]);
const paints = (items: Item[]) => items.map((i) => i.paint);

describe.each(Object.keys(looks) as Look[])('%s', (look) => {
  it('redraws the same piece from a saved recipe', () => {
    const recipe = make(look);
    expect(compose(parseRecipe(JSON.stringify(recipe))!)).toEqual(compose(recipe));
  });

  it('changes only what is unlocked', () => {
    const recipe = make(look), before = compose(recipe).items;

    const recolored = compose(again(recipe, { layout: true, shapes: true })).items;
    expect(places(recolored)).toEqual(places(before));
    expect(drawings(recolored)).toEqual(drawings(before));
    expect(paints(recolored)).not.toEqual(paints(before));

    const reshaped = compose(again(recipe, { layout: true, color: true })).items;
    expect(places(reshaped)).toEqual(places(before));
    expect(paints(reshaped)).toEqual(paints(before));
    expect(drawings(reshaped)).not.toEqual(drawings(before));

    const moved = again(recipe, { color: true, shapes: true });
    expect(moved.palette).toEqual(recipe.palette);
    expect(moved.families).toEqual(recipe.families);
    expect(places(compose(moved).items)).not.toEqual(places(before));
  });
});

describe('parseRecipe', () => {
  it('rejects files that are not recipes', () => {
    const good = make('bursts');
    for (const bad of ['nope', 'null', '{}', JSON.stringify({ ...good, look: 'toString' }), JSON.stringify({ ...good, palette: { bg: ['red', 'blue'], inks: [] } })]) {
      expect(parseRecipe(bad)).toBeNull();
    }
  });

  it('pulls out-of-range settings back inside the limits', () => {
    const fixed = parseRecipe(JSON.stringify({ ...make('bursts'), width: 900, height: 900, density: 50, symmetry: -2 }))!;
    expect(fixed.width * fixed.height).toBeLessThanOrEqual(24 * 36 + 1);
    expect(fixed.density).toBe(1);
    expect(fixed.symmetry).toBe(3);
  });
});

it('fitSize keeps the shape when a print is too big', () => {
  const { width, height } = fitSize(36, 30);
  expect(width / height).toBeCloseTo(1.2, 2);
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

import { backgroundStyles, type BackMark } from './backdrops';
import { fieldFrom, type Field } from './field';
import { patterns, TINY, tinyFrom, type Mark, type Tiny } from './patterns';
import type { Art } from './plan';
import { fillSilhouette, halfExtent, type ShapeId } from './silhouettes';

/* Working out the marks is slow, so they're kept until the layout changes */

interface Drawn { field: Field; marks: Mark[] }
export interface Marks { behind: BackMark[]; page: Field | null; groups: Drawn[] }

function maskField(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Field {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w); canvas.height = Math.ceil(h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  draw(ctx);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const opacity = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < opacity.length; i++) opacity[i] = data[i * 4 + 3];
  return fieldFrom(opacity, canvas.width, canvas.height);
}

const PAD = 8;
const shapeField = (shape: ShapeId, size: number) => {
  const [hw, hh] = halfExtent(shape, size);
  return maskField((hw + PAD) * 2, (hh + PAD) * 2, (ctx) => {
    ctx.translate(hw + PAD, hh + PAD);
    fillSilhouette(ctx, shape, size);
  });
};
const small = new Map<ShapeId, Tiny>();
function tinyOf(shape: ShapeId): Tiny {
  let found = small.get(shape);
  if (!found) small.set(shape, (found = tinyFrom(shape, shapeField(shape, TINY))));
  return found;
}

/** Work out every mark. Calls `rest` between shapes so the page can respond; stops if it returns false. */
export async function makeMarks(art: Art, rest: () => Promise<boolean>): Promise<Marks | null> {
  const groups: Drawn[] = [];
  for (const { shape, pattern, size, options } of art.groups) {
    const field = shapeField(shape, size);
    groups.push({ field, marks: patterns[pattern].draw(field, options, (options.tiny ?? []).map(tinyOf)) });
    if (!(await rest())) return null;
  }
  const { kind, options } = art.backdrop;
  if (kind === 'none') return { behind: [], page: null, groups };
  const page = maskField(art.w, art.h, (ctx) => {
    for (const { shape, size, spots, beyond } of art.groups) if (!beyond) for (const { x, y, rot } of spots) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      fillSilhouette(ctx, shape, size);
      ctx.restore();
    }
  });
  // The main shape is the biggest one standing alone
  const from = art.groups.flatMap(({ size, spots }) => spots.map(({ x, y }) => ({ x, y, size, alone: spots.length === 1 })))
    .sort((a, b) => Number(b.alone) - Number(a.alone) || b.size - a.size);
  const behind = backgroundStyles[kind].draw(page, options, from);
  return (await rest()) ? { behind, page, groups } : null;
}

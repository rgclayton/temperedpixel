import { backgroundStyles, type BackMark } from './backdrops';
import { adjust, alpha, chroma, hexToLab, labToHex, mix, rgbToLab } from './color';
import { drawPhotos, finishing, lineMask, photoRect, sheet, type Shown, type Tints } from './compose';
import { fieldFrom, noise, type Field } from './field';
import { again, drawInk, fine, handOf, ink, ringOf, scratches, type Inked } from './ink';
import type { PhotoLook, Stroke, Warp } from './layers';
import { patterns, TINY, tinyFrom, type Bead, type Mark, type Tiny } from './patterns';
import { readable, type Art, type Colors, type Plan } from './plan';
import { clamp, lerp, pick, rng } from './rng';
import { fillSilhouette, halfExtent, stampSilhouette, type ShapeId } from './silhouettes';
import { bender, drawBent, landing, sourceOf, type Bent } from './warp';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export interface Painter {
  total: number;
  /** Draw marks `from` up to (not including) `to` */
  draw: (from: number, to: number) => void;
  /** Show the drawing so far, before it's finished */
  refresh: () => void;
  finish: () => void;
  /** Redraw the photos and fades under the same lines, for dragging and brushing */
  reframe: (shown: Shown[], strokes: Stroke[]) => void;
  /** Bend the finished picture again, for the warp brush */
  rewarp: (warps: Warp[]) => void;
  /** The spot in the drawing that shows at a spot on the page, and the other way round */
  source: (x: number, y: number) => [number, number];
  landing: (x: number, y: number) => [number, number];
  /** Pick up one shape. Call the result to redraw it moved, sized and turned about a point. */
  lift: (group: number) => (move: Move) => void;
  /** Give back the memory of a finished print. Nothing else works afterward. */
  free: () => void;
}
export interface Move { about: [number, number]; dx: number; dy: number; scale: number; turn: number }
export interface Photos { guide: PhotoSource | null; shown: Shown[] }
/** `amount` is how strongly the photo's light and dark show; `tint` is how much of its color comes along (0 to 1). */
export interface PhotoSource { bitmap: ImageBitmap; spot: [number, number]; amount: number; tint: number; /** Set when the photo is on the page, so colors line up with it */ look: PhotoLook | null }

/* ---------- Geometry: slow, so it's kept until the layout changes ---------- */

interface Drawn { field: Field; marks: Mark[] }
export interface Marks { behind: BackMark[]; page: Field | null; groups: Drawn[] }

function maskField(w: number, h: number, draw: (ctx: Ctx) => void): Field {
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

/* ---------- Color ---------- */

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const css = (c: Rgb, k = 1, a = 1) => `rgba(${c.map((v) => Math.max(0, Math.min(255, v * k)) | 0).join(',')},${a.toFixed(3)})`;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Smooth color scale through the inks. A low gradient setting turns it into flat steps. */
function ramp(inks: string[], gradient: number): (t: number) => Rgb {
  const last = inks.length - 1;
  const table = Array.from({ length: 256 }, (_, i) => {
    const t = (i / 255) * last, near = Math.round(t), s = lerp(near, t, gradient), k = Math.min(last - 1, Math.floor(s));
    return toRgb(last ? mix(inks[k], inks[k + 1], s - k) : inks[0]);
  });
  return (t) => table[Math.max(0, Math.min(255, Math.round(t * 255)))];
}

function photoReader({ bitmap, spot, look }: PhotoSource, w: number, h: number): (x: number, y: number) => Rgb {
  // Cover the page with a little room to spare, and aim the busiest part at the middle
  const k = Math.max(w / bitmap.width, h / bitmap.height) * 1.2, small = Math.min(1, 700 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  const cw = (canvas.width = Math.max(2, Math.round(w * small))), ch = (canvas.height = Math.max(2, Math.round(h * small)));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const pw = bitmap.width * k, ph = bitmap.height * k;
  const place = (view: number, full: number, at: number) => Math.max(view - full, Math.min(0, view / 2 - at * full));
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingQuality = 'high';
  const at = look ? photoRect(bitmap, look, w, h) : { x: place(w, pw, spot[0]), y: place(h, ph, spot[1]), w: pw, h: ph };
  ctx.drawImage(bitmap, at.x * small, at.y * small, at.w * small, at.h * small);
  return sampler(ctx, small);
}

function sampler(ctx: Ctx, small: number): (x: number, y: number) => Rgb {
  const { width: cw, height: ch } = ctx.canvas, { data } = ctx.getImageData(0, 0, cw, ch);
  return (x, y) => {
    const i = (Math.max(0, Math.min(ch - 1, Math.round(y * small))) * cw + Math.max(0, Math.min(cw - 1, Math.round(x * small)))) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
}
const brightness = (c: Rgb) => (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;

/* ---------- Painting ---------- */

/** Most pixels to draw when a print is drawn oversized */
const ROOM = 64e6;

/**
 * Paints a plan at any size: `px` is pixels per unit, so preview and print differ only in sharpness.
 * With `sharp`, bent pieces are drawn oversized first, so stretched parts don't blur.
 */
export function createPainter(page: Ctx, { near, depth, melt, look, art, colors, mix: set, stacked, backdropStrength }: Plan, marks: Marks, scale: number, { guide: photo, shown }: Photos, sharp = false): Painter {
  const { width: pageWide, height: pageHigh } = page.canvas, bending = melt.amount > 0 || set.warps.length > 0;
  const px = bending && sharp ? scale * clamp(Math.sqrt(ROOM / (pageWide * pageHigh)), 1, 2) : scale;
  // Bent pieces are drawn flat first, then copied to the page
  let out = bending ? sheet((pageWide * px) / scale, (pageHigh * px) / scale)[1] : page;
  const { w, h, groups } = art, r = rng(`${colors.seed}:paint`), { lines, feel, focus } = set;
  const all = [...colors.bg, ...colors.inks], light = (c: string) => hexToLab(c)[0];
  const dark = mix(all.reduce((a, b) => (light(a) < light(b) ? a : b)), '#120c1c', 0.55);
  const paper = mix(all.reduce((a, b) => (light(a) > light(b) ? a : b)), '#fff6e6', 0.6);
  const tints: Tints = { dark, paper, bg: colors.bg, inks: colors.inks };
  // Older recipes drew the background from this stream too, so skip past that part
  for (let i = 0; i < (look === 'cut' ? 7 : 4); i++) r();
  const [fx, fy] = [focus.at[0] * w, focus.at[1] * h], reach = Math.min(w, h) * lerp(0.16, 0.7, focus.size), strong = focus.amount;
  /** 1 at the focal point, falling to 0 away from it */
  const falloff = (d: number) => Math.exp(-((d / reach) ** 3));
  const pull = (x: number, y: number) => falloff(Math.hypot(x - fx, y - fy));
  /** How quiet a spot is, 0 to 1. Given a mark's number, some fade sooner than others. */
  const quiet = (x: number, y: number, i?: number) => (strong ? strong * (1 - pull(x, y)) * (i === undefined ? 0.85 : lerp(0.65, 1, (i * 0.618) % 1)) : 0);
  const ground = mix(colors.bg[0], colors.bg[1], 0.5), pale = hexToLab(ground)[0] > 0.6;
  const spotlight = () => {
    if (!strong) return;
    const radial = (size: number, color: string, at: (k: number) => number) => {
      const g = out.createRadialGradient(fx, fy, 0, fx, fy, size);
      for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, alpha(color, at(falloff((i / 12) * size))));
      out.fillStyle = g;
      out.fillRect(0, 0, w, h);
    };
    radial(Math.hypot(w, h), pale ? ground : mix(ground, '#05030a', 0.7), (k) => strong * (1 - k) * 0.75);
    if (!pale) radial(reach * 2.2, colors.inks.reduce((a, b) => (chroma(hexToLab(b)) > chroma(hexToLab(a)) ? b : a)), (k) => strong * k * 0.1);
  };
  const base = (layers: Shown[]) => {
    out.setTransform(px, 0, 0, px, 0, 0);
    background(out, w, h, colors);
    drawPhotos(out, layers, art, tints, px);
    spotlight();
  };
  base(shown);

  // Lines get their own layer whenever something has to happen to them as a whole
  const visible = shown.filter((s) => s.look.use !== 'guide' && s.look.strength > 0);
  let mask = lineMask(shown, art, tints, lines.front, lines.frontAmount, set.strokes.filter((s) => s.on === 'lines'));
  const layered = stacked || mask !== null || lines.strength < 1 || lines.blend !== 'normal' || feel.misprint > 0 || feel.hand > 1 || near !== null;
  const layer = () => {
    const [, c] = sheet(out.canvas.width, out.canvas.height);
    c.setTransform(px, 0, 0, px, 0, 0);
    c.lineCap = c.lineJoin = 'round';
    return c;
  };
  let ctx = layered ? layer() : out;
  ctx.lineCap = ctx.lineJoin = 'round';

  const drift = noise(rng(`${colors.seed}:drift`)), slant = lerp(-0.5, 0.5, r());
  const sweep = (x: number, y: number) => 0.06 + 0.88 * Math.max(0, Math.min(1, y / h + (x / w - 0.5) * slant));
  // Shading darkens beads a lot, so start from bright colors
  const beadRamp = ramp(colors.inks.map((c) => adjust(c, { light: Math.max(0, 0.7 - hexToLab(c)[0]) * 0.85 })), colors.gradient);
  const pageRamp = ramp(colors.inks.map((c) => readable(c, ground)), colors.gradient);
  const read = photo && photo.amount > 0 ? photoReader(photo, w, h) : null, amount = photo?.amount ?? 0, tint = amount * (photo?.tint ?? 0);

  const suits = [dark, paper, ...colors.inks].filter((c) => {
    const a = hexToLab(c);
    return colors.bg.every((g) => { const b = hexToLab(g); return Math.hypot(a[0] - b[0], (a[1] - b[1]) * 2, (a[2] - b[2]) * 2) > 0.24; });
  });
  // Keep lines readable where the photo behind them is a similar brightness
  const under = visible.length || strong || near ? (() => {
    const small = 220 / Math.max(w, h), [, c] = sheet(w * small, h * small);
    c.imageSmoothingQuality = 'high';
    c.drawImage(out.canvas, 0, 0, c.canvas.width, c.canvas.height);
    return sampler(c, small);
  })() : null;
  // One direction for the whole page, so lines don't flicker between light and dark over mid-tones
  const lighter = !visible.length || !under || (() => {
    let sum = 0;
    for (let i = 0; i < 400; i++) sum += rgbToLab(...under(((i % 20) + 0.5) * (w / 20), (Math.floor(i / 20) + 0.5) * (h / 20)))[0];
    return sum / 400 < 0.6;
  })();
  const cleared = new Map<number, Rgb>();
  const clear = (c: Rgb, x: number, y: number): Rgb => {
    if (!visible.length || !under) return c;
    const b = lines.blend === 'multiply' ? 230 : lines.blend === 'screen' ? 40 : brightness(under(x, y)) * 255;
    const key = ((c[0] >> 3) << 15) | ((c[1] >> 3) << 10) | ((c[2] >> 3) << 5) | (b >> 3);
    let found = cleared.get(key);
    if (!found) {
      const v = ((b >> 3) << 3) + 4, l = rgbToLab(v, v, v)[0], [ink, p, q] = rgbToLab(...c);
      const up = l < 0.36 || (l < 0.76 && lighter), goal = up ? Math.max(ink, Math.min(0.97, l + 0.32)) : Math.min(ink, Math.max(0.1, l - 0.36));
      cleared.set(key, (found = toRgb(labToHex([goal, p, q]))));
    }
    return found;
  };
  const shapePhoto = visible.some((s) => s.look.use === 'shape');
  const family = (c: string) => [adjust(c, { light: -0.1, hue: -12 }), c, adjust(c, { light: 0.1, hue: 12 })];

  let previous = '';
  // Skins follow the original order, so restacking or copying a shape keeps its colors
  const dealt = colors.beads.map((beads) => {
    // Beads carry their own light, so they need a dark backing
    const options = suits.filter((c) => c !== previous);
    const fill = beads ? dark : (previous = pick(r, options.length ? options : [dark, paper]));
    return { fill, plain: r() < 0.45 };
  });
  const skins = groups.map(({ pattern }, g) => {
    const own = colors.own[g], beads = own ? ramp(family(own).map((c) => adjust(c, { light: Math.max(0, 0.7 - light(c)) * 0.85 })), 1) : beadRamp;
    if (look !== 'cut') return { fill: null, beads, tone: own ? ramp(family(own).map((c) => readable(c, ground)), 1) : pageRamp };
    const { fill: first, plain } = dealt[colors.ids[g]], fill = pattern === 'beads' ? dark : (own ?? first);
    return { fill: shapePhoto ? null : fill, beads, tone: ramp(plain || own ? [light(fill) > 0.6 ? dark : readable(paper, fill)] : colors.inks.map((c) => readable(c, fill, 0.34)), colors.gradient) };
  });

  /** Far shapes sink into the air between, toward whatever color is behind them */
  const hazy = near?.map((n, g) => {
    const { x, y } = groups[g].spots[0], air = under && x > 0 && y > 0 && x < w && y < h ? under(x, y) : toRgb(ground);
    return { air, k: depth * 0.68 * (1 - n) ** 1.3 };
  });
  if (hazy) skins.forEach((skin, g) => {
    const { air, k } = hazy[g], { fill, beads, tone } = skin, thin = (c: Rgb) => blend(c, air, k);
    Object.assign(skin, { fill: fill && hexOf(thin(toRgb(fill))), beads: (t: number) => thin(beads(t)), tone: (t: number) => thin(tone(t)) });
  });
  // Farthest first
  const order = groups.map((_, g) => g).sort((a, b) => (near ? near[a] - near[b] : 0) || a - b);

  /** Soft shadows, made small and stretched, since blur hides the difference */
  const casts = near?.map((n, g) => {
    const { shape, size } = groups[g], blur = depth * lerp(3, 15, n), pad = blur * 3, [hw, hh] = halfExtent(shape, size), k = Math.min(2, 700 / Math.max(hw, hh)), away = (hw + hh) * 4;
    const [canvas, c] = sheet((hw + pad) * 2 * k, (hh + pad) * 2 * k);
    c.shadowColor = mix(dark, '#000000', 0.5);
    c.shadowBlur = blur * 2 * k;
    c.shadowOffsetX = away * k;
    c.scale(k, k);
    c.translate(hw + pad - away, hh + pad);
    fillSilhouette(c, shape, size);
    return (to: Ctx, { x, y, rot }: { x: number; y: number; rot: number }) => {
      const far = depth * lerp(2, 17, n);
      to.save();
      to.globalAlpha *= depth * lerp(0.35, 0.85, n);
      to.translate(x + far * 0.55, y + far);
      to.rotate(rot);
      to.drawImage(canvas, -hw - pad, -hh - pad, (hw + pad) * 2, (hh + pad) * 2);
      to.restore();
    };
  });
  /** Shadows on the background. Shapes without a fill keep it clear inside them. */
  const shade = (has: (group: number) => boolean) => {
    if (!casts) return;
    const k = Math.min(px, 1600 / Math.max(w, h)), [canvas, c] = sheet(w * k, h * k);
    c.setTransform(k, 0, 0, k, 0, 0);
    for (const g of order) if (has(g)) for (const spot of groups[g].spots) {
      casts[g](c, spot);
      if (skins[g].fill) continue;
      c.save();
      c.globalCompositeOperation = 'destination-out';
      c.translate(spot.x, spot.y);
      c.rotate(spot.rot);
      fillSilhouette(c, groups[g].shape, groups[g].size);
      c.restore();
    }
    if (mask) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(mask, 0, 0, canvas.width, canvas.height);
    }
    out.save();
    out.setTransform(px, 0, 0, px, 0, 0);
    out.globalAlpha = lines.strength;
    out.imageSmoothingQuality = 'high';
    out.drawImage(canvas, 0, 0, w, h);
    out.restore();
  };

  /** Stronger color at the focal point, sinking into `back` away from it */
  const aim = (c: Rgb, x: number, y: number, back: Rgb | null, i?: number): Rgb => {
    if (!strong) return c;
    const k = strong * pull(x, y);
    if (k > 0.05) { const [l, a, b] = rgbToLab(...c), up = 1 + 0.35 * k; c = toRgb(labToHex([l + (back && rgbToLab(...back)[0] > Math.max(0.6, l) ? Math.min(0, 0.45 - l) : Math.max(0, 0.74 - l)) * 0.6 * k, a * up, b * up])); }
    return back ? blend(c, back, quiet(x, y, i) * 0.88) : c;
  };
  const weight = (x: number, y: number) => (strong ? 1 + 0.6 * strong * pull(x, y) - 0.45 * quiet(x, y) : 1);

  const hand = feel.hand > 0 ? handOf(feel.hand, colors.seed) : null;
  const bend = hand?.bend ?? ((x: number, y: number): [number, number] => [x, y]);
  // The second ink lands a little off, the same way across the page
  const slip = feel.misprint * 6.1, slipX = slip * Math.cos((feel.angle / 180) * Math.PI), slipY = slip * Math.sin((feel.angle / 180) * Math.PI);
  // Rough edges need closer points
  const detail = hand?.rough ? 1.8 : 6;

  const steps: { count: number; group: number; draw: (i: number) => void }[] = [];
  const add = (count: number, group: number, draw: (i: number) => void) => { if (count) steps.push({ count, group, draw }); };

  const style = art.backdrop.kind === 'none' ? null : backgroundStyles[art.backdrop.kind];
  const fade = Math.min(1, backdropStrength * 2), boost = Math.max(0, backdropStrength * 2 - 1);
  const backdrop = () => { if (style && fade) add(marks.behind.length, -1, (i) => {
    const mark = marks.behind[i];
    const near = (x: number, y: number) => mark.near ?? Math.exp(marks.page!.at(x, y) / style.reach);
    // Runs of one line have to fade together
    const own = mark.kind === 'line' && style.joined ? undefined : i;
    const color = (x: number, y: number, tx = x, ty = y) => {
      let c = pageRamp(sweep(x, y));
      if (read) c = blend(c, toRgb(readable(hexOf(vivid(read(x, y))), ground)), tint * 0.6 * hueIn(read(x, y)));
      const k = near(x, y), usual = (look === 'cut' ? 0.38 : 1) * (style.soft ?? 1) * (visible.length ? 0.62 + 0.38 * k : pale ? 0.3 + 0.6 * k : 0.5 + 0.38 * k);
      return css(aim(clear(c, x, y), tx, ty, null), 1, lerp(usual * fade, 1, boost * 0.85) * (1 - quiet(tx, ty, own) * 0.88));
    };
    // One line can cross the whole page, so its strength follows the distance from the focal point
    const along = (x: number, y: number) => {
      if (!strong) return color(x, y);
      const size = reach * 1.8, g = ctx.createRadialGradient(fx, fy, 0, fx, fy, size);
      for (let k = 0; k <= 8; k++) g.addColorStop(k / 8, color(x, y, fx + (k / 8) * size, fy));
      return g;
    };
    if (mark.kind === 'line') {
      const { pts, width } = mark, [mx, my] = pts[pts.length >> 1];
      ctx.strokeStyle = along(mx, my);
      ctx.lineWidth = (style.thins ? width * (0.3 + 0.62 * near(mx, my)) : width) * (1 + boost * 0.7);
      // Round ends would show as dots where see-through runs meet
      if (hand) {
        ctx.fillStyle = ctx.strokeStyle;
        const line = ink(hand, fine(pts, detail), style.joined ? 0 : i, !style.joined);
        drawInk(ctx, line, ctx.lineWidth, undefined, undefined, !style.joined);
        if (hand.rough && !style.joined) drawInk(ctx, again(hand, line, ctx.lineWidth, 1), ctx.lineWidth);
        return;
      }
      if (style.joined) ctx.lineCap = 'butt';
      trace(ctx, pts);
      ctx.stroke();
      ctx.lineCap = 'round';
      return;
    }
    ctx.beginPath();
    if (mark.kind === 'dot') {
      ctx.fillStyle = color(mark.x, mark.y);
      ctx.arc(...bend(mark.x, mark.y), mark.r * (hand?.swell(mark.x, mark.y, i) ?? 1), 0, TAU);
      ctx.fill();
      return;
    }
    for (const loop of mark.loops) { loop.map(([x, y]) => bend(x, y)).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
    // Blend color along the longest way across
    const farthest = ([x, y]: [number, number]) => mark.loops[0].reduce((a, b) => (Math.hypot(b[0] - x, b[1] - y) > Math.hypot(a[0] - x, a[1] - y) ? b : a));
    const a = farthest(mark.loops[0][0]), b = farthest(a), across = ctx.createLinearGradient(...a, ...b);
    for (let k = 0; k <= 6; k++) across.addColorStop(k / 6, color(lerp(a[0], b[0], k / 6), lerp(a[1], b[1], k / 6)));
    ctx.fillStyle = across;
    ctx.fill('evenodd');
  }); };

  const between = order.find((g) => !groups[g].beyond);
  order.forEach((g) => {
    if (g === between) backdrop();
    const group = groups[g];
    const { field, marks: list } = marks.groups[g], { fill, tone, beads } = skins[g];
    for (const spot of group.spots) {
      const page = strong && under ? under(spot.x, spot.y) : null, flat = fill ? toRgb(fill) : null;
      const fillAt = (x: number, y: number) => blend(aim(flat!, x, y, null), page!, quiet(x, y) * 0.7);
      // What marks sink into
      const back = (x: number, y: number) => (!strong ? null : flat ? fillAt(x, y) : under!(x, y));
      // Shapes on top of others cover what's under them
      if (fill || casts || (stacked && g)) add(1, g, () => {
        if (casts) {
          // Darkens only what's already drawn; the background gets its shadows in `shade`
          ctx.save();
          ctx.globalCompositeOperation = 'source-atop';
          casts[g](ctx, spot);
          ctx.restore();
        }
        ctx.save();
        if (!fill) ctx.globalCompositeOperation = 'destination-out';
        ctx.translate(spot.x + (fill ? slipX : 0), spot.y + (fill ? slipY : 0));
        ctx.rotate(spot.rot);
        ctx.fillStyle = fill ?? '#000';
        if (fill && strong) {
          const dx = fx - spot.x, dy = fy - spot.y, c = Math.cos(-spot.rot), s = Math.sin(-spot.rot), size = reach * 2.4;
          const g = ctx.createRadialGradient(dx * c - dy * s, dx * s + dy * c, 0, dx * c - dy * s, dx * s + dy * c, size);
          for (let k = 0; k <= 12; k++) g.addColorStop(k / 12, css(fillAt(fx + (k / 12) * size, fy)));
          ctx.fillStyle = g;
        }
        fillSilhouette(ctx, group.shape, group.size);
        ctx.restore();
      });
      const cos = Math.cos(spot.rot), sin = Math.sin(spot.rot);
      const move = (x: number, y: number): [number, number] => {
        x -= field.w / 2; y -= field.h / 2;
        return [spot.x + x * cos - y * sin, spot.y + x * sin + y * cos];
      };
      // In a kaleidoscope, color by position in the shape so every copy matches
      const colorAt = (x: number, y: number, lx: number, ly: number) =>
        group.spots.length > 1 ? [lx + g * 137, ly + g * 71, (ly / field.h + g * 0.23) % 1] : [x, y, sweep(x, y)];
      add(list.length, g, (i) => {
        const mark = list[i];
        if (mark.kind === 'bead') {
          const [x, y] = bend(...move(mark.x, mark.y)), [cx, cy] = colorAt(x, y, mark.x, mark.y);
          let c = beads(0.5 + 0.8 * drift(cx * 0.0058, cy * 0.0058) + ((i * 0.618) % 1 - 0.5) * 0.1);
          if (read) {
            const p = read(x, y);
            c = blend(c.map((v) => v * lerp(1, 0.7 + 0.6 * brightness(p), amount - tint)) as Rgb, vivid(p), tint * hueIn(p));
          }
          c = aim(c, x, y, null);
          ctx.globalAlpha = 1 - quiet(x, y, i) * 0.85;
          bead(ctx, hand ? { ...mark, r: mark.r * lerp(1, hand.swell(x, y, i), 0.5) } : mark, x, y, cos, sin, c);
          ctx.globalAlpha = 1;
          return;
        }
        if (mark.kind === 'stamp') {
          const [x, y] = bend(...move(mark.x, mark.y)), t = colorAt(x, y, mark.x, mark.y)[2];
          // Neighbors differ a little, so each one stands out
          let c = tone(Math.max(0, Math.min(1, t + ((i * 0.618) % 1 - 0.5) * 0.22))), size = mark.size;
          if (read) {
            const p = read(x, y), b = brightness(p), onPale = hexToLab(fill ?? ground)[0] > 0.6;
            c = blend(c, toRgb(readable(hexOf(vivid(p)), fill ?? ground)), tint * 0.75 * hueIn(p));
            // Like a halftone: the photo's light and dark set the size
            size *= lerp(1, onPale ? 1.05 - 0.6 * b : 0.45 + 0.6 * b, amount);
          }
          ctx.save();
          ctx.translate(x, y);
          // Only smaller: bigger ones would run into their neighbors
          if (hand) size *= lerp(1, Math.min(1, hand.swell(x, y, i)), 0.35);
          ctx.rotate(spot.rot + mark.rot + (hand ? (((i * 0.618) % 1) - 0.5) * 0.35 * hand.amount : 0));
          ctx.fillStyle = css(aim(fill ? c : clear(c, x, y), x, y, back(x, y), i));
          stampSilhouette(ctx, mark.shape, size);
          ctx.restore();
          return;
        }
        const [lx, ly] = mark.kind === 'line' ? mark.pts[mark.pts.length >> 1] : [mark.x, mark.y];
        const [x, y] = move(lx, ly), t = colorAt(x, y, lx, ly)[2];
        const stroke = (px: number, py: number, t: number) => {
          let c = tone(t), width = mark.width;
          if (read) {
            const p = read(px, py), b = brightness(p), onPale = hexToLab(fill ?? ground)[0] > 0.6;
            c = blend(c, toRgb(readable(hexOf(vivid(p)), fill ?? ground)), tint * 0.75 * hueIn(p));
            // Like an engraving: the photo's light and dark set the line weight
            width *= lerp(1, onPale ? 1.7 - 0.9 * b : 0.8 + 0.9 * b, amount);
          }
          ctx.strokeStyle = css(aim(fill ? c : clear(c, px, py), px, py, back(px, py), i));
          ctx.lineWidth = width * weight(px, py);
        };
        if (mark.kind === 'circle') {
          stroke(x, y, t);
          if (hand) {
            ctx.fillStyle = ctx.strokeStyle;
            drawInk(ctx, ink(hand, fine(ringOf(x, y, mark.r), detail), i), ctx.lineWidth);
            return;
          }
          ctx.beginPath();
          ctx.arc(x, y, mark.r, 0, TAU);
          ctx.stroke();
          return;
        }
        // Long lines change color along the way
        const run = hand?.rough ? 60 : 22, pts = hand ? fine(mark.pts, detail) : mark.pts;
        const drawn: Inked | null = hand && ink(hand, pts.map(([a, b]) => move(a, b)), i);
        const passes = drawn && hand?.rough ? [1, 2].map((n) => again(hand, drawn, mark.width, n)) : [];
        for (let k = 0; k < pts.length - 1; k += run) {
          const part = pts.slice(k, k + run + 1).map(([a, b]) => move(a, b)), m = part.length >> 1;
          const [a, b] = pts[Math.min(pts.length - 1, k + m)];
          stroke(...part[m], colorAt(...part[m], a, b)[2]);
          if (drawn) {
            ctx.fillStyle = ctx.strokeStyle;
            for (const line of [drawn, ...passes]) drawInk(ctx, line, ctx.lineWidth, k, Math.min(pts.length - 1, k + run));
            continue;
          }
          trace(ctx, part);
          ctx.stroke();
        }
      });
    }
  });

  if (hand?.rough) {
    const plate = scratches(colors.seed, w, h, hand.rough);
    // Every other scratch holds ink. The rest scrape it off, down to the ground.
    add(plate.length, -1, (i) => {
      const { pts, width, deep } = plate[i], [x, y] = pts[pts.length >> 1], holds = i % 2 === 0;
      ctx.save();
      if (!holds) ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = holds ? css(clear(pageRamp(sweep(x, y)), x, y), 1, deep * 0.7 * (1 - quiet(x, y, i))) : `rgba(0,0,0,${deep})`;
      drawInk(ctx, ink(hand, fine(pts, detail), i), width * (holds ? 1 : 1.5));
      ctx.restore();
    });
  }

  // The most vivid ink that differs from the first one, which leads the piece
  const [, p, q] = hexToLab(colors.inks[0]), second = [...colors.inks].sort((a, b) => far(b) - far(a))[0];
  function far(c: string) { const [, u, v] = hexToLab(c); return Math.hypot(u - p, v - q); }
  const darkGround = visible.length ? lighter : !pale;
  const total = steps.reduce((s, { count }) => s + count, 0);
  const paste = (from: HTMLCanvasElement, spare: boolean) => {
    let source = from;
    if (mask) {
      const c = spare ? from.getContext('2d')! : layer();
      c.save();
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (!spare) c.drawImage(from, 0, 0);
      c.globalCompositeOperation = 'destination-in';
      c.imageSmoothingQuality = 'high';
      c.drawImage(mask, 0, 0, from.width, from.height);
      c.restore();
      source = c.canvas;
    }
    out.save();
    out.setTransform(1, 0, 0, 1, 0, 0);
    if (slip) {
      // One more pass in flat ink, in strips so a big print doesn't need another full-size canvas
      const { width, height } = out.canvas, tall = 1024, [strip, s] = sheet(width, Math.min(tall, height));
      out.globalCompositeOperation = darkGround ? 'screen' : 'multiply';
      out.globalAlpha = lines.strength * 0.8;
      for (let y = 0; y < height; y += tall) {
        s.globalCompositeOperation = 'copy';
        s.drawImage(source, slipX * px, slipY * px - y);
        s.globalCompositeOperation = 'source-in';
        s.fillStyle = second;
        if (strong) {
          const size = reach * 1.8, g = s.createRadialGradient(fx * px, fy * px - y, 0, fx * px, fy * px - y, size * px);
          for (let k = 0; k <= 8; k++) g.addColorStop(k / 8, alpha(second, 1 - quiet(fx + (k / 8) * size, fy) * 0.9));
          s.fillStyle = g;
        }
        s.fillRect(0, 0, width, tall);
        out.drawImage(strip, 0, y);
      }
    }
    out.globalAlpha = lines.strength;
    out.globalCompositeOperation = lines.blend === 'normal' ? 'source-over' : lines.blend;
    out.drawImage(source, 0, 0);
    out.restore();
  };
  const bends = bender(art, melt, marks.groups.map((g) => g.field), colors.ids);
  let warps = set.warps, melted: Bent | null = null, bent: Bent | null = null;
  const show = () => {
    if (out === page) return;
    melted ??= bends.melted(groups, order);
    drawBent(page, out.canvas, (bent ??= bends.brushed(melted, warps)), scale);
  };
  const wrapUp = () => {
    show();
    page.setTransform(scale, 0, 0, scale, 0, 0);
    finishing(page, w, h, scale, set.finish, tints, () => background(page, w, h, colors));
    grain(page, w, h, colors.texture, colors.seed);
  };
  const redraw = (keep: (group: number) => boolean) => {
    const before = ctx;
    ctx = layer();
    let start = 0;
    for (const { count, group, draw } of steps) {
      if (keep(group)) for (let i = 0; i < Math.min(count, drawn - start); i++) draw(i);
      start += count;
    }
    const { canvas } = ctx;
    ctx = before;
    return canvas;
  };
  let drawn = 0;
  // Shapes that haven't been drawn yet don't cast shadows
  const started = (group: number) => {
    let start = 0;
    for (const s of steps) { if (s.group === group) return start < drawn; start += s.count; }
    return false;
  };
  let ground0: HTMLCanvasElement | null = null, whole: HTMLCanvasElement | null = null;
  const repaint = (layers: Shown[], strokes: Stroke[]) => {
    whole ??= redraw(() => true);
    base(layers);
    mask = lineMask(layers, art, tints, lines.front, lines.frontAmount, strokes.filter((s) => s.on === 'lines'));
    shade(started);
    paste(whole, false);
  };
  return {
    total,
    draw(from, to) {
      drawn = Math.max(drawn, to);
      let start = 0;
      for (const { count, draw } of steps) {
        for (let i = Math.max(from, start); i < Math.min(to, start + count); i++) draw(i - start);
        start += count;
        if (start >= to) break;
      }
    },
    refresh() {
      if (!layered) { show(); return; }
      if (ground0) out.drawImage(ground0, 0, 0, w, h);
      else { const [canvas, c] = sheet(out.canvas.width, out.canvas.height); c.drawImage(out.canvas, 0, 0); ground0 = canvas; }
      shade(started);
      paste(ctx.canvas, false);
      show();
    },
    finish() {
      if (layered) {
        if (ground0) out.drawImage(ground0, 0, 0, w, h);
        shade(started);
        paste(ctx.canvas, true);
      }
      wrapUp();
    },
    reframe(layers, strokes) {
      repaint(layers, strokes);
      wrapUp();
    },
    rewarp(next) {
      if (out === page) {
        out = sheet(pageWide, pageHigh)[1];
        repaint(shown, set.strokes);
      }
      warps = next;
      bent = null;
      wrapUp();
    },
    source: (x, y) => (bent ? sourceOf(bent, x, y) : [x, y]),
    landing: (x, y) => (bent ? landing(bent, x, y) : [x, y]),
    free() { for (const c of [ctx.canvas, out.canvas, ground0, whole]) if (c && c !== page.canvas) c.width = 0; },
    lift(group) {
      const rest = redraw((g) => g !== group), one = redraw((g) => g === group);
      return ({ about: [ax, ay], dx, dy, scale: grow, turn }) => {
        base(shown);
        shade((g) => g !== group && started(g));
        const c = layer();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.drawImage(rest, 0, 0);
        c.translate((ax + dx) * px, (ay + dy) * px);
        c.rotate(turn);
        c.scale(grow, grow);
        c.translate(-ax * px, -ay * px);
        if (casts) { c.save(); c.scale(px, px); for (const spot of groups[group].spots) casts[group](c, spot); c.restore(); }
        c.drawImage(one, 0, 0);
        paste(c.canvas, false);
        if (melt.amount) {
          const cos = Math.cos(turn) * grow, sin = Math.sin(turn) * grow;
          bent = bends.brushed(bends.melted(groups.map((g, i) => (i !== group ? g : {
            ...g, size: g.size * grow, spots: g.spots.map(({ x, y, rot }) => ({ x: ax + dx + (x - ax) * cos - (y - ay) * sin, y: ay + dy + (x - ax) * sin + (y - ay) * cos, rot: rot + turn })),
          })), order), warps);
        }
        wrapUp();
      };
    },
  };
}

const hexOf = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** How much real color a photo pixel has, so grey areas keep the palette's color instead of dulling it. */
const hueIn = (c: Rgb) => Math.min(1, Math.max(0, (chroma(rgbToLab(...c)) - 0.015) / 0.06));

/** Photo colors look dull once drawn as beads or lines, so turn them up. */
function vivid(c: Rgb): Rgb {
  const [l, a, b] = rgbToLab(...c), k = Math.min(2.2, 0.2 / Math.max(0.001, Math.hypot(a, b)));
  return toRgb(labToHex([Math.max(0.62, l), a * Math.max(1, k), b * Math.max(1, k)]));
}

function trace(ctx: Ctx, pts: [number, number][]) {
  ctx.beginPath();
  ctx.moveTo(...pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  }
  ctx.lineTo(...pts[pts.length - 1]);
}

const LIGHT: Rgb = [-0.498, -0.647, 0.577];
const SHADOW: Rgb = [112, 35, 154];

function bead(ctx: Ctx, { r, n, shade }: Bead, x: number, y: number, cos: number, sin: number, color: Rgb) {
  const nx = n[0] * cos - n[1] * sin, ny = n[0] * sin + n[1] * cos;
  const light = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + n[2] * LIGHT[2]) * shade, k = 0.36 + light * 0.94;
  const c = blend(color, SHADOW, Math.max(0, 0.5 - light) * 0.9);
  ctx.beginPath();
  ctx.arc(x + r * 0.18, y + r * 0.3, r * 1.05, 0, TAU);
  ctx.fillStyle = 'rgba(6,4,14,.38)';
  ctx.fill();
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.42, r * 0.1, x, y, r);
  g.addColorStop(0, css(blend(c, [255, 255, 255], 0.28), k * 1.12));
  g.addColorStop(0.55, css(c, k * 0.92));
  g.addColorStop(1, css(c, k * 0.48));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = g;
  ctx.fill();
}

function background(ctx: Ctx, w: number, h: number, { bg, ground: { kind, angle, seed, glow } }: Colors) {
  ctx.fillStyle = bg[0];
  if (kind === 'linear' || kind === 'radial') {
    const a = (angle / 180) * Math.PI, dx = Math.cos(a), dy = Math.sin(a), half = (Math.abs(dx) * w + Math.abs(dy) * h) / 2;
    const fade = kind === 'linear'
      ? ctx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half)
      : ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
    for (let i = 0; i <= 10; i++) fade.addColorStop(i / 10, mix(bg[0], bg[1], i / 10));
    ctx.fillStyle = fade;
  }
  ctx.fillRect(0, 0, w, h);
  if (kind !== 'mood') return;
  const r = rng(`${seed}:paint`), reach = Math.max(w, h);
  const light = (color: string, strength: number, size: number) => {
    const x = r() * w, y = r() * h, g = ctx.createRadialGradient(x, y, 0, x, y, reach * size);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, alpha(color, strength * (1 - i / 6) ** 1.6));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  light(bg[1], 1, 0.95);
  light(bg[1], 0.8, 0.7);
  if (glow) { r(); light(glow, 0.55, 0.75); }
}

/** Film-like grain. The tile covers a fixed number of units, so it looks the same at every size. */
function grain(ctx: Ctx, w: number, h: number, amount: number, seed: string) {
  if (!amount) return;
  const size = 512, r = rng(`${seed}:grain`);
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const tctx = tile.getContext('2d')!, img = tctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = (r() + r()) * 127.5;
    img.data[i + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat')!;
  pattern.setTransform(new DOMMatrix().scale(140 / size));
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = amount * 0.45;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

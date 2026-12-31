import { adjust, alpha, chroma, hexToLab, labToHex, mix, rgbToLab } from './color';
import { fieldFrom, noise, type Field } from './field';
import { contourOutside, flow, patterns, type Bead, type Line, type Mark } from './patterns';
import { readable, type Art, type Plan } from './plan';
import { lerp, pick, rng } from './rng';
import { fillSilhouette, halfExtent } from './silhouettes';

type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export interface Painter {
  total: number;
  /** Draw marks `from` up to (not including) `to` */
  draw: (from: number, to: number) => void;
  finish: () => void;
}
/** `amount` is how strongly the photo's light and dark show; `tint` is how much of its color comes along (0 to 1). */
export interface PhotoSource { bitmap: ImageBitmap; spot: [number, number]; amount: number; tint: number }

/* ---------- Geometry: slow, so it's kept until the layout changes ---------- */

interface Drawn { field: Field; marks: Mark[] }
export interface Marks { behind: Line[]; page: Field | null; groups: Drawn[] }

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

/** Work out every mark. Calls `rest` between shapes so the page can respond; stops if it returns false. */
export async function makeMarks(art: Art, rest: () => Promise<boolean>): Promise<Marks | null> {
  const groups: Drawn[] = [];
  for (const { shape, pattern, size, options } of art.groups) {
    const [hw, hh] = halfExtent(shape, size);
    const field = maskField((hw + PAD) * 2, (hh + PAD) * 2, (ctx) => {
      ctx.translate(hw + PAD, hh + PAD);
      fillSilhouette(ctx, shape, size);
    });
    groups.push({ field, marks: patterns[pattern].draw(field, options) });
    if (!(await rest())) return null;
  }
  const { kind, options } = art.backdrop;
  if (kind === 'none') return { behind: [], page: null, groups };
  const page = maskField(art.w, art.h, (ctx) => {
    for (const { shape, size, spots } of art.groups) for (const { x, y, rot } of spots) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      fillSilhouette(ctx, shape, size);
      ctx.restore();
    }
  });
  const behind = kind === 'flow' ? flow(page, { ...options, wrap: 58, edge: 4, least: 36, outside: true }) : contourOutside(page, options);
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

function photoReader({ bitmap, spot }: PhotoSource, w: number, h: number): (x: number, y: number) => Rgb {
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
  ctx.drawImage(bitmap, place(w, pw, spot[0]) * small, place(h, ph, spot[1]) * small, pw * small, ph * small);
  const { data } = ctx.getImageData(0, 0, cw, ch);
  return (x, y) => {
    const i = (Math.max(0, Math.min(ch - 1, Math.round(y * small))) * cw + Math.max(0, Math.min(cw - 1, Math.round(x * small)))) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
}
const brightness = (c: Rgb) => (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) / 255;

/* ---------- Painting ---------- */

/** Paints a plan at any size: `px` is pixels per unit, so preview and print differ only in sharpness. */
export function createPainter(ctx: Ctx, { look, art, colors }: Plan, marks: Marks, px: number, photo: PhotoSource | null): Painter {
  const { w, h, groups } = art, r = rng(`${colors.seed}:paint`);
  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.lineCap = ctx.lineJoin = 'round';
  background(ctx, w, h, colors.bg, look === 'cut' ? colors.inks : [], r);

  const ground = mix(colors.bg[0], colors.bg[1], 0.5), pale = hexToLab(ground)[0] > 0.6;
  const drift = noise(rng(`${colors.seed}:drift`)), slant = lerp(-0.5, 0.5, r());
  const sweep = (x: number, y: number) => 0.06 + 0.88 * Math.max(0, Math.min(1, y / h + (x / w - 0.5) * slant));
  // Shading darkens beads a lot, so start from bright colors
  const beadRamp = ramp(colors.inks.map((c) => adjust(c, { light: Math.max(0, 0.7 - hexToLab(c)[0]) * 0.85 })), colors.gradient);
  const pageRamp = ramp(colors.inks.map((c) => readable(c, ground)), colors.gradient);
  const read = photo && photo.amount > 0 ? photoReader(photo, w, h) : null, amount = photo?.amount ?? 0, tint = amount * (photo?.tint ?? 0);

  const dark = mix([...colors.bg, ...colors.inks].reduce((a, b) => (hexToLab(a)[0] < hexToLab(b)[0] ? a : b)), '#120c1c', 0.55);
  const paper = mix([...colors.bg, ...colors.inks].reduce((a, b) => (hexToLab(a)[0] > hexToLab(b)[0] ? a : b)), '#fff6e6', 0.6);
  const suits = [dark, paper, ...colors.inks].filter((c) => {
    const a = hexToLab(c);
    return colors.bg.every((g) => { const b = hexToLab(g); return Math.hypot(a[0] - b[0], (a[1] - b[1]) * 2, (a[2] - b[2]) * 2) > 0.24; });
  });
  let previous = '';
  const skins = groups.map(({ pattern }) => {
    if (look !== 'cut') return { fill: null, tone: pageRamp };
    // Beads carry their own light, so they need a dark backing
    const options = suits.filter((c) => c !== previous);
    const fill = pattern === 'beads' ? dark : (previous = pick(r, options.length ? options : [dark, paper]));
    const plain = r() < 0.45, light = hexToLab(fill)[0] > 0.6;
    return { fill, tone: ramp(plain ? [light ? dark : readable(paper, fill)] : colors.inks.map((c) => readable(c, fill, 0.34)), colors.gradient) };
  });

  const steps: { count: number; draw: (i: number) => void }[] = [];
  const add = (count: number, draw: (i: number) => void) => { if (count) steps.push({ count, draw }); };

  add(marks.behind.length, (i) => {
    const { pts, width } = marks.behind[i], [mx, my] = pts[pts.length >> 1];
    const away = -marks.page!.at(mx, my);
    const near = art.backdrop.kind === 'flow' ? Math.exp(-away / 60) : Math.exp(-away / 220);
    let c = pageRamp(sweep(mx, my));
    if (read) c = blend(c, toRgb(readable(hexOf(vivid(read(mx, my))), ground)), tint * 0.6 * hueIn(read(mx, my)));
    const faint = look === 'cut' ? 0.38 : 1;
    ctx.strokeStyle = css(c, 1, faint * (pale ? 0.3 + 0.6 * near : 0.5 + 0.38 * near));
    ctx.lineWidth = art.backdrop.kind === 'flow' ? width * (0.3 + 0.62 * near) : width;
    trace(ctx, pts);
    ctx.stroke();
  });

  groups.forEach((group, g) => {
    const { field, marks: list } = marks.groups[g], { fill, tone } = skins[g];
    for (const spot of group.spots) {
      if (fill) add(1, () => {
        ctx.save();
        ctx.translate(spot.x, spot.y);
        ctx.rotate(spot.rot);
        ctx.fillStyle = fill;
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
      add(list.length, (i) => {
        const mark = list[i];
        if (mark.kind === 'bead') {
          const [x, y] = move(mark.x, mark.y), [cx, cy] = colorAt(x, y, mark.x, mark.y);
          let c = beadRamp(0.5 + 0.8 * drift(cx * 0.0058, cy * 0.0058) + ((i * 0.618) % 1 - 0.5) * 0.1);
          if (read) {
            const p = read(x, y);
            c = blend(c.map((v) => v * lerp(1, 0.7 + 0.6 * brightness(p), amount - tint)) as Rgb, vivid(p), tint * hueIn(p));
          }
          bead(ctx, mark, x, y, cos, sin, c);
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
          ctx.strokeStyle = css(c);
          ctx.lineWidth = width;
        };
        if (mark.kind === 'circle') {
          stroke(x, y, t);
          ctx.beginPath();
          ctx.arc(x, y, mark.r, 0, TAU);
          ctx.stroke();
          return;
        }
        // Long lines change color along the way
        const run = 22, { pts } = mark;
        for (let k = 0; k < pts.length - 1; k += run) {
          const part = pts.slice(k, k + run + 1).map(([a, b]) => move(a, b)), m = part.length >> 1;
          const [a, b] = pts[Math.min(pts.length - 1, k + m)];
          stroke(...part[m], colorAt(...part[m], a, b)[2]);
          trace(ctx, part);
          ctx.stroke();
        }
      });
    }
  });

  const total = steps.reduce((s, { count }) => s + count, 0);
  return {
    total,
    draw(from, to) {
      let start = 0;
      for (const { count, draw } of steps) {
        for (let i = Math.max(from, start); i < Math.min(to, start + count); i++) draw(i - start);
        start += count;
        if (start >= to) break;
      }
    },
    finish: () => grain(ctx, w, h, colors.texture, colors.seed),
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

function background(ctx: Ctx, w: number, h: number, bg: [string, string], glows: string[], r: () => number) {
  ctx.fillStyle = bg[0];
  ctx.fillRect(0, 0, w, h);
  const reach = Math.max(w, h);
  const glow = (color: string, strength: number, size: number) => {
    const x = r() * w, y = r() * h, g = ctx.createRadialGradient(x, y, 0, x, y, reach * size);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, alpha(color, strength * (1 - i / 6) ** 1.6));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  };
  glow(bg[1], 1, 0.95);
  glow(bg[1], 0.8, 0.7);
  if (glows.length) glow(pick(r, glows), 0.55, 0.75);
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

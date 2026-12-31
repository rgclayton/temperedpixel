import { hexToLab, labToHex, mix, rgbToLab } from './color';
import type { Finish, PhotoLook, Stroke } from './layers';
import type { Art } from './plan';
import { fillSilhouette } from './silhouettes';

type Ctx = CanvasRenderingContext2D;
export interface Shown { bitmap: ImageBitmap; look: PhotoLook; strokes: Stroke[] }
export interface Tints { dark: string; paper: string; bg: [string, string]; inks: string[] }

/** Safari is many times slower at small marks when the graphics chip draws them */
export const SLOW_MARKS = typeof navigator !== 'undefined' && /^Apple/.test(navigator.vendor ?? '');

/** A blank canvas. `busy` ones take thousands of small marks. */
export function sheet(w: number, h: number, busy = false): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: busy && SLOW_MARKS });
  if (!ctx) throw new Error('No canvas');
  return [canvas, ctx];
}
const op = (blend: PhotoLook['blend']): GlobalCompositeOperation => (blend === 'normal' ? 'source-over' : blend);

/** Where a photo lands on a page of w by h. */
export function photoRect(photo: { width: number; height: number }, { x, y, zoom }: PhotoLook, w: number, h: number) {
  const k = Math.max(w / photo.width, h / photo.height) * zoom, pw = photo.width * k, ph = photo.height * k;
  return { x: w / 2 + x * w - pw / 2, y: h / 2 + y * h - ph / 2, w: pw, h: ph };
}

/** Soft brush marks: painted areas are kept, erased areas are clear. */
function brushMask(w: number, h: number, strokes: Stroke[], unit: number): HTMLCanvasElement {
  const [mask, ctx] = sheet(w, h);
  ctx.fillRect(0, 0, w, h);
  for (const { back, size, pts } of strokes) {
    const r = Math.max(0.5, (size * unit) / 2), dab = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [at, a] of [[0, 0.42], [0.45, 0.3], [0.8, 0.07], [1, 0]]) dab.addColorStop(at, `rgba(0,0,0,${a})`);
    ctx.globalCompositeOperation = back ? 'source-over' : 'destination-out';
    ctx.fillStyle = dab;
    const stamp = (x: number, y: number) => { ctx.setTransform(1, 0, 0, 1, x, y); ctx.fillRect(-r, -r, r * 2, r * 2); };
    let px = pts[0] * w, py = pts[1] * h;
    stamp(px, py);
    for (let i = 2; i < pts.length; i += 2) {
      const x = pts[i] * w, y = pts[i + 1] * h, n = Math.ceil(Math.hypot(x - px, y - py) / (r * 0.3));
      for (let k = 1; k <= n; k++) stamp(px + ((x - px) * k) / n, py + ((y - py) * k) / n);
      px = x; py = y;
    }
  }
  return mask;
}

const toned = new WeakMap<ImageBitmap, Map<string, HTMLCanvasElement>>();

/** The photo with its color treatment. Kept, so moving a photo stays quick. */
function tone(bitmap: ImageBitmap, look: PhotoLook, tints: Tints, edge: number): HTMLCanvasElement | ImageBitmap {
  const k = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  if (look.tone === 'original' && k === 1) return bitmap;
  const key = JSON.stringify([look.tone, Math.round(bitmap.width * k), look.tone === 'duo' || look.tone === 'wash' ? tints : '']);
  let kept = toned.get(bitmap);
  if (!kept) toned.set(bitmap, (kept = new Map()));
  const had = kept.get(key);
  if (had) return had;
  const [canvas, ctx] = sheet(bitmap.width * k, bitmap.height * k), { width: w, height: h } = canvas;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  if (look.tone === 'mono' || look.tone === 'duo') {
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    const middle = tints.inks.map((c) => [hexToLab(c), c] as const).sort((a, b) => Math.hypot(b[0][1], b[0][2]) - Math.hypot(a[0][1], a[0][2]))[0][1];
    const table = Array.from({ length: 256 }, (_, i) => {
      const t = i / 255;
      if (look.tone === 'mono') return [i, i, i];
      const n = parseInt((t < 0.5 ? mix(tints.dark, middle, t * 2) : mix(middle, tints.paper, t * 2 - 1)).slice(1), 16);
      return [n >> 16, (n >> 8) & 255, n & 255];
    });
    for (let i = 0; i < d.length; i += 4) {
      const c = table[(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) | 0];
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
    }
    ctx.putImageData(img, 0, 0);
  } else if (look.tone === 'wash') {
    const g = ctx.createLinearGradient(0, 0, w * 0.35, h);
    // Lightened inks tint the photo without burying it
    tints.inks.slice(0, 4).forEach((c, i) => { const [l, a, b] = hexToLab(c); g.addColorStop(i / 3, labToHex([Math.max(0.8, l), a, b])); });
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(bitmap, 0, 0, w, h);
  }
  if (kept.size > 3) kept.delete(kept.keys().next().value!);
  kept.set(key, canvas);
  return canvas;
}

/** Melt any photo edge that shows on the page, so a moved photo never ends in a hard line. */
function softEdges(ctx: Ctx, r: { x: number; y: number; w: number; h: number }, open: boolean[], k: number) {
  const soft = Math.min(r.w, r.h) * 0.22;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  open.forEach((shows, i) => {
    if (!shows) return;
    const across = i % 2 === 0, from = [r.x, r.y, r.x + r.w, r.y + r.h][i], to = from + (i < 2 ? soft : -soft);
    const g = across ? ctx.createLinearGradient(from * k, 0, to * k, 0) : ctx.createLinearGradient(0, from * k, 0, to * k);
    for (let n = 0; n <= 8; n++) { const t = n / 8; g.addColorStop(t, `rgba(0,0,0,${t * t * (3 - 2 * t)})`); }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  });
  ctx.restore();
}

function fadeOut(ctx: Ctx, w: number, h: number, { fade, fadeAmount: a }: PhotoLook) {
  if (fade === 'none') return;
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  const stops = (g: CanvasGradient, from: number, to: number, flip = false) => {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, s = 1 - t * t * (3 - 2 * t);
      g.addColorStop(Math.max(0, Math.min(1, from + (to - from) * t)), `rgba(0,0,0,${flip ? 1 - s : s})`);
    }
    ctx.fillStyle = g;
  };
  if (fade === 'edges' || fade === 'center') {
    // One gradient unit covers the page corner to corner
    ctx.setTransform((w / 2) * 1.6, 0, 0, (h / 2) * 1.6, w / 2, h / 2);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    if (fade === 'edges') stops(g, (1 - a) * 0.75, (1 - a) * 0.75 + 0.32); else stops(g, a * 0.6, a * 0.6 + 0.35, true);
    ctx.fillRect(-1, -1, 2, 2);
  } else {
    const from = 0.8 - a, to = from + 0.5;
    stops(fade === 'bottom' ? ctx.createLinearGradient(0, 0, 0, h) : fade === 'top' ? ctx.createLinearGradient(0, h, 0, 0)
      : fade === 'right' ? ctx.createLinearGradient(0, 0, w, 0) : ctx.createLinearGradient(w, 0, 0, 0), from, to);
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

/** Draw the visible photos onto a page that is `px` pixels per unit. */
export function drawPhotos(ctx: Ctx, shown: Shown[], art: Art, tints: Tints, px: number) {
  const w = art.w * px, h = art.h * px;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  const order = [...shown].sort((a, b) => Number(a.look.use === 'shape') - Number(b.look.use === 'shape'));
  for (const { bitmap, look, strokes } of order) {
    if (look.use === 'guide' || !look.strength) continue;
    const inside = look.use === 'shape';
    // Soft layers don't need every print pixel; cut-out edges do
    const k = inside ? 1 : Math.min(1, 4000 / Math.max(w, h));
    const source = tone(bitmap, look, tints, Math.max(1600, Math.max(w, h)));
    const r = photoRect(bitmap, look, w, h), open = [r.x > 1, r.y > 1, r.x + r.w < w - 1, r.y + r.h < h - 1];
    const simple = !inside && look.fade === 'none' && !strokes.length && !open.some(Boolean);
    ctx.globalAlpha = look.strength;
    ctx.globalCompositeOperation = op(look.blend);
    if (simple) { ctx.drawImage(source, r.x, r.y, r.w, r.h); continue; }

    const [layer, lctx] = sheet(w * k, h * k);
    lctx.imageSmoothingQuality = 'high';
    lctx.drawImage(source, r.x * k, r.y * k, r.w * k, r.h * k);
    if (strokes.length) {
      const m = 900 / Math.max(bitmap.width, bitmap.height), mw = bitmap.width * m;
      lctx.globalCompositeOperation = 'destination-in';
      lctx.drawImage(brushMask(mw, bitmap.height * m, strokes, mw), r.x * k, r.y * k, r.w * k, r.h * k);
      lctx.globalCompositeOperation = 'source-over';
    }
    softEdges(lctx, r, open, k);
    fadeOut(lctx, w * k, h * k, look);
    if (inside) {
      const [mask, mctx] = sheet(w, h);
      mctx.scale(px, px);
      eachSpot(mctx, art, (g) => fillSilhouette(mctx, g.shape, g.size));
      lctx.globalCompositeOperation = 'destination-in';
      lctx.drawImage(mask, 0, 0);
      mask.width = 0;
    }
    ctx.drawImage(layer, 0, 0, w, h);
    layer.width = 0;
  }
  ctx.restore();
}

function eachSpot(ctx: Ctx, art: Art, draw: (group: Art['groups'][number]) => void) {
  for (const group of art.groups) for (const { x, y, rot } of group.spots) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    draw(group);
    ctx.restore();
  }
}

/** What hides the line work: parts of the photo that stay in front, and the fade brush. */
export function lineMask(shown: Shown[], art: Art, tints: Tints, front: 'none' | 'dark' | 'light', amount: number, strokes: Stroke[]): HTMLCanvasElement | null {
  const page = shown.filter((s) => s.look.use === 'page');
  const inFront = front !== 'none' && page.length > 0;
  if (!inFront && !strokes.length) return null;
  const px = 1500 / Math.max(art.w, art.h), w = art.w * px, h = art.h * px;
  const mask = brushMask(w, h, strokes, Math.min(w, h));
  if (inFront) {
    const [photo, pctx] = sheet(w, h);
    drawPhotos(pctx, page, art, tints, px);
    const img = pctx.getImageData(0, 0, photo.width, photo.height), d = img.data, edge = front === 'dark' ? 15 + amount * 200 : 240 - amount * 200;
    for (let i = 0; i < d.length; i += 4) {
      const light = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
      const clear = Math.max(0, Math.min(1, 0.5 + ((front === 'dark' ? light - edge : edge - light) / 26)));
      // Faded photo areas can't cover anything
      d[i + 3] = 255 * (1 - (1 - clear) * (d[i + 3] / 255));
    }
    pctx.putImageData(img, 0, 0);
    const mctx = mask.getContext('2d')!;
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.globalCompositeOperation = 'destination-in';
    mctx.drawImage(photo, 0, 0);
  }
  return mask;
}

/** Border, title, date and signature, drawn over everything else. `ground` paints the bare background. */
export function finishing(ctx: Ctx, w: number, h: number, px: number, { border, borderSize, outside, title, date, sign }: Finish, { dark, paper }: Tints, ground: () => void) {
  const short = Math.min(w, h), size = short * (0.02 + borderSize * 0.1), words = [title.trim(), date].filter(Boolean).join('  ·  ');
  const signed = sign.length > 0, mat = border === 'paper' || border === 'dark';
  const foot = mat ? Math.max(size, words || signed ? short * 0.085 : 0) : size;
  ctx.save();
  ctx.setTransform(px, 0, 0, px, 0, 0);
  let ink = '';
  if (mat) {
    ctx.fillStyle = border === 'paper' ? '#f6f1e6' : '#15131a';
    ink = border === 'paper' ? '#2a2530' : '#e9e2d4';
    ctx.fillRect(0, 0, w, size); ctx.fillRect(0, h - foot, w, foot);
    ctx.fillRect(0, 0, size, h); ctx.fillRect(w - size, 0, size, h);
  }
  const shade = (x: number, y: number, bw: number, bh: number) => {
    const [, s] = sheet(8, 8);
    s.drawImage(ctx.canvas, x * px, y * px, bw * px, bh * px, 0, 0, 8, 8);
    const d = s.getImageData(0, 0, 8, 8).data;
    let light = 0;
    for (let i = 0; i < d.length; i += 4) light += rgbToLab(d[i], d[i + 1], d[i + 2])[0] / 64;
    return light > 0.6 ? dark : paper;
  };
  if (border === 'line') {
    const margin = { white: '#ffffff', paper: '#f6f1e6', dark: '#15131a' }[outside as string];
    if (outside !== 'art') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.rect(size, size, w - size * 2, h - size * 2);
      ctx.clip('evenodd');
      if (margin) { ctx.fillStyle = margin; ctx.fillRect(0, 0, w, h); } else ground();
      ctx.restore();
    }
    ctx.strokeStyle = margin ? (outside === 'dark' ? '#e9e2d4' : '#2a2530') : shade(size, size, w - size * 2, h - size * 2);
    ctx.lineWidth = short * 0.004;
    ctx.strokeRect(size, size, w - size * 2, h - size * 2);
  }
  const side = mat ? size + short * 0.01 : (border === 'line' ? size : 0) + short * 0.04;
  const base = mat ? h - foot / 2 : h - side - short * 0.018;
  if (words) {
    ctx.fillStyle = ink || shade(side, base - short * 0.03, w * 0.4, short * 0.05);
    ctx.textBaseline = 'middle';
    ctx.font = `italic ${short * 0.026}px Georgia, 'Times New Roman', serif`;
    ctx.fillText(words, side, base, w - side * 2 - (signed ? short * 0.24 : 0));
  }
  if (signed) {
    const xs = sign.flatMap((s) => s.filter((_, i) => !(i % 2))), ys = sign.flatMap((s) => s.filter((_, i) => i % 2));
    const x0 = Math.min(...xs), y0 = Math.min(...ys), sw = Math.max(0.02, Math.max(...xs) - x0), sh = Math.max(0.02, Math.max(...ys) - y0);
    const k = Math.min((short * 0.2) / sw, (short * (mat ? 0.055 : 0.075)) / sh), left = w - side - sw * k, top = base - (sh * k) / 2 - (mat ? 0 : short * 0.012);
    ctx.strokeStyle = ctx.fillStyle = ink || shade(left, top, sw * k, sh * k);
    ctx.lineWidth = short * 0.0034;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of sign) {
      const at = (i: number): [number, number] => [left + (s[i] - x0) * k, top + (s[i + 1] - y0) * k];
      ctx.beginPath();
      ctx.moveTo(...at(0));
      for (let i = 2; i < s.length - 2; i += 2) { const [a, b] = at(i), [c, d] = at(i + 2); ctx.quadraticCurveTo(a, b, (a + c) / 2, (b + d) / 2); }
      ctx.lineTo(...at(s.length - 2));
      ctx.stroke();
    }
  }
  ctx.restore();
}

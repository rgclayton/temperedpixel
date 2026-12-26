// Pure layout maths for the WebGL gallery (no DOM or GL, so it's unit tested).

export interface Rect { x: number; y: number; w: number; h: number }

/**
 * UV scale and offset that crop an image to fill a box, like `object-fit: cover`.
 * Sample with `uv * [sx, sy] + [ox, oy]`. `focus` is 0–1 from the top-left.
 */
export function cover(imageAr: number, boxAr: number, focus: [number, number] = [0.5, 0.5]): [number, number, number, number] {
  const sx = boxAr < imageAr ? boxAr / imageAr : 1;
  const sy = boxAr > imageAr ? imageAr / boxAr : 1;
  return [sx, sy, (1 - sx) * focus[0], (1 - sy) * focus[1]];
}

/** The largest rect with this aspect ratio that fits inside `area`, centred (`object-fit: contain`). */
export function contain(ar: number, area: Rect): Rect {
  const w = Math.min(area.w, area.h * ar);
  const h = w / ar;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}

export function lerpRect(a: Rect, b: Rect, t: number): Rect {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t };
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t), 4);
export const easeInOut = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2);
/** Positive modulo: mod(-1, 5) === 4 */
export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const inRect = (p: { x: number; y: number }, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

// ── Infinite wall ──────────────────────────────────────────────

export interface WallColumn {
  /** Left edge in the repeating pattern */
  x: number;
  /** Starting offset, so columns don't line up */
  offset: number;
  /** Height before the column repeats */
  period: number;
  items: { photo: number; y: number; h: number }[];
}

export interface Wall { columns: WallColumn[]; colW: number; gap: number; width: number }

/**
 * Columns of photos at their natural aspect ratios. Every column holds every photo in order,
 * starting about 40% further along than its neighbour, so the same photo is never side by side.
 * The pattern repeats in both directions.
 */
export function buildWall(ars: number[], colW: number, gap: number, cols = Math.max(4, Math.min(8, ars.length))): Wall {
  const n = ars.length;
  const shift = Math.max(1, Math.round(n * 0.4));
  const columns: WallColumn[] = [];
  for (let c = 0; c < cols; c++) {
    let y = 0;
    const items = [];
    for (let k = 0; k < n; k++) {
      const photo = (c * shift + k) % n;
      const h = colW / ars[photo];
      items.push({ photo, y, h });
      y += h + gap;
    }
    columns.push({ x: c * (colW + gap), offset: (c % 2) * colW * 0.6 + (c % 3) * colW * 0.15, period: y, items });
  }
  return { columns, colW, gap, width: cols * (colW + gap) };
}

export interface WallTile { photo: number; rect: Rect; key: string }

/** Tiles overlapping the view (plus `margin`) for a camera offset in CSS px. Keys stay stable as the camera moves. */
export function wallTiles(wall: Wall, cam: { x: number; y: number }, view: { w: number; h: number }, margin = 0): WallTile[] {
  const out: WallTile[] = [];
  wall.columns.forEach((col, c) => {
    const baseX = col.x + cam.x;
    const nx0 = Math.ceil((-margin - wall.colW - baseX) / wall.width);
    const nx1 = Math.floor((view.w + margin - baseX) / wall.width);
    for (let nx = nx0; nx <= nx1; nx++) {
      const x = baseX + nx * wall.width;
      col.items.forEach((it, i) => {
        const baseY = it.y + col.offset + cam.y;
        const ny0 = Math.ceil((-margin - it.h - baseY) / col.period);
        const ny1 = Math.floor((view.h + margin - baseY) / col.period);
        for (let ny = ny0; ny <= ny1; ny++) {
          out.push({ photo: it.photo, rect: { x, y: baseY + ny * col.period, w: wall.colW, h: it.h }, key: `${c},${nx},${i},${ny}` });
        }
      });
    }
  });
  return out;
}

// ── Lens bulge ────────────────────────────────────────────────
// The wall's vertex shader magnifies the centre: s' = s(1+k)/(1+k s²), where s is the distance
// from the centre in NDC divided by √2 (corners are 1). Picking needs the inverse.

export const bulge = (s: number, k: number) => (s * (1 + k)) / (1 + k * s * s);

export function unbulge(f: number, k: number): number {
  if (k === 0 || f === 0) return f;
  const disc = (1 + k) ** 2 - 4 * f * f * k;
  return (1 + k - Math.sqrt(Math.max(0, disc))) / (2 * f * k);
}

/** Where the bulge moves a flat point (CSS px); the inverse of unbulgePoint */
export function bulgePoint(p: { x: number; y: number }, view: { w: number; h: number }, k: number) {
  const nx = (p.x / view.w) * 2 - 1;
  const ny = (p.y / view.h) * 2 - 1;
  const s = Math.hypot(nx, ny) / Math.SQRT2;
  const scale = (1 + k) / (1 + k * s * s);
  return { x: ((nx * scale + 1) / 2) * view.w, y: ((ny * scale + 1) / 2) * view.h };
}

/** Undo the bulge for a point in CSS px, so it can be hit-tested against flat tile rects. */
export function unbulgePoint(p: { x: number; y: number }, view: { w: number; h: number }, k: number) {
  const nx = (p.x / view.w) * 2 - 1;
  const ny = (p.y / view.h) * 2 - 1;
  const s = Math.hypot(nx, ny) / Math.SQRT2;
  if (s === 0) return { ...p };
  const scale = unbulge(s, k) / s;
  return { x: ((nx * scale + 1) / 2) * view.w, y: ((ny * scale + 1) / 2) * view.h };
}

export interface MasonrySlot { col: number; row: number; span: number }

/**
 * Masonry for a CSS grid: each photo goes into the shortest column, in order. Rows are
 * 1/`unit` of a column wide; `span` includes `gap` rows of spacing under the photo.
 * Returned col and row are 1-based grid lines.
 */
export function masonry(ars: number[], cols: number, unit: number, gap: number): MasonrySlot[] {
  const heights = new Array(cols).fill(0);
  return ars.map((ar) => {
    const col = heights.indexOf(Math.min(...heights));
    const span = Math.round(unit / ar) + gap;
    const slot = { col: col + 1, row: heights[col] + 1, span };
    heights[col] += span;
    return slot;
  });
}

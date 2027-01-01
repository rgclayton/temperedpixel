import type { PhotoTraits } from './photo';
import { clamp, pick, range, type Rng } from './rng';

export const uses = { guide: 'Color and mood only', page: 'Background', shape: 'Inside the shapes' } as const;
export const blends = { normal: 'Normal', multiply: 'Multiply (ink)', screen: 'Screen (glow)', overlay: 'Overlay (punchy)', 'soft-light': 'Soft light' } as const;
export const tones = { original: 'Original colors', duo: 'Two colors from the mood', wash: 'Wash of mood colors', mono: 'Black and white' } as const;
export const fades = { none: 'No fade', bottom: 'Toward the bottom', top: 'Toward the top', left: 'Toward the left', right: 'Toward the right', edges: 'Toward the edges', center: 'Toward the center' } as const;
export const fronts = { none: 'Nothing', dark: 'Dark parts of the photo', light: 'Light parts of the photo' } as const;
export const borders = { none: 'No border', line: 'Thin line', paper: 'Paper mat', dark: 'Dark mat' } as const;
/** What's outside a thin line border */
export const outsides = { art: 'Art runs to the edge', white: 'White margin', paper: 'Warm paper margin', dark: 'Dark margin', ground: 'Background colors' } as const;
/** Ready-made ways to combine a photo with the line work */
export const styles = {
  over: 'Lines over the photo', inside: 'Photo inside the shapes', fade: 'Photo fades into color',
  front: 'Lines behind the subject', ink: 'Ink or glow on the photo', guide: 'Color and mood only',
} as const;

export type Blend = keyof typeof blends;
export type Tone = keyof typeof tones;
export type Fade = keyof typeof fades;
export type Style = keyof typeof styles;

export interface PhotoLook {
  use: keyof typeof uses;
  /** Offset from the middle of the page, as a share of its width and height */
  x: number;
  y: number;
  zoom: number;
  strength: number;
  blend: Blend;
  tone: Tone;
  fade: Fade;
  fadeAmount: number;
}
export interface LineLook { strength: number; blend: Blend; front: keyof typeof fronts; frontAmount: number }
/** Fade brush. Points are x, y pairs: shares of the photo, or of the page for lines. */
export interface Stroke { on: 'photo' | 'photo2' | 'lines'; back: boolean; size: number; pts: number[] }
/** What the warp brush can do */
export const warpKinds = { push: 'Stretch', right: 'Swirl right', left: 'Swirl left', drip: 'Drip', swell: 'Swell', pinch: 'Pinch', back: 'Put back' } as const;
/** Warp brush. Points are x, y pairs, as shares of the page; size is a share of its short side. */
export interface Warp { kind: keyof typeof warpKinds; size: number; pts: number[] }
export interface Finish {
  border: keyof typeof borders;
  borderSize: number;
  outside: keyof typeof outsides;
  title: string;
  date: string;
  /** Pen strokes as x, y pairs; x runs 0 to 1 and y uses the same scale */
  sign: number[][];
}
/** How hand-made it looks. At 0 lines are perfectly clean; past 1, up to 2, they look scratched into a plate. */
export interface Feel { hand: number; /** How far the ink colors slip apart, like a screen print */ misprint: number; /** Which way they slip, in degrees clockwise from right */ angle: number }
/** Where the eye should land. Things get quieter away from it. */
export interface Focus { /** Share of the page */ at: [number, number]; /** 0 is off */ amount: number; size: number }
export interface Mix { layers: [PhotoLook, PhotoLook]; lines: LineLook; strokes: Stroke[]; warps: Warp[]; finish: Finish; feel: Feel; focus: Focus }

export const MAX_STROKES = 200, MAX_POINTS = 600, MAX_WARPS = 60;
/** Most brushing, or warping, one piece can hold. Roughly how many times the brush covers the page: a few seconds of drawing. */
export const MAX_WORK = 800;
/** How much work some strokes are. Ignores the page's shape, so resizing a piece can't push it over. */
export const workOf = (strokes: (Stroke | Warp)[]): number => strokes.reduce((sum, s) => {
  const { size, pts } = s, warp = 'kind' in s;
  if (warp && s.kind === 'drip') return sum + 1;
  let steps = pts.length / 2;
  // Brushing and stretching fill in the gaps between points
  if (!warp || s.kind === 'push') for (let i = 2; i < pts.length; i += 2) steps += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) / (size * (warp ? 0.125 : 0.15));
  return sum + steps * (Math.min(size * size, 2) + 0.002);
}, 0);
/** The first strokes that fit in the limit */
function affordable<T extends Stroke | Warp>(strokes: T[]): T[] {
  let left = MAX_WORK;
  const end = strokes.findIndex((s) => (left -= workOf([s])) < 0);
  return end < 0 ? strokes : strokes.slice(0, end);
}
const plainPhoto: PhotoLook = { use: 'page', x: 0, y: 0, zoom: 1, strength: 1, blend: 'normal', tone: 'original', fade: 'none', fadeAmount: 0.5 };
const plainLines: LineLook = { strength: 1, blend: 'normal', front: 'none', frontAmount: 0.4 };

export const plainMix = (): Mix => ({
  layers: [{ ...plainPhoto, use: 'guide' }, { ...plainPhoto, fade: 'bottom', fadeAmount: 0.6 }],
  lines: { ...plainLines }, strokes: [], warps: [], finish: { border: 'none', borderSize: 0.4, outside: 'art', title: '', date: '', sign: [] },
  feel: { hand: 0, misprint: 0, angle: 35 }, focus: { at: [0.5, 0.5], amount: 0, size: 0.4 },
});

export interface StyleChange { photo: PhotoLook; lines: LineLook; look?: 'beads' | 'lines' | 'cut'; backdrop?: 'flow' | 'contour'; anchor: [number, number] }

/** Settings for a style, suited to the photo. Where the photo sits is left alone. */
export function styleFor(style: Style, now: PhotoLook, photo: PhotoTraits, r: Rng): StyleChange {
  const base = { ...plainPhoto, x: now.x, y: now.y, zoom: now.zoom };
  const middle: [number, number] = [0.5, 0.5];
  switch (style) {
    case 'guide': return { photo: { ...base, use: 'guide' }, lines: { ...plainLines }, anchor: middle };
    case 'inside': return { photo: { ...base, use: 'shape' }, lines: { ...plainLines }, look: 'lines', backdrop: pick(r, ['flow', 'contour']), anchor: middle };
    case 'fade': {
      const fade = pick(r, ['bottom', 'bottom', 'top', 'edges'] as const);
      return {
        photo: { ...base, fade, fadeAmount: range(r, 0.42, 0.58), tone: r() < 0.25 ? 'duo' : 'original' },
        lines: { ...plainLines }, look: 'beads', backdrop: 'flow', anchor: [0.5, fade === 'bottom' ? 0.66 : fade === 'top' ? 0.36 : 0.5],
      };
    }
    case 'front': return { photo: base, lines: { ...plainLines, front: photo.subject?.front ?? 'dark', frontAmount: photo.subject?.amount ?? clamp(0.18 + photo.light * 0.35, 0.2, 0.45) }, look: 'lines', backdrop: 'contour', anchor: [range(r, 0.4, 0.6), 0.36] };
    case 'ink': return {
      photo: { ...base, tone: pick(r, ['wash', 'wash', 'duo'] as const) },
      lines: { ...plainLines, blend: photo.light > 0.7 ? 'multiply' : 'screen' }, look: 'lines', backdrop: 'flow', anchor: middle,
    };
    default: return { photo: { ...base, tone: r() < 0.2 ? 'duo' : 'original' }, lines: { ...plainLines }, look: 'lines', backdrop: 'contour', anchor: middle };
  }
}

export function randomStyle(photo: PhotoTraits, r: Rng): Style {
  return pick(r, ['over', 'inside', 'fade', 'ink', 'over', ...((photo.subject?.split ?? 0) > 0.35 ? ['front', 'front'] : [])] as Style[]);
}

/** Read saved collage settings, falling back to plain ones. */
export function parseMix(raw: any): Mix {
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
  const one = <T extends object>(all: T, v: any, fallback: keyof T): keyof T => (typeof v === 'string' && Object.hasOwn(all, v) ? (v as keyof T) : fallback);
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const points = (v: unknown, lo: number, hi: number) => {
    const pts = list(v).slice(0, MAX_POINTS).map((n) => num(n, lo, hi, 0));
    return pts.length % 2 ? pts.slice(0, -1) : pts;
  };
  const plain = plainMix();
  const layers = plain.layers.map((d, i): PhotoLook => {
    const v = list(raw?.layers)[i] ?? {};
    return {
      use: one(uses, v.use, d.use), x: num(v.x, -3, 3, 0), y: num(v.y, -3, 3, 0), zoom: num(v.zoom, 0.2, 5, 1), strength: num(v.strength, 0, 1, 1),
      blend: one(blends, v.blend, d.blend), tone: one(tones, v.tone, d.tone), fade: one(fades, v.fade, d.fade), fadeAmount: num(v.fadeAmount, 0, 1, d.fadeAmount),
    };
  }) as Mix['layers'];
  const l = raw?.lines ?? {}, f = raw?.finish ?? {}, feel = raw?.feel ?? {}, focus = raw?.focus ?? {}, text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 80) : '');
  return {
    layers,
    lines: { strength: num(l.strength, 0, 1, 1), blend: one(blends, l.blend, 'normal'), front: one(fronts, l.front, 'none'), frontAmount: num(l.frontAmount, 0, 1, 0.4) },
    strokes: affordable(list(raw?.strokes).slice(0, MAX_STROKES)
      .filter((s) => ['photo', 'photo2', 'lines'].includes(s?.on))
      .map((s): Stroke => ({ on: s.on, back: s.back === true, size: num(s.size, 0.001, 3, 0.1), pts: points(s.pts, -5, 5) }))
      .filter((s) => s.pts.length)),
    warps: affordable(list(raw?.warps).slice(0, MAX_WARPS)
      .filter((s) => typeof s?.kind === 'string' && Object.hasOwn(warpKinds, s.kind))
      .map((s): Warp => ({ kind: s.kind, size: num(s.size, 0.03, 1, 0.3), pts: points(s.pts, -1, 2) }))
      .filter((s) => s.pts.length)),
    finish: {
      border: one(borders, f.border, 'none'), borderSize: num(f.borderSize, 0, 1, 0.4), outside: one(outsides, f.outside, 'art'), title: text(f.title), date: text(f.date),
      sign: list(f.sign).slice(0, 60).map((s) => points(s, 0, 1)).filter((s) => s.length),
    },
    feel: { hand: num(feel.hand, 0, 2, 0), misprint: num(feel.misprint, 0, 1, 0), angle: num(feel.angle, 0, 360, 35) },
    focus: { at: [num(focus.at?.[0], 0, 1, 0.5), num(focus.at?.[1], 0, 1, 0.5)], amount: num(focus.amount, 0, 1, 0), size: num(focus.size, 0, 1, 0.4) },
  };
}

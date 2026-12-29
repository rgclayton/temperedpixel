import type { Core, Mesh, Program, Texture } from './gl-core';
import { cover, type Rect } from './layout';
import { FILL_FRAG, GLOW_VERT, GLOW_FRAG, FULL_VERT, PHOTO_FRAG, PHOTO_VERT, TRANSITION_FRAG } from './shaders';

/** One photo's URLs and shape, built server-side */
export interface GalleryItem {
  /** URL hash for a direct link, from the file name */
  id: string;
  alt: string;
  ar: number;
  thumb: string;
  grid: string;
  full: string;
  focus?: [number, number];
}

export type TransitionMode = 'temper' | 'heat' | 'liquid';
export type HoverMode = 'heat' | 'spotlight' | 'lens';

/** Live-tunable values; the lab sliders write to this */
export const tuning = {
  heat: 1,
  heatSize: 160,
  bend: 1,
  bulge: 1,
  transitionMs: 950,
  transition: 'temper' as TransitionMode,
  hover: 'spotlight' as HoverMode,
  tilt: 1.2,
  light: 0.6,
  dim: 0.5,
  /** Viewer backdrop */
  backdrop: 'glow' as 'flat' | 'glow',
  glow: 0.5,
  /** Viewer photo edge, % white */
  edge: 0,
  /** Viewer arrows: beside the photo (wide screens) or in a bar below it */
  controls: 'side' as 'side' | 'bottom',
};

export interface PhotoDraw {
  rect: Rect;
  focus?: [number, number];
  radius?: number;
  reveal?: number;
  heat?: number;
  mouse?: { x: number; y: number };
  temper?: number;
  rgb?: number;
  focusRing?: number;
  alpha?: number;
  bend?: number;
  bulge?: number;
  /** 0–1 hover amount for spotlight and lens */
  hover?: number;
  /** Cursor position in the tile, -1 to 1, eased */
  look?: { x: number; y: number };
  /** 0–1: how far this tile steps back for another one */
  dim?: number;
  /** Faint light edge, % white (viewer) */
  edge?: number;
}

export interface Renderer {
  /** Clear the canvas; call once per frame before drawing */
  begin(): void;
  photo(tex: Texture, d: PhotoDraw): void;
  fill(rgba: [number, number, number, number]): void;
  /** Scrim with a soft halo around `around` */
  backdrop(rgba: [number, number, number, number], around: Rect, glow: number): void;
  transition(a: Texture, ra: Rect, b: Texture, rb: Rect, prog: number, dir: number, mode: TransitionMode, time: number, radius?: number): void;
}

const MODES: Record<TransitionMode, number> = { temper: 0, heat: 1, liquid: 2 };
const HOVERS: Record<HoverMode, number> = { heat: 0, spotlight: 1, lens: 2 };
const MAX_TILT = Math.sin((7 * Math.PI) / 180);

export function createRenderer(core: Core): Renderer {
  const { gl, view } = core;
  const photoP = core.program(PHOTO_VERT, PHOTO_FRAG);
  const fillP = core.program(FULL_VERT, FILL_FRAG);
  const glowP = core.program(GLOW_VERT, GLOW_FRAG);
  const transP = core.program(FULL_VERT, TRANSITION_FRAG);
  const plane: Mesh = core.plane(16);
  const tri: Mesh = core.fullscreen();
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const bindTex = (p: Program, name: string, unit: number, tex: Texture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex.tex);
    gl.uniform1i(p.u(name), unit);
  };

  return {
    begin() {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },

    photo(tex, d) {
      const p = photoP;
      gl.useProgram(p.p);
      bindTex(p, 'uTex', 0, tex);
      const { x, y, w, h } = d.rect;
      const focus = d.focus ? [d.focus[0] / 100, d.focus[1] / 100] as [number, number] : undefined;
      gl.uniform4f(p.u('uRect'), x, y, w, h);
      gl.uniform4fv(p.u('uCover'), cover(tex.w / tex.h, w / h, focus));
      gl.uniform2f(p.u('uView'), view.w, view.h);
      gl.uniform2f(p.u('uTexSize'), tex.w, tex.h);
      gl.uniform1f(p.u('uDpr'), view.dpr);
      gl.uniform1f(p.u('uRadius'), d.radius ?? 0);
      gl.uniform1f(p.u('uReveal'), d.reveal ?? 1);
      gl.uniform1f(p.u('uHeat'), (d.heat ?? 0) * tuning.heat);
      gl.uniform1f(p.u('uHeatSize'), tuning.heatSize);
      gl.uniform2f(p.u('uMouse'), d.mouse?.x ?? -9999, d.mouse?.y ?? -9999);
      gl.uniform1f(p.u('uTemper'), d.temper ?? 0);
      gl.uniform1f(p.u('uRgb'), d.rgb ?? 0);
      gl.uniform1f(p.u('uFocus'), d.focusRing ?? 0);
      gl.uniform1f(p.u('uAlpha'), d.alpha ?? 1);
      gl.uniform1f(p.u('uBend'), d.bend ?? 0);
      gl.uniform1f(p.u('uBulge'), d.bulge ?? 0);
      const hover = d.hover ?? 0;
      const look = d.look ?? { x: 0, y: 0 };
      const spot = tuning.hover === 'spotlight';
      gl.uniform1i(p.u('uHoverMode'), HOVERS[tuning.hover]);
      gl.uniform1f(p.u('uHover'), hover);
      gl.uniform2f(p.u('uLook'), look.x, look.y);
      gl.uniform2f(p.u('uTilt'), spot ? look.x * MAX_TILT * tuning.tilt : 0, spot ? look.y * MAX_TILT * tuning.tilt : 0);
      gl.uniform1f(p.u('uLift'), spot ? 0.03 * hover : 0);
      gl.uniform1f(p.u('uLight'), tuning.light);
      gl.uniform1f(p.u('uDim'), spot ? (d.dim ?? 0) * tuning.dim : 0);
      gl.uniform1f(p.u('uEdge'), (d.edge ?? 0) / 100);
      core.draw(plane);
    },

    fill(rgba) {
      gl.useProgram(fillP.p);
      gl.uniform4fv(fillP.u('uColor'), rgba);
      core.draw(tri);
    },

    backdrop(rgba, around, glow) {
      gl.useProgram(glowP.p);
      gl.uniform4fv(glowP.u('uColor'), rgba);
      gl.uniform2f(glowP.u('uView'), view.w, view.h);
      gl.uniform4f(glowP.u('uRect'), around.x, around.y, around.w, around.h);
      gl.uniform1f(glowP.u('uGlow'), glow);
      core.draw(tri);
    },

    transition(a, ra, b, rb, prog, dir, mode, time, radius = 0) {
      const p = transP;
      gl.useProgram(p.p);
      bindTex(p, 'uA', 0, a);
      bindTex(p, 'uB', 1, b);
      gl.uniform2f(p.u('uSizeA'), a.w, a.h);
      gl.uniform2f(p.u('uSizeB'), b.w, b.h);
      gl.uniform4f(p.u('uRectA'), ra.x, ra.y, ra.w, ra.h);
      gl.uniform4f(p.u('uRectB'), rb.x, rb.y, rb.w, rb.h);
      gl.uniform2f(p.u('uView'), view.w, view.h);
      gl.uniform1f(p.u('uDpr'), view.dpr);
      gl.uniform1f(p.u('uRadius'), radius);
      gl.uniform1f(p.u('uProg'), prog);
      gl.uniform1f(p.u('uDir'), dir);
      gl.uniform1i(p.u('uMode'), MODES[mode]);
      gl.uniform1f(p.u('uTime'), time / 1000);
      gl.uniform1f(p.u('uEdge'), tuning.edge / 100);
      core.draw(tri);
    },
  };
}

/** WebGL is used unless motion is reduced, `?gl=0` is set, or WebGL2 is missing */
export function wantsGL(): boolean {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if (new URLSearchParams(location.search).get('gl') === '0') return false;
  return typeof WebGL2RenderingContext !== 'undefined';
}

/** Read the server-built item list from a data attribute */
export function readItems(el: HTMLElement): GalleryItem[] {
  return JSON.parse(el.dataset.items ?? '[]');
}

// Concept A: a real DOM grid (buttons + images) with a WebGL layer that redraws every tile.
// The canvas lives inside the grid wrapper so it scrolls with the page; it's taller than the
// viewport and only repositions when the view nears its edge, so scrolling never lags.

import { createCore } from './gl-core';
import { clamp, easeOut, type Rect } from './layout';
import { createRenderer, tuning, type GalleryItem } from './render';
import type { Viewer, ViewerHost } from './viewer';

export interface Concept {
  host: ViewerHost;
  destroy(): void;
  /** Photo nearest the middle of the view */
  centre?(): number | null;
  /** Briefly light photo i, to show where you landed */
  flash?(i: number): void;
}

const RADIUS = 6;
const REVEAL_MS = 900;
// Spare canvas above and below the grid for lifted, tilted tiles
const BLEED = 24;

export function createGrid(root: HTMLElement, items: GalleryItem[], viewer: Viewer, useGL: boolean): Concept {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-index]')];
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const wrap = canvas.parentElement!;
  let active: number | null = null;

  const host: ViewerHost = {
    getRect: (i) => {
      const b = buttons[i].getBoundingClientRect();
      return b.bottom < 0 || b.top > innerHeight ? null : { x: b.left, y: b.top, w: b.width, h: b.height };
    },
    focusTarget: (i) => buttons[i],
    setActive: (i) => {
      active = i;
      // The DOM image covers for the tile in plain mode
      buttons.forEach((b, j) => b.classList.toggle('is-active', j === i));
      core?.wake();
    },
    radius: RADIUS,
  };

  const onClick = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-index]');
    if (b) viewer.open(Number(b.dataset.index));
  };
  root.addEventListener('click', onClick);

  const core = useGL ? createCore(canvas, { onLost: () => root.classList.remove('is-gl') }) : null;
  if (!core) return { host, destroy: () => root.removeEventListener('click', onClick) };
  const r = createRenderer(core);
  root.classList.add('is-gl');

  const tiles = buttons.map(() => ({ url: '', revealAt: 0, heat: 0, lx: 0, ly: 0 }));
  let dim = 0;
  let hover = -1;
  let focus = -1;
  let flash = { i: -1, until: 0 };
  let mouse = { x: -9999, y: -9999 };
  let lastScroll = scrollY;
  let vel = 0;
  let canvasTop = -1;
  // Phone toolbars change innerHeight mid-scroll; sizing to the tallest view seen avoids
  // reallocating the canvas each time. Reset when the width changes (rotation).
  let tall = { w: innerWidth, h: innerHeight };
  // Touch scroll reports uneven steps, so smooth its velocity more before it bends tiles
  const velRate = matchMedia('(pointer: coarse)').matches ? 4 : 10;

  // Keep the canvas over the visible part of the grid, with spare above and below
  function place() {
    if (innerWidth !== tall.w) tall = { w: innerWidth, h: innerHeight };
    else tall.h = Math.max(tall.h, innerHeight);
    const w = wrap.getBoundingClientRect();
    const over = tall.h * 0.3;
    const h = Math.min(w.height, tall.h + over * 2);
    const want = clamp(-w.top - over, 0, Math.max(0, w.height - h));
    if (canvas.style.height !== `${h + BLEED * 2}px`) canvas.style.height = `${h + BLEED * 2}px`;
    if (canvasTop < 0 || Math.abs(want - canvasTop) > over * 0.6 || want === 0 || want === w.height - h) {
      if (want !== canvasTop) { canvasTop = want; canvas.style.top = `${want - BLEED}px`; }
    }
  }

  core.loop((now, dt) => {
    place();
    const c = canvas.getBoundingClientRect();
    const v = (scrollY - lastScroll) / Math.max(dt, 1 / 120);
    lastScroll = scrollY;
    vel += (v - vel) * Math.min(1, dt * velRate);
    if (Math.abs(vel) < 2) vel = 0;
    const bend = clamp(-vel * 0.012, -36, 36) * tuning.bend;
    const rgb = clamp(vel * 0.0025, -5, 5) * tuning.bend;
    const m = { x: mouse.x - c.left, y: mouse.y - c.top };

    r.begin();
    const flashing = now < flash.until ? flash.i : -1;
    let busy = vel !== 0 || flashing >= 0;
    const lit = hover >= 0 ? hover : focus >= 0 ? focus : flashing;
    const ease = (from: number, to: number, rate: number) => {
      if (Math.abs(to - from) < 0.002) return to;
      busy = true;
      return from + (to - from) * Math.min(1, dt * rate);
    };
    dim = ease(dim, lit >= 0 && lit !== active ? 1 : 0, 6);

    // The lit tile draws last so its lift and tilt sit above the others
    const order = buttons.map((_, i) => i);
    if (lit >= 0) order.push(...order.splice(lit, 1));
    order.forEach((i) => {
      const b = buttons[i];
      const t = tiles[i];
      const br = b.getBoundingClientRect();
      const on = i === hover || i === focus || i === flashing;
      t.heat = ease(t.heat, on ? 1 : 0, 6);
      const look = i === hover
        ? { x: clamp((mouse.x - br.left) / br.width * 2 - 1, -1, 1), y: clamp((mouse.y - br.top) / br.height * 2 - 1, -1, 1) }
        : { x: 0, y: 0 };
      t.lx = ease(t.lx, look.x, 8);
      t.ly = ease(t.ly, look.y, 8);
      // The viewer draws the active tile, so hide its plain image too
      if (i === active) b.classList.add('is-drawn');

      const rect: Rect = { x: br.left - c.left, y: br.top - c.top, w: br.width, h: br.height };
      if (rect.y > c.height + innerHeight || rect.y + rect.h < -innerHeight) return;
      if (!t.url) t.url = br.width * core.view.dpr > 360 ? items[i].grid : items[i].thumb;
      const tex = core.peek(t.url);
      if (!tex) {
        core.texture(t.url).catch(() => b.classList.add('is-plain'));
        return;
      }
      if (i === active) {
        // When the viewer hands it back, show it as-is rather than replaying the first-load reveal
        t.revealAt ||= -REVEAL_MS;
        return;
      }
      if (rect.y > c.height || rect.y + rect.h < 0) return;
      if (!t.revealAt) {
        // A plain image already on screen is swapped for WebGL without the reveal, so it doesn't blink
        const img = b.querySelector('img');
        t.revealAt = img?.complete && img.naturalWidth ? -REVEAL_MS : now + Math.min(i % 4, 3) * 90;
        b.classList.add('is-drawn');
      }
      const reveal = easeOut((now - t.revealAt) / REVEAL_MS);
      if (reveal < 1) busy = true;
      r.photo(tex, {
        rect,
        focus: items[i].focus,
        radius: RADIUS,
        reveal: Math.max(0, reveal),
        heat: t.heat,
        hover: t.heat,
        look: { x: t.lx, y: t.ly },
        dim: i === lit ? 0 : dim,
        // Keyboard focus without the mouse lights the centre
        mouse: (i === focus || i === flashing) && i !== hover ? { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 } : m,
        rgb,
        bend,
        focusRing: i === focus ? 1 : i === flashing ? t.heat : 0,
      });
    });
    return busy;
  });

  // Place before the frame, so the core sizes the buffer to the canvas it draws into
  const onScroll = () => { place(); core.wake(); };
  const onMove = (e: PointerEvent) => { mouse = { x: e.clientX, y: e.clientY }; if (hover >= 0) core.wake(); };
  const onOver = (e: PointerEvent) => {
    // Touch has no hover; a tap would leave a tile stuck lit
    const b = e.pointerType === 'touch' ? null : (e.target as HTMLElement).closest<HTMLButtonElement>('[data-index]');
    hover = b ? Number(b.dataset.index) : -1;
    core.wake();
  };
  const onFocus = () => {
    const b = document.activeElement?.closest?.('[data-index]') as HTMLElement | null;
    focus = b && root.contains(b) && b.matches(':focus-visible') ? Number(b.dataset.index) : -1;
    core.wake();
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  addEventListener('pointermove', onMove, { passive: true });
  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerleave', onOver);
  root.addEventListener('focusin', onFocus);
  const onBlur = () => requestAnimationFrame(onFocus);
  root.addEventListener('focusout', onBlur);

  return {
    host,
    flash(i) { flash = { i, until: performance.now() + 1600 }; core.wake(); },
    destroy() {
      root.removeEventListener('click', onClick);
      removeEventListener('scroll', onScroll);
      removeEventListener('resize', onScroll);
      removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerleave', onOver);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('focusout', onBlur);
      root.classList.remove('is-gl');
      buttons.forEach((b) => b.classList.remove('is-active', 'is-plain', 'is-drawn'));
      core.destroy();
    },
  };
}

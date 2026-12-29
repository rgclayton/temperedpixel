// Concept C: one photo at a time on a stage, with WebGL transitions between them
// and a thumbnail strip below. Click the stage to open the full-screen viewer.

import { createCore } from './gl-core';
import { contain, easeInOut, clamp, mod, type Rect } from './layout';
import { createRenderer, tuning, type GalleryItem } from './render';
import type { Concept } from './grid';
import type { Viewer, ViewerHost } from './viewer';

const RADIUS = 8;
// Canvas spare around the stage so a lifted, tilted photo isn't clipped; matches .gc-canvas
const BLEED = 24;

export function createStrip(root: HTMLElement, items: GalleryItem[], viewer: Viewer, useGL: boolean): Concept {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const stage = root.querySelector<HTMLButtonElement>('[data-stage]')!;
  const img = root.querySelector<HTMLImageElement>('.gc-img')!;
  const count = root.querySelector<HTMLElement>('[data-count]')!;
  const thumbs = [...root.querySelectorAll<HTMLButtonElement>('[data-index]')];
  const strip = thumbs[0].closest('ul')!;
  let index = 0;
  let active: number | null = null;
  let anim: { t0: number; from: number; dir: number } | null = null;

  const core = useGL ? createCore(canvas, { onLost: () => root.classList.remove('is-gl') }) : null;
  const r = core && createRenderer(core);
  if (core) root.classList.add('is-gl');

  const area = (i: number): Rect => contain(items[i].ar, {
    x: BLEED, y: BLEED, w: (core?.view.w ?? 1) - BLEED * 2, h: (core?.view.h ?? 1) - BLEED * 2,
  });
  const urlFor = (i: number) => (area(i).w * (core?.view.dpr ?? 1) > 820 ? items[i].full : items[i].grid);

  const host: ViewerHost = {
    getRect(i) {
      if (i !== index) return null;
      const c = canvas.getBoundingClientRect();
      if (c.bottom < 0 || c.top > innerHeight) return null;
      const a = core ? area(i) : { x: 0, y: 0, w: c.width, h: c.height };
      return { x: a.x + c.left, y: a.y + c.top, w: a.w, h: a.h };
    },
    focusTarget: () => stage,
    setActive(i) {
      active = i;
      // The viewer may have moved on; follow it so closing lands on the right photo
      if (i != null && i !== index) go(i, 0, false);
      core?.wake();
    },
    radius: RADIUS,
  };

  function sync() {
    const n = items.length;
    count.textContent = `${String(index + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`;
    stage.setAttribute('aria-label', `Open photo ${index + 1} of ${n} full screen: ${items[index].alt}`);
    img.alt = '';
    thumbs.forEach((t, j) => t.toggleAttribute('aria-current', j === index));
    const t = thumbs[index];
    strip.scrollTo({ left: t.offsetLeft - (strip.clientWidth - t.offsetWidth) / 2, behavior: 'smooth' });
  }

  function go(i: number, dir: number, animate = true) {
    const from = index;
    index = mod(i, items.length);
    if (index === from) return;
    sync();
    if (!core) {
      img.classList.add('is-swapping');
      setTimeout(() => { img.src = items[index].grid; img.classList.remove('is-swapping'); }, 200);
      return;
    }
    core.texture(urlFor(index)).catch(() => {});
    core.texture(items[mod(index + (dir || 1), items.length)].grid).catch(() => {});
    anim = animate ? { t0: performance.now(), from, dir: dir || Math.sign(index - from) } : null;
    core.wake();
  }

  // Hover over the photo itself (not the empty stage around it), or keyboard focus
  let mouse: { x: number; y: number } | null = null;
  let focused = false;
  const lit = { h: 0, lx: 0, ly: 0 };

  core?.loop((now, dt) => {
    r!.begin();
    if (active === index) return false;
    const tex = core.peek(urlFor(index)) ?? core.peek(items[index].grid);
    if (!tex) { core.texture(urlFor(index)).catch(() => {}); return false; }

    const a = area(index);
    const over = mouse && mouse.x >= a.x && mouse.x <= a.x + a.w && mouse.y >= a.y && mouse.y <= a.y + a.h;
    const on = !anim && (over || focused);
    const look = over && !anim
      ? { x: clamp((mouse!.x - a.x) / a.w * 2 - 1, -1, 1), y: clamp((mouse!.y - a.y) / a.h * 2 - 1, -1, 1) }
      : { x: 0, y: 0 };
    let busy = false;
    const ease = (from: number, to: number, rate: number) => {
      if (Math.abs(to - from) < 0.002) return to;
      busy = true;
      return from + (to - from) * Math.min(1, dt * rate);
    };
    lit.h = ease(lit.h, on ? 1 : 0, 6);
    lit.lx = ease(lit.lx, look.x, 8);
    lit.ly = ease(lit.ly, look.y, 8);

    if (anim) {
      const t = clamp((now - anim.t0) / tuning.transitionMs);
      const from = core.peek(urlFor(anim.from)) ?? core.peek(items[anim.from].grid);
      if (from) r!.transition(from, area(anim.from), tex, area(index), easeInOut(t), anim.dir, tuning.transition, now, RADIUS);
      else r!.photo(tex, { rect: area(index), radius: RADIUS });
      if (t >= 1) anim = null;
      return true;
    }
    r!.photo(tex, {
      rect: a,
      radius: RADIUS,
      heat: lit.h,
      hover: lit.h,
      look: { x: lit.lx, y: lit.ly },
      mouse: over ? mouse! : { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    });
    return busy;
  });

  const onMove = (e: PointerEvent) => {
    if (!core || e.pointerType === 'touch') return;
    const c = canvas.getBoundingClientRect();
    mouse = { x: e.clientX - c.left, y: e.clientY - c.top };
    core.wake();
  };
  const onLeave = () => { mouse = null; core?.wake(); };
  const onFocus = () => { focused = stage.matches(':focus-visible'); core?.wake(); };
  const onBlur = () => { focused = false; core?.wake(); };

  // Swipe on the stage steps; a tap opens the viewer
  let down: { x: number; y: number } | null = null;
  let swiped = false;
  const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; swiped = false; };
  const onUp = (e: PointerEvent) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { swiped = true; go(index + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); }
  };
  const onClick = (e: Event) => {
    const el = e.target as HTMLElement;
    const thumb = el.closest<HTMLButtonElement>('[data-index]');
    const stepBtn = el.closest<HTMLElement>('[data-step]');
    if (thumb) { const i = Number(thumb.dataset.index); go(i, Math.sign(i - index)); }
    else if (stepBtn) go(index + Number(stepBtn.dataset.step), Number(stepBtn.dataset.step));
    else if (el.closest('[data-stage]')) { if (!swiped) viewer.open(index); swiped = false; }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    if ((e.target as HTMLElement).matches('input, select, textarea')) return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    go(index + dir, dir);
    // Arrowing along the strip keeps focus with the current thumb
    if ((e.target as HTMLElement).closest('[data-index]')) thumbs[index].focus({ preventScroll: true });
  };

  if (!core) img.src = items[index].grid;
  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerleave', onLeave);
  stage.addEventListener('focus', onFocus);
  stage.addEventListener('blur', onBlur);
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  sync();

  return {
    host,
    destroy() {
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
      stage.removeEventListener('focus', onFocus);
      stage.removeEventListener('blur', onBlur);
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onKey);
      root.classList.remove('is-gl');
      core?.destroy();
    },
  };
}

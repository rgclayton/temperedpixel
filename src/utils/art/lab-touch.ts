import { clamp } from './rng';
import type { Lab } from './lab-state';

/** Smallest height of the pinned picture, in pixels */
const small = () => Math.max(200, screen.height * 0.24);

/** Height of the picture's frame once the page has scrolled past it */
export function pinnedHeight(stage: HTMLElement) {
  const easel = (stage.firstElementChild as HTMLElement).offsetHeight;
  return stage.offsetHeight - easel + Math.min(easel, small());
}

/** Keeps the picture in view on narrow screens, shrinking it as the settings scroll up. */
export function startPin({ $, signal }: Pick<Lab, '$' | 'signal'>) {
  const stage = $('[data-stage]'), easel = stage.firstElementChild as HTMLElement, bench = stage.closest<HTMLElement>('.bench')!;
  const narrow = matchMedia('(max-width: 899px) and (min-height: 500px)');
  let fit = 1, ticket = 0;
  function update() {
    ticket = 0;
    const pin = document.getElementById('site-nav')?.offsetHeight ?? 0, full = easel.getBoundingClientRect().height / fit;
    const shrink = narrow.matches && full ? clamp(pin - bench.getBoundingClientRect().top, 0, Math.max(0, full - small())) : 0;
    fit = full ? 1 - shrink / full : 1;
    stage.style.setProperty('--pin', `${pin}px`);
    stage.style.setProperty('--shrink', `${shrink}px`);
    easel.style.setProperty('--fit', String(fit));
  }
  const soon = () => { ticket ||= requestAnimationFrame(update); };
  addEventListener('scroll', soon, { passive: true, signal });
  addEventListener('resize', soon, { signal });
  const watch = new ResizeObserver(soon);
  watch.observe(easel);
  signal.addEventListener('abort', () => { watch.disconnect(); cancelAnimationFrame(ticket); });
  update();
}

/** Lets a finger drag a slider from anywhere on it, not only the dot. */
export function startSliders(root: HTMLElement, signal: AbortSignal) {
  let held: { el: HTMLInputElement; id: number; x: number; y: number; from: string; moving: boolean } | null = null;
  const set = (el: HTMLInputElement, value: string) => {
    if (el.value === value) return;
    const was = el.value;
    el.value = value;
    if (el.value !== was) el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  root.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLInputElement;
    if (e.pointerType === 'touch' && e.isPrimary && el.type === 'range') held = { el, id: e.pointerId, x: e.clientX, y: e.clientY, from: el.value, moving: false };
  }, { capture: true, signal });
  addEventListener('pointermove', (e) => {
    if (!held || e.pointerId !== held.id) return;
    const dx = Math.abs(e.clientX - held.x);
    if (!held.moving && (dx < 4 || dx < Math.abs(e.clientY - held.y))) return;
    held.moving = true;
    const { el } = held, r = el.getBoundingClientRect(), dot = 24, min = Number(el.min), max = Number(el.max);
    set(el, String(min + clamp((e.clientX - r.left - dot / 2) / (r.width - dot), 0, 1) * (max - min)));
  }, { signal });
  addEventListener('pointerup', (e) => { if (e.pointerId === held?.id) held = null; }, { signal });
  // The page took over the touch to scroll, so put the slider back
  addEventListener('pointercancel', (e) => {
    if (e.pointerId !== held?.id) return;
    const { el, from } = held;
    held = null;
    set(el, from);
  }, { signal });
}

/** Ignores a tap that was really the start or end of a scroll. */
export function startTaps(root: HTMLElement, signal: AbortSignal) {
  let touch: { x: number; y: number; slid: boolean } | null = null, scrolled = -Infinity;
  addEventListener('scroll', () => { scrolled = performance.now(); if (touch) touch.slid = true; }, { passive: true, signal });
  root.addEventListener('pointerdown', (e) => {
    touch = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, slid: performance.now() - scrolled < 120 } : null;
  }, { capture: true, signal });
  root.addEventListener('click', (e) => {
    // Keyboards and screen readers click without a press
    if (!touch || !e.detail) return;
    const slid = touch.slid || Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > 10;
    touch = null;
    if (!slid) return;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true, signal });
}

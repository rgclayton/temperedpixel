/** Pointer position over an element, 0..1 from the top-left. Keeps the last spot when the pointer leaves. */
export interface Pointer {
  x: number;
  y: number;
  over: boolean;
}

export function trackPointer(el: HTMLElement, signal: AbortSignal): Pointer {
  const p: Pointer = { x: 0.5, y: 0.5, over: false };
  const move = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    p.x = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
    p.y = Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1);
    p.over = true;
  };
  el.addEventListener('pointermove', move, { signal });
  el.addEventListener('pointerdown', move, { signal });
  el.addEventListener('pointerleave', () => (p.over = false), { signal });
  return p;
}

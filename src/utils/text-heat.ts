// Hero name letters warm toward temper colours near the cursor, then cool.
// Letters never move; "shimmer" adds a faint SVG heat-haze on hot letters.

export type TextHeatMode = 'off' | 'glow' | 'shimmer';

export interface TextHeat {
  setMode(mode: TextHeatMode): void;
  destroy(): void;
}

const RISE = 14;   // per second, heating up
const COOL = 1.6;  // per second, cooling down
const HOT = 0.25;  // shimmer starts above this heat

export function createTextHeat(name: HTMLElement, mode: TextHeatMode): TextHeat {
  const letters = [...name.querySelectorAll<HTMLElement>('.l')];
  const heat = letters.map(() => 0);
  const turb = name.parentElement?.querySelector<SVGFETurbulenceElement>('#name-haze feTurbulence');
  const disp = name.parentElement?.querySelector<SVGFEDisplacementMapElement>('#name-haze feDisplacementMap');
  const pointer = { x: -1e4, y: -1e4, active: false };
  let raf = 0;
  let last = 0;

  const onMove = (e: PointerEvent) => {
    if (mode === 'off') return;
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true;
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  };
  const onLeave = () => { pointer.active = false; };

  function tick(now: number) {
    raf = 0;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    let max = 0;
    letters.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const reach = r.height * 1.1;
      const d = Math.hypot(pointer.x - (r.left + r.width / 2), pointer.y - (r.top + r.height / 2)) / reach;
      const target = pointer.active ? Math.max(0, 1 - d) ** 2 : 0;
      heat[i] = target > heat[i]
        ? heat[i] + (target - heat[i]) * (1 - Math.exp(-dt * RISE))
        : Math.max(target, heat[i] - dt * COOL * (0.3 + heat[i]));
      const h = heat[i] < 0.005 ? 0 : heat[i];
      el.style.setProperty('--heat', h.toFixed(3));
      el.classList.toggle('hot', mode === 'shimmer' && h > HOT);
      max = Math.max(max, h);
    });
    if (mode === 'shimmer' && turb && disp) {
      turb.setAttribute('baseFrequency', `0.012 ${(0.06 + 0.012 * Math.sin(now / 160)).toFixed(4)}`);
      disp.setAttribute('scale', (max * 7).toFixed(2));
    }
    // Sleep once everything has cooled; the next pointermove wakes it
    if (max > 0) raf = requestAnimationFrame(tick);
  }

  addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);

  const reset = () => letters.forEach((el, i) => { heat[i] = 0; el.style.removeProperty('--heat'); el.classList.remove('hot'); });

  return {
    setMode(next) { mode = next; if (next === 'off') reset(); },
    destroy() {
      cancelAnimationFrame(raf);
      removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      reset();
    },
  };
}

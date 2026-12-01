// Shared runtime for the screenshot showcase: motion preference, the
// scroll-through pan and chapter tracking.

/** OS reduced motion, or the lab toolbar's forced override */
export function reducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
    || document.documentElement.hasAttribute('data-rm');
}

/** Calls fn when either reduced-motion source changes, until the signal aborts */
export function onMotionChange(fn: () => void, signal?: AbortSignal) {
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', fn, { signal });
  const mo = new MutationObserver(fn);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-rm'] });
  signal?.addEventListener('abort', () => mo.disconnect());
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface ScrollPan {
  /** 0 at stick, 1 at unstick */
  progress(): number;
  /** True while the sticky pan is active (false in the static fallback) */
  live(): boolean;
  /** Index of the last chapter whose point (y, % of image) has passed a reading line
   *  that slides from the frame's top to its bottom, so first and last chapters are always reachable */
  chapterAt(ys: number[]): number;
  /** Page scrollY that puts image point y (%) on the reading line */
  scrollYFor(y: number): number;
}

/**
 * Pans [data-pan-img] inside the sticky [data-pan-frame] of `track` by page
 * scroll. Track height is pure CSS (see ScrollShot); this only writes one
 * transform per frame, and only while the track is on screen.
 */
export function initScrollPan(track: HTMLElement, onProgress?: (p: number) => void): ScrollPan {
  const frame = track.querySelector<HTMLElement>('[data-pan-frame]')!;
  const img = track.querySelector<HTMLElement>('[data-pan-img]')!;
  let stickTop = 0;
  let isLive = false;
  let p = 0;
  let raf = 0;
  let visible = false;

  const measure = () => {
    const cs = getComputedStyle(frame);
    isLive = cs.position === 'sticky';
    stickTop = parseFloat(cs.top) || 0;
    track.toggleAttribute('data-live', isLive);
  };

  const travel = () => Math.max(0, img.offsetHeight - frame.clientHeight);
  const span = () => track.offsetHeight - frame.offsetHeight;

  const update = () => {
    raf = 0;
    if (!isLive) {
      img.style.transform = '';
      return;
    }
    const top = track.getBoundingClientRect().top;
    const s = span();
    p = s > 0 ? clamp((stickTop - top) / s, 0, 1) : 0;
    img.style.transform = `translate3d(0, ${(-p * travel()).toFixed(1)}px, 0)`;
    track.style.setProperty('--pan', p.toFixed(4));
    onProgress?.(p);
  };

  // Window listeners outlive a router swap, so they remove themselves once the track is gone
  const ac = new AbortController();
  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    schedule();
  });
  io.observe(track);
  ac.signal.addEventListener('abort', () => io.disconnect());
  const alive = () => track.isConnected || (ac.abort(), false);

  const schedule = () => {
    if (alive() && visible && !raf) raf = requestAnimationFrame(update);
  };
  const remeasure = () => {
    if (!alive()) return;
    measure();
    update();
  };

  const opts = { passive: true, signal: ac.signal };
  addEventListener('scroll', schedule, opts);
  addEventListener('resize', remeasure, opts);
  onMotionChange(remeasure, ac.signal);
  matchMedia('(max-height: 560px)').addEventListener('change', remeasure, { signal: ac.signal });
  measure();
  update();

  return {
    progress: () => p,
    live: () => isLive,
    chapterAt(ys) {
      // Reading line = p * (travel + frame height) = p * image height
      let best = 0;
      ys.forEach((y, i) => { if (y / 100 <= p + 0.001) best = i; });
      return best;
    },
    scrollYFor(y) {
      const target = travel() > 0 ? clamp(y / 100, 0, 1) : 0;
      const trackTop = track.getBoundingClientRect().top + scrollY;
      return trackTop - stickTop + target * span();
    },
  };
}

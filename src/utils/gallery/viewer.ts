import { createCore, type Core, type Texture } from './gl-core';
import { clamp, contain, easeInOut, inRect, lerpRect, mod, type Rect } from './layout';
import { createRenderer, tuning, type GalleryItem, type Renderer } from './render';

/** What the viewer needs from the gallery that opened it */
export interface ViewerHost {
  /** Where photo i sits on screen now (viewport px), or null if it isn't visible */
  getRect(i: number): Rect | null;
  /** Element to focus after closing */
  focusTarget(i: number): HTMLElement | null;
  /** Photo i is in the viewer, so the gallery should hide its copy (null = none) */
  setActive(i: number | null): void;
  /** Corner radius of the gallery's tiles */
  radius?: number;
}

export interface Viewer {
  /** fromLink: the URL already names this photo, so don't add a history entry */
  open(i: number, opts?: { fromLink?: boolean }): void;
  /** Index of the photo a URL hash links to, or -1 */
  indexFor(hash: string): number;
  setHost(host: ViewerHost): void;
  /** Prev/next cycle through the first n items (the grid shows only the featured ones) */
  setCount(n: number): void;
  /** Adds a control that leaves the viewer for a bigger view of the current photo (null = none) */
  setExplore(action: { label: string; run(i: number): void } | null): void;
  readonly isOpen: boolean;
  destroy(): void;
}

type Anim =
  | { kind: 'open' | 'close'; t0: number; tile: Rect | null }
  | { kind: 'nav'; t0: number; from: number; dir: number };

const OPEN_MS = 650;
/** Corner radius of the open photo; keep in step with .gv-img in GalleryViewer.astro */
const RADIUS = 10;
const sideQuery = matchMedia('(min-width: 768px) and (orientation: landscape)');
const SCRIM: [number, number, number] = [8 / 255, 8 / 255, 10 / 255];

export function createViewer(dialog: HTMLDialogElement, items: GalleryItem[], useGL: boolean): Viewer {
  let total = items.length;
  const canvas = dialog.querySelector<HTMLCanvasElement>('.gv-canvas')!;
  const img = dialog.querySelector<HTMLImageElement>('.gv-img')!;
  const live = dialog.querySelector<HTMLElement>('[data-gv-live]')!;
  const count = dialog.querySelector<HTMLElement>('[data-gv-count]')!;
  const exploreBtn = dialog.querySelector<HTMLButtonElement>('[data-gv-explore]')!;
  let explore: { label: string; run(i: number): void } | null = null;
  let host: ViewerHost | null = null;
  let index = 0;
  let anim: Anim | null = null;
  let core: Core | null = null;
  let r: Renderer | null = null;
  let gl = useGL;
  // Direct links: the open photo's id is the URL hash. Opening adds a history entry, so Back
  // closes the viewer. A viewer opened from a link replaces the hash instead, so closing never
  // leaves the page. Base.astro's __popGate lets these Back/Forward steps skip Astro's router.
  let pushed = false;
  let expectPop = false;
  const withHash = (id: string | null) => {
    const url = new URL(location.href);
    url.hash = id ?? '';
    return id ? url.href : url.href.replace(/#$/, '');
  };
  function clearLink() {
    if (pushed) { pushed = false; expectPop = true; history.back(); }
    else if (location.hash) history.replaceState(history.state, '', withHash(null));
  }
  // True when the step belongs to the viewer
  const onPop = (e: PopStateEvent): boolean => {
    if (expectPop) { expectPop = false; return true; }
    if (dialog.open && pushed) { pushed = false; close(true); return true; }
    if ((e.state as { gv?: boolean } | null)?.gv) {
      // Forward into a viewer entry
      const i = indexFor(location.hash);
      if (i >= 0 && i < total && !dialog.open) { open(i, { fromLink: true }); pushed = true; }
      return true;
    }
    return false;
  };
  const gate = window as Window & { __popGate?: (e: PopStateEvent) => boolean };
  gate.__popGate = onPop;
  function indexFor(hash: string) {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    return id ? items.findIndex((it) => it.id === id) : -1;
  }

  // Glow behind the photo; on prev/next it morphs to the new shape with the photo transition
  const halo = { rect: null as Rect | null, from: null as Rect | null, t0: -1 };

  // Same insets as .gv-figure; the dialog's size leaves out any page scrollbar
  const photoArea = (): Rect => {
    const vw = dialog.clientWidth || innerWidth;
    const vh = dialog.clientHeight || innerHeight;
    // Matches .gv-figure in GalleryViewer.astro
    if (tuning.controls === 'side' && sideQuery.matches) return { x: 96, y: 32, w: vw - 192, h: vh - 64 };
    const side = innerWidth >= 768 ? 72 : 24;
    return { x: side, y: 72, w: vw - side * 2, h: vh - 72 - 96 };
  };
  const photoRect = (i: number) => contain(items[i].ar, photoArea());
  const texFor = (i: number): Texture | undefined =>
    core?.peek(items[i].full) ?? core?.peek(items[i].grid) ?? core?.peek(items[i].thumb);

  function ensureGL() {
    if (!gl || core) return;
    core = createCore(canvas, { maxDpr: 2, onLost: () => { gl = false; dialog.classList.remove('is-gl'); core = null; r = null; } });
    if (!core) { gl = false; return; }
    r = createRenderer(core);
    core.loop(frame);
  }

  function announce() {
    const n = total;
    count.textContent = `${String(index + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`;
    live.textContent = `Photo ${index + 1} of ${n}: ${items[index].alt}`;
    img.alt = items[index].alt;
  }

  function load(i: number) {
    if (!core) return Promise.resolve();
    const it = items[i];
    const grid = core.texture(it.grid).catch(() => undefined);
    // The full size swaps in when it arrives
    grid.then(() => core?.texture(it.full).catch(() => undefined));
    // Neighbours, so prev/next start instantly
    for (const j of [mod(i + 1, total), mod(i - 1, total)]) core.texture(items[j].grid).catch(() => undefined);
    return grid;
  }

  function frame(now: number): boolean {
    if (!r || !dialog.open) return false;
    r.begin();
    const area = photoRect(index);
    const tex = texFor(index);
    const radius = host?.radius ?? 0;

    if (anim?.kind === 'open' || anim?.kind === 'close') {
      const raw = clamp((now - anim.t0) / OPEN_MS);
      const t = anim.kind === 'open' ? raw : 1 - raw;
      const e = easeInOut(t);
      const rect = anim.tile ? lerpRect(anim.tile, area, e) : lerpRect(scaled(area, 0.92), area, e);
      // Halo rides the morph; the scrim's alpha fades it
      halo.rect = rect; halo.t0 = -1;
      scrim(0.94 * e, rect);
      if (tex) {
        r.photo(tex, {
          rect,
          focus: anim.tile ? items[index].focus : undefined,
          radius: radius + (RADIUS - radius) * e,
          temper: raw,
          alpha: anim.tile ? 1 : e,
          edge: tuning.edge,
        });
      }
      if (raw >= 1) {
        if (anim.kind === 'close') { finishClose(); return false; }
        anim = null;
      }
      return true;
    }

    const busy = haloAt(area, now);
    scrim(0.94, halo.rect!);
    if (anim?.kind === 'nav') {
      const t = clamp((now - anim.t0) / tuning.transitionMs);
      const from = texFor(anim.from);
      if (from && tex) r.transition(from, photoRect(anim.from), tex, area, easeInOut(t), anim.dir, tuning.transition, now, RADIUS);
      else if (tex) r.photo(tex, { rect: area, radius: RADIUS, edge: tuning.edge });
      if (t >= 1) anim = null;
      return true;
    }
    if (tex) r.photo(tex, { rect: area, radius: RADIUS, edge: tuning.edge });
    return busy;
  }

  function haloAt(to: Rect, now: number): boolean {
    if (halo.t0 < 0 || !halo.from) { halo.rect = to; return false; }
    const t = clamp((now - halo.t0) / tuning.transitionMs);
    halo.rect = lerpRect(halo.from, to, easeInOut(t));
    if (t >= 1) { halo.t0 = -1; return false; }
    return true;
  }

  function scrim(alpha: number, around: Rect) {
    if (tuning.backdrop === 'glow') r!.backdrop([...SCRIM, alpha], around, tuning.glow);
    else r!.fill([...SCRIM, alpha]);
  }

  async function open(i: number, opts: { fromLink?: boolean } = {}) {
    if (dialog.open) return;
    index = mod(i, total);
    if (opts.fromLink) { pushed = false; history.replaceState(history.state, '', withHash(items[index].id)); }
    else { pushed = true; history.pushState({ ...history.state, gv: true }, '', withHash(items[index].id)); }
    ensureGL();
    dialog.classList.toggle('is-gl', gl);
    dialog.style.setProperty('--gv-glow', String(tuning.backdrop === 'glow' ? tuning.glow : 0));
    dialog.style.setProperty('--gv-edge', String(tuning.edge / 100));
    announce();
    if (!gl) img.src = items[index].full;
    dialog.classList.toggle('is-side', tuning.controls === 'side');
    dialog.showModal();
    if (!gl) return;
    // Hold at t=0 (clear scrim, photo over its tile) until the texture is ready
    const opening: Anim = { kind: 'open', t0: Infinity, tile: host?.getRect(index) ?? null };
    anim = opening;
    // Brief wait so the morph starts with a texture; the grid size is usually cached
    await Promise.race([load(index), new Promise((res) => setTimeout(res, 400))]);
    if (!dialog.open || anim !== opening) return;
    host?.setActive(index);
    opening.t0 = performance.now();
    core?.wake();
  }

  function step(dir: number) {
    const from = index;
    index = mod(index + dir, total);
    history.replaceState(history.state, '', withHash(items[index].id));
    announce();
    if (!gl) {
      img.classList.add('is-swapping');
      setTimeout(() => { img.src = items[index].full; img.classList.remove('is-swapping'); }, 200);
      return;
    }
    host?.setActive(index);
    load(index);
    // Morph from the halo's current shape, so quick clicks stay smooth
    halo.from = halo.rect ?? photoRect(from);
    halo.t0 = performance.now();
    anim = { kind: 'nav', t0: halo.t0, from, dir };
    core?.wake();
  }

  /** fromHistory: Back already removed the link */
  function close(fromHistory = false) {
    if (!dialog.open || anim?.kind === 'close') return;
    if (!fromHistory) clearLink();
    if (!gl) { finishClose(); return; }
    anim = { kind: 'close', t0: performance.now(), tile: host?.getRect(index) ?? null };
    core?.wake();
  }

  function finishClose() {
    host?.setActive(null);
    const done = () => {
      if (!dialog.open) return;
      anim = null;
      dialog.close();
      host?.focusTarget(index)?.focus({ preventScroll: true });
    };
    // Keep the last frame up until the grid has drawn the tile, or it blinks empty for a frame
    if (gl) requestAnimationFrame(done);
    else done();
  }

  const onClick = (e: Event) => {
    const t = (e.target as HTMLElement).closest('[data-gv-step]') as HTMLElement | null;
    if (t) step(Number(t.dataset.gvStep));
    else if ((e.target as HTMLElement).closest('.gv-close')) close();
    else if ((e.target as HTMLElement).closest('[data-gv-explore]') && explore) {
      // Straight out, no morph back to the tile: the next view takes over
      anim = null;
      clearLink();
      dialog.close();
      host?.setActive(null);
      explore.run(index);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
  };
  const onCancel = (e: Event) => { e.preventDefault(); close(); };

  // Swipe to step; a tap outside the photo closes
  let down: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    down = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else if (Math.hypot(dx, dy) < 8 && !inRect({ x: e.clientX, y: e.clientY }, photoRect(index))) close();
  };
  // Keep the page behind from scrolling
  const stopScroll = (e: Event) => e.preventDefault();
  const onResize = () => core?.wake();

  dialog.addEventListener('click', onClick);
  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('cancel', onCancel);
  dialog.addEventListener('pointerdown', onDown);
  dialog.addEventListener('pointerup', onUp);
  dialog.addEventListener('wheel', stopScroll, { passive: false });
  dialog.addEventListener('touchmove', stopScroll, { passive: false });
  addEventListener('resize', onResize);

  return {
    open,
    indexFor,
    setHost(h) { host = h; },
    setCount(n) { total = Math.min(Math.max(1, n), items.length); },
    setExplore(action) {
      explore = action;
      exploreBtn.hidden = !action;
      exploreBtn.textContent = action ? action.label : '';
    },
    get isOpen() { return dialog.open; },
    destroy() {
      if (dialog.open) dialog.close();
      exploreBtn.hidden = true;
      host?.setActive(null);
      dialog.removeEventListener('click', onClick);
      dialog.removeEventListener('keydown', onKey);
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
      dialog.removeEventListener('wheel', stopScroll);
      dialog.removeEventListener('touchmove', stopScroll);
      removeEventListener('resize', onResize);
      if (gate.__popGate === onPop) delete gate.__popGate;
      core?.destroy();
    },
  };
}

function scaled(r: Rect, s: number): Rect {
  return { x: r.x + (r.w * (1 - s)) / 2, y: r.y + (r.h * (1 - s)) / 2, w: r.w * s, h: r.h * s };
}

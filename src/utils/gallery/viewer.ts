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
  open(i: number): void;
  setHost(host: ViewerHost): void;
  readonly isOpen: boolean;
  destroy(): void;
}

type Anim =
  | { kind: 'open' | 'close'; t0: number; tile: Rect | null }
  | { kind: 'nav'; t0: number; from: number; dir: number };

const OPEN_MS = 650;
const SCRIM: [number, number, number] = [8 / 255, 8 / 255, 10 / 255];

export function createViewer(dialog: HTMLDialogElement, items: GalleryItem[], useGL: boolean): Viewer {
  const canvas = dialog.querySelector<HTMLCanvasElement>('.gv-canvas')!;
  const img = dialog.querySelector<HTMLImageElement>('.gv-img')!;
  const live = dialog.querySelector<HTMLElement>('[data-gv-live]')!;
  const count = dialog.querySelector<HTMLElement>('[data-gv-count]')!;
  let host: ViewerHost | null = null;
  let index = 0;
  let anim: Anim | null = null;
  let core: Core | null = null;
  let r: Renderer | null = null;
  let gl = useGL;

  // Same insets as .gv-figure; the dialog's size leaves out any page scrollbar
  const photoArea = (): Rect => {
    const vw = dialog.clientWidth || innerWidth;
    const vh = dialog.clientHeight || innerHeight;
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
    const n = items.length;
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
    for (const j of [mod(i + 1, items.length), mod(i - 1, items.length)]) core.texture(items[j].grid).catch(() => undefined);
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
      r.fill([...SCRIM, 0.94 * e]);
      if (tex) {
        const rect = anim.tile ? lerpRect(anim.tile, area, e) : lerpRect(scaled(area, 0.92), area, e);
        r.photo(tex, {
          rect,
          focus: anim.tile ? items[index].focus : undefined,
          radius: radius * (1 - e),
          temper: raw,
          alpha: anim.tile ? 1 : e,
          edge: e,
        });
      }
      if (raw >= 1) {
        if (anim.kind === 'close') { finishClose(); return false; }
        anim = null;
      }
      return true;
    }

    r.fill([...SCRIM, 0.94]);
    if (anim?.kind === 'nav') {
      const t = clamp((now - anim.t0) / tuning.transitionMs);
      const from = texFor(anim.from);
      if (from && tex) r.transition(from, photoRect(anim.from), tex, area, easeInOut(t), anim.dir, tuning.transition, now);
      else if (tex) r.photo(tex, { rect: area, edge: 1 });
      if (t >= 1) anim = null;
      return true;
    }
    if (tex) r.photo(tex, { rect: area, edge: 1 });
    return false;
  }

  async function open(i: number) {
    if (dialog.open) return;
    index = mod(i, items.length);
    ensureGL();
    dialog.classList.toggle('is-gl', gl);
    announce();
    if (!gl) img.src = items[index].full;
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
    index = mod(index + dir, items.length);
    announce();
    if (!gl) {
      img.classList.add('is-swapping');
      setTimeout(() => { img.src = items[index].full; img.classList.remove('is-swapping'); }, 200);
      return;
    }
    host?.setActive(index);
    load(index);
    anim = { kind: 'nav', t0: performance.now(), from, dir };
    core?.wake();
  }

  function close() {
    if (!dialog.open || anim?.kind === 'close') return;
    if (!gl) { finishClose(); return; }
    anim = { kind: 'close', t0: performance.now(), tile: host?.getRect(index) ?? null };
    core?.wake();
  }

  function finishClose() {
    anim = null;
    dialog.close();
    host?.setActive(null);
    host?.focusTarget(index)?.focus({ preventScroll: true });
  }

  const onClick = (e: Event) => {
    const t = (e.target as HTMLElement).closest('[data-gv-step]') as HTMLElement | null;
    if (t) step(Number(t.dataset.gvStep));
    else if ((e.target as HTMLElement).closest('.gv-close')) close();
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
    setHost(h) { host = h; },
    get isOpen() { return dialog.open; },
    destroy() {
      if (dialog.open) dialog.close();
      host?.setActive(null);
      dialog.removeEventListener('click', onClick);
      dialog.removeEventListener('keydown', onKey);
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
      dialog.removeEventListener('wheel', stopScroll);
      dialog.removeEventListener('touchmove', stopScroll);
      removeEventListener('resize', onResize);
      core?.destroy();
    },
  };
}

function scaled(r: Rect, s: number): Rect {
  return { x: r.x + (r.w * (1 - s)) / 2, y: r.y + (r.h * (1 - s)) / 2, w: r.w * s, h: r.h * s };
}

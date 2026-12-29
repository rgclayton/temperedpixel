// Concept B: an endless wall of photos. Drag to pan (with inertia); it drifts when idle.
// A lens bulge grows with speed. Hidden buttons give keyboard and screen-reader access:
// focusing one pans its photo to the centre.

import { createCore } from './gl-core';
import { buildWall, bulgePoint, easeOut, inRect, unbulgePoint, wallTiles, type Rect, type Wall, type WallTile } from './layout';
import { createRenderer, tuning, type GalleryItem } from './render';
import type { Concept } from './grid';
import type { Viewer, ViewerHost } from './viewer';

const RADIUS = 6;
const DRIFT = { x: -14, y: -6 };

export interface WallOptions {
  /** Photo to centre on the first frame */
  start?: number;
}

export function createWall(root: HTMLElement, items: GalleryItem[], viewer: Viewer, useGL: boolean, opts: WallOptions = {}): Concept {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-index]')];
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  let tiles: WallTile[] = [];
  let activeKey: string | null = null;
  let k = 0;

  const onClick = (e: Event) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-index]');
    if (b) viewer.open(Number(b.dataset.index));
  };
  root.addEventListener('click', onClick);

  const core = useGL ? createCore(canvas, { onLost: () => root.classList.remove('is-gl') }) : null;

  // The copy of photo i nearest the centre
  const nearest = (i: number) => {
    const cx = core!.view.w / 2, cy = core!.view.h / 2;
    let best: WallTile | null = null, bd = Infinity;
    for (const t of tiles) {
      if (t.photo !== i) continue;
      const d = Math.hypot(t.rect.x + t.rect.w / 2 - cx, t.rect.y + t.rect.h / 2 - cy);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  };

  const host: ViewerHost = {
    getRect(i) {
      const t = core && nearest(i);
      if (!t) return null;
      const c = canvas.getBoundingClientRect();
      const a = bulgePoint(t.rect, core.view, k);
      const b = bulgePoint({ x: t.rect.x + t.rect.w, y: t.rect.y + t.rect.h }, core.view, k);
      return { x: a.x + c.left, y: a.y + c.top, w: b.x - a.x, h: b.y - a.y };
    },
    focusTarget: (i) => buttons[i],
    setActive(i) {
      activeKey = i == null || !core ? null : nearest(i)?.key ?? null;
      core?.wake();
    },
    radius: RADIUS,
  };

  if (!core) return { host, destroy: () => root.removeEventListener('click', onClick) };
  const r = createRenderer(core);
  root.classList.add('is-gl');

  let wall: Wall | null = null;
  let colW = 0;
  const cam = { x: 0, y: 0 };
  const vel = { x: 0, y: 0 };
  let target: { x: number; y: number } | null = null;
  let drag: { x: number; y: number; t: number; moved: number; lockY: boolean } | null = null;
  let mouse = { x: -9999, y: -9999 };
  let focus = -1;
  const heat = new Map<string, number>();
  const seen = new Map<number, number>();

  core.loop((now, dt) => {
    const { w, h } = core.view;
    const cw = w < 640 ? 150 : 240;
    if (cw !== colW || !wall) {
      const first = !wall;
      colW = cw;
      wall = buildWall(items.map((it) => it.ar), colW, 16);
      // Column 0 holds every photo in order, so the start photo is always there
      const s = first && opts.start != null ? wall.columns[0].items.find((it) => it.photo === opts.start) : undefined;
      if (s) {
        cam.x = w / 2 - (wall.columns[0].x + colW / 2);
        cam.y = h / 2 - (s.y + wall.columns[0].offset + s.h / 2);
      }
    }

    const paused = viewer.isOpen;
    if (target) {
      const f = Math.min(1, dt * 6);
      cam.x += (target.x - cam.x) * f; cam.y += (target.y - cam.y) * f;
      if (Math.hypot(target.x - cam.x, target.y - cam.y) < 0.5) target = null;
    } else if (!drag) {
      cam.x += vel.x * dt; cam.y += vel.y * dt;
      const decay = Math.exp(-dt * 3.5);
      vel.x *= decay; vel.y *= decay;
      if (!paused && focus < 0) { cam.x += DRIFT.x * dt; cam.y += DRIFT.y * dt; }
    }

    const speed = Math.hypot(vel.x, vel.y);
    const wantK = (0.05 + Math.min(0.3, speed / 5000)) * tuning.bulge;
    k += (wantK - k) * Math.min(1, dt * 5);

    // Page scroll adds a little parallax
    const top = canvas.getBoundingClientRect().top;
    tiles = wallTiles(wall, { x: cam.x, y: cam.y + top * 0.25 }, { w, h }, colW * 0.5);
    const flat = unbulgePoint(mouse, core.view, k);
    const over = drag ? null : tiles.find((t) => inRect(flat, t.rect))?.key;
    const focusKey = focus >= 0 ? nearest(focus)?.key : null;

    r.begin();
    for (const t of tiles) {
      if (t.key === activeKey) continue;
      const it = items[t.photo];
      const url = colW * core.view.dpr > 360 ? it.grid : it.thumb;
      const tex = core.peek(url);
      if (!tex) { core.texture(url).catch(() => {}); continue; }
      if (!seen.has(t.photo)) seen.set(t.photo, now);
      const hv = heat.get(t.key) ?? 0;
      const want = t.key === over || t.key === focusKey ? 1 : 0;
      const next = hv + (want - hv) * Math.min(1, dt * 6);
      if (next < 0.01 && !want) heat.delete(t.key); else heat.set(t.key, next);
      r.photo(tex, {
        rect: t.rect as Rect,
        radius: RADIUS,
        reveal: easeOut((now - seen.get(t.photo)!) / 900),
        heat: next,
        mouse: flat,
        bulge: k,
        focusRing: t.key === focusKey ? 1 : 0,
      });
    }
    return !paused || target != null || speed > 1 || heat.size > 0;
  });

  // Pointer: drag to pan, a tap opens the photo under it
  const local = (e: PointerEvent) => {
    const c = canvas.getBoundingClientRect();
    return { x: e.clientX - c.left, y: e.clientY - c.top };
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = local(e);
    // Where the page scrolls vertically (touch-action: pan-y), a finger only pans the wall sideways
    const lockY = e.pointerType === 'touch' && getComputedStyle(canvas).touchAction.includes('pan-y');
    drag = { ...p, t: performance.now(), moved: 0, lockY };
    vel.x = vel.y = 0;
    target = null;
    canvas.setPointerCapture(e.pointerId);
    root.classList.add('is-dragging');
  };
  const onMove = (e: PointerEvent) => {
    mouse = local(e);
    if (drag) {
      const now = performance.now();
      const dx = mouse.x - drag.x, dy = drag.lockY ? 0 : mouse.y - drag.y;
      const dt = Math.max(1, now - drag.t) / 1000;
      cam.x += dx; cam.y += dy;
      vel.x = vel.x * 0.6 + (dx / dt) * 0.4;
      vel.y = vel.y * 0.6 + (dy / dt) * 0.4;
      drag = { ...drag, x: mouse.x, y: mouse.y, t: now, moved: drag.moved + Math.hypot(dx, dy) };
    }
    core.wake();
  };
  const onUp = (e: PointerEvent) => {
    if (!drag) return;
    const tap = drag.moved < 6;
    if (performance.now() - drag.t > 80) vel.x = vel.y = 0;
    drag = null;
    root.classList.remove('is-dragging');
    if (e.type === 'pointerup' && tap) {
      const flat = unbulgePoint(local(e), core.view, k);
      const t = tiles.find((t) => inRect(flat, t.rect));
      if (t) { vel.x = vel.y = 0; viewer.open(t.photo); }
    }
    core.wake();
  };
  const onLeave = () => { mouse = { x: -9999, y: -9999 }; core.wake(); };

  // Keyboard: pan the focused photo to the centre
  const onFocus = () => {
    const b = document.activeElement as HTMLElement | null;
    // Only keyboard focus pans; focus restored after a mouse close shouldn't move the wall
    focus = b && root.contains(b) && b.dataset.index && b.matches(':focus-visible') ? Number(b.dataset.index) : -1;
    if (focus >= 0 && !viewer.isOpen) {
      const t = nearest(focus);
      if (t) target = { x: cam.x + core.view.w / 2 - (t.rect.x + t.rect.w / 2), y: cam.y + core.view.h / 2 - (t.rect.y + t.rect.h / 2) };
    }
    core.wake();
  };
  const onBlur = () => requestAnimationFrame(onFocus);

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onLeave);
  root.addEventListener('focusin', onFocus);
  root.addEventListener('focusout', onBlur);

  return {
    host,
    centre() {
      if (!core) return null;
      let best: number | null = null, bd = Infinity;
      for (const t of tiles) {
        const d = Math.hypot(t.rect.x + t.rect.w / 2 - core.view.w / 2, t.rect.y + t.rect.h / 2 - core.view.h / 2);
        if (d < bd) { bd = d; best = t.photo; }
      }
      return best;
    },
    destroy() {
      root.removeEventListener('click', onClick);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('focusout', onBlur);
      root.classList.remove('is-gl', 'is-dragging');
      core.destroy();
    },
  };
}

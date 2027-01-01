import { photoRect, type Shown } from './compose';
import { MAX_POINTS, MAX_STROKES, MAX_WARPS, MAX_WORK, workOf, type Stroke, type Warp } from './layers';
import type { Move, Painter } from './paint';
import { growth, plan, toPieces, type Plan } from './plan';
import type { Piece, Recipe } from './recipe';
import { clamp } from './rng';
import { halfExtent, type ShapeId } from './silhouettes';

export type Tool = 'view' | 'shapes' | 'photo' | 'brush' | 'focus' | 'warp';
export interface Host {
  recipe: () => Recipe;
  /** The finished picture on screen, or null while one is being drawn */
  live: () => { plan: Plan; painter: Painter } | null;
  shown: (r: Recipe) => Shown[];
  /** Copy the painter's canvas to the screen */
  flip: () => void;
  /** Show a changed recipe while it's being dragged */
  draft: (r: Recipe) => void;
  /** Take a changed recipe and redraw */
  commit: (r: Recipe) => void;
  tool: () => Tool;
  layer: () => 0 | 1;
  brush: () => { on: Stroke['on']; back: boolean; size: number };
  warp: () => Pick<Warp, 'kind' | 'size'>;
  selected: () => number | null;
  select: (i: number | null) => void;
  /** The page itself was clicked, not a shape */
  empty: () => void;
  remove: () => void;
  say: (text: string) => void;
}

const MIN = 0.03, MAX = 1.4;
/** How far from a shape a finger can land and still pick it, in screen pixels */
const FINGER = 20;
export const coarse = () => matchMedia('(pointer: coarse)').matches;
/** Strength a new focal point starts with */
export const FOCUS = 0.7;

/** Move, resize and turn one shape. Distances are shares of the page; `turn` is in radians. */
export function movePiece(recipe: Recipe, i: number, { dx = 0, dy = 0, scale = 1, turn = 0 }): Recipe {
  const pieces = structuredClone(toPieces(recipe)), p = pieces[i];
  if (!p) return recipe;
  const k = clamp(p.size * scale, MIN, MAX) / p.size, cos = Math.cos(turn), sin = Math.sin(turn);
  p.at = [clamp(p.at[0] + dx, -0.5, 1.5), clamp(p.at[1] + dy, -0.5, 1.5)];
  p.size *= k;
  p.spots = p.spots.map(([x, y, rot]) => [(x * cos - y * sin) * k, (x * sin + y * cos) * k, rot + turn]);
  return { ...recipe, pieces };
}
export function changePiece(recipe: Recipe, i: number, change: Partial<Piece>): Recipe {
  return { ...recipe, pieces: toPieces(recipe).map((p, k) => (k === i ? { ...p, ...change } : p)) };
}

/** Put a shape in front of or behind all the others. Returns its new place in the list too. */
export function stackPiece(recipe: Recipe, i: number, front: boolean): { recipe: Recipe; at: number } {
  const pieces = structuredClone(toPieces(recipe)), [piece] = pieces.splice(i, 1);
  if (recipe.depth) piece.near = front ? 1 : 0;
  if (front) pieces.push(piece); else pieces.unshift(piece);
  return { recipe: { ...recipe, pieces }, at: front ? pieces.length - 1 : 0 };
}

/** Add a shape in the emptiest part of the page, on top of the others. */
export function addPiece(recipe: Recipe, shape: ShapeId): Recipe {
  const pieces = toPieces(recipe), { w, h, groups } = plan(recipe).art, short = Math.min(w, h);
  let at: [number, number] = [0.5, 0.5], room = -Infinity;
  for (let i = 0; i < 81; i++) {
    const x = 0.14 + (i % 9) * 0.09, y = 0.14 + Math.floor(i / 9) * 0.09;
    const gap = Math.min(...groups.flatMap((g) => g.spots.map((s) => Math.hypot(x * w - s.x, y * h - s.y) - g.size)));
    if (gap > room) { room = gap; at = [x, y]; }
  }
  const size = clamp(room / short, 0.09, 0.17) / growth(recipe.scale);
  return { ...recipe, pieces: [...pieces, { id: Math.max(...pieces.map((p) => p.id)) + 1, at, size, spots: [[0, 0, 0]], shape, ...(recipe.depth ? { near: 1 } : {}) }] };
}

/** Where a shape's handles go: its middle, half size and turn, in page units. */
function frameOf({ art }: Plan, recipe: Recipe, i: number) {
  const { shape, size, spots } = art.groups[i], piece = toPieces(recipe)[i];
  const x = piece.at[0] * art.w, y = piece.at[1] * art.h;
  if (spots.length === 1) { const [hw, hh] = halfExtent(shape, size); return { x, y, hw, hh, rot: spots[0].rot }; }
  const reach = Math.max(...spots.map((s) => Math.hypot(s.x - x, s.y - y))) + size;
  return { x, y, hw: reach, hh: reach, rot: 0 };
}

type Live = NonNullable<ReturnType<Host['live']>>;

export function startEditor(overlay: HTMLElement, host: Host, signal: AbortSignal) {
  const box = overlay.querySelector<HTMLElement>('[data-box]')!, ring = overlay.querySelector<HTMLElement>('[data-ring]')!, target = overlay.querySelector<HTMLElement>('[data-target]')!;
  let ticket = 0, stop: ((keep: boolean) => void) | null = null;
  /** On touch screens, scrolling away locks the selected shape until it's tapped again */
  let locked = false, boxOn: number | null = null, from = 0, dragged = false;
  const lock = (on: boolean) => { locked = on; from = scrollY; overlay.toggleAttribute('data-locked', on); };
  const soon = (draw: () => void) => { cancelAnimationFrame(ticket); ticket = requestAnimationFrame(() => { draw(); host.flip(); }); };

  function place(move: Partial<Move> = {}) {
    const now = host.live(), i = host.selected(), { at, amount } = host.recipe().focus;
    // Handles go where things show after melting and warping
    const seen = (x: number, y: number) => (now ? now.painter.landing(x, y) : [x, y]), page = now?.plan.art ?? { w: 1, h: 1 };
    const [tx, ty] = seen(at[0] * page.w, at[1] * page.h);
    target.hidden = host.tool() !== 'focus' || !amount;
    target.style.left = `${(tx / page.w) * 100}%`;
    target.style.top = `${(ty / page.h) * 100}%`;
    box.hidden = !now || i === null || host.tool() !== 'shapes' || !now.plan.art.groups[i];
    if (box.hidden) { boxOn = null; return; }
    if (boxOn !== i) { boxOn = i; lock(false); }
    const { art } = now!.plan, f = frameOf(now!.plan, host.recipe(), i!), s = move.scale ?? 1, [cx, cy] = seen(f.x + (move.dx ?? 0), f.y + (move.dy ?? 0));
    // Keep the handles reachable when a shape runs off the page
    const fit = Math.min(1, (Math.min(art.w, art.h) * 0.49) / (Math.max(f.hw, f.hh) * s));
    box.style.width = `${(f.hw * s * fit * 200) / art.w}%`;
    box.style.height = `${(f.hh * s * fit * 200) / art.h}%`;
    box.style.left = `${(cx * 100) / art.w}%`;
    box.style.top = `${(cy * 100) / art.h}%`;
    box.style.transform = `translate(-50%, -50%) rotate(${f.rot + (move.turn ?? 0)}rad)`;
  }

  /** The shape showing at a spot on the page, or for fingers, the closest one within reach */
  function hit({ plan: { art }, painter }: Live, px: number, py: number): number | null {
    const reach = coarse() ? (FINGER * art.w) / overlay.clientWidth : 0;
    const [x, y] = painter.source(px, py);
    let best: number | null = null, near: number | null = null, gap = reach;
    art.groups.forEach(({ shape, size, spots }, i) => {
      const [hw, hh] = halfExtent(shape, size);
      const inside = spots.some((s) => {
        const dx = x - s.x, dy = y - s.y, cos = Math.cos(-s.rot), sin = Math.sin(-s.rot);
        const off = Math.max(Math.abs(dx * cos - dy * sin) - hw, Math.abs(dx * sin + dy * cos) - hh);
        if (off < gap) { gap = off; near = i; }
        return off < 6;
      });
      if (inside && (best === null || size <= art.groups[best].size)) best = i;
    });
    return best ?? near;
  }

  /** The box is held at its smallest size, so it's bigger than the shape */
  function tight(now: Live, i: number): boolean {
    const { hw, hh } = frameOf(now.plan, host.recipe(), i), scale = overlay.clientWidth / now.plan.art.w;
    return Math.min(box.offsetWidth - 2 * hw * scale, box.offsetHeight - 2 * hh * scale) > 4;
  }

  const spot = (e: PointerEvent): [number, number] => {
    const r = overlay.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  function track(e: PointerEvent, move: (x: number, y: number) => void, done: (keep: boolean) => void) {
    stop?.(false);
    overlay.setPointerCapture(e.pointerId);
    const onMove = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      for (const step of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) move(...spot(step));
    };
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
    const end = (m: PointerEvent) => { if (m.pointerId === e.pointerId) finish(true); };
    const finish = stop = (keep) => {
      stop = null;
      overlay.removeEventListener('pointermove', onMove);
      for (const type of ends) overlay.removeEventListener(type, end);
      cancelAnimationFrame(ticket);
      done(keep);
    };
    overlay.addEventListener('pointermove', onMove);
    for (const type of ends) overlay.addEventListener(type, end);
  }

  function dragShape(e: PointerEvent, now: Live) {
    const { art } = now.plan, [sx, sy] = spot(e), grip = (e.target as HTMLElement).dataset.grip;
    const under = grip ? null : hit(now, sx * art.w, sy * art.h);
    // Inside the box, a small shape's empty edges still move it
    const held = host.selected(), boxed = !grip && held !== null && box.contains(e.target as Node);
    const i = grip || (boxed && (under === null || tight(now, held))) ? held : under;
    host.select(i);
    place();
    if (i === null) { host.empty(); return; }
    const f = frameOf(now.plan, host.recipe(), i), size = toPieces(host.recipe())[i].size;
    const away = (x: number, y: number) => [x * art.w - f.x, y * art.h - f.y], [ax, ay] = away(sx, sy);
    const change: Move = { about: [f.x, f.y], dx: 0, dy: 0, scale: 1, turn: 0 };
    const slip = e.pointerType === 'touch' ? (6 * art.w) / overlay.clientWidth : 4;
    let draw: ((m: Move) => void) | null = null;
    track(e, (x, y) => {
      if (!draw && Math.hypot((x - sx) * art.w, (y - sy) * art.h) < slip) return;
      const [bx, by] = away(x, y);
      if (grip === 'size') change.scale = clamp(size * (Math.hypot(bx, by) / Math.max(1, Math.hypot(ax, ay))), MIN, MAX) / size;
      else if (grip === 'turn') change.turn = Math.atan2(by, bx) - Math.atan2(ay, ax);
      else { change.dx = (x - sx) * art.w; change.dy = (y - sy) * art.h; }
      draw ??= now.painter.lift(i);
      place(change);
      soon(() => draw!(change));
    }, (keep) => {
      if (keep && draw) host.commit(movePiece(host.recipe(), i, { ...change, dx: change.dx / art.w, dy: change.dy / art.h }));
      // A tap picks the shape under it
      else if (keep && under !== null && under !== i) { host.select(under); place(); }
    });
  }

  function dragPhoto(e: PointerEvent, now: Live) {
    const [sx, sy] = spot(e), start = host.recipe(), at = host.layer(), { x: ox, y: oy } = start.layers[at];
    let next: Recipe | null = null;
    track(e, (x, y) => {
      next = structuredClone(start);
      next.layers[at].x = clamp(ox + x - sx, -3, 3);
      next.layers[at].y = clamp(oy + y - sy, -3, 3);
      const r = next;
      soon(() => now.painter.reframe(host.shown(r), r.strokes));
    }, (keep) => { if (keep && next) host.commit(next); });
  }

  function brush(e: PointerEvent, now: Live) {
    const { art } = now.plan, start = host.recipe(), { on, back, size } = host.brush(), short = Math.min(art.w, art.h);
    const left = MAX_WORK - workOf(start.strokes);
    if (start.strokes.length >= MAX_STROKES || left < 1) { host.say('That is the most brush strokes one piece can hold. Undo or clear some first.'); return; }
    const photo = on === 'lines' ? null : host.shown(start).find((s) => s.look === start.layers[on === 'photo' ? 0 : 1]);
    if (on !== 'lines' && !photo) { host.say("That photo isn't showing on the page, so there's nothing to fade."); return; }
    // Photo strokes stick to the photo, so they follow it when it moves
    const r = photo ? photoRect(photo.bitmap, photo.look, art.w, art.h) : { x: 0, y: 0, w: art.w, h: art.h };
    const point = (px: number, py: number) => { const [x, y] = now.painter.source(px * art.w, py * art.h); return [(x - r.x) / r.w, (y - r.y) / r.h].map((v) => Math.round(clamp(v, -5, 5) * 1e4) / 1e4); };
    const stroke: Stroke = { on, back, size: (size * short) / (photo ? r.w : short), pts: point(...spot(e)) };
    const next: Recipe = { ...start, strokes: [...start.strokes, stroke] };
    const draw = () => soon(() => now.painter.reframe(host.shown(next), next.strokes));
    let [lx, ly] = spot(e);
    draw();
    track(e, (x, y) => {
      if (Math.hypot((x - lx) * art.w, (y - ly) * art.h) < size * short * 0.12 || stroke.pts.length >= MAX_POINTS) return;
      stroke.pts.push(...point(x, y));
      if (workOf([stroke]) > left) { stroke.pts.length -= 2; return; }
      lx = x; ly = y;
      draw();
    }, (keep) => { if (keep) host.commit(next); });
  }

  function warp(e: PointerEvent, now: Live) {
    const { art } = now.plan, start = host.recipe(), { kind, size } = host.warp(), short = Math.min(art.w, art.h);
    const left = MAX_WORK - workOf(start.warps);
    if (start.warps.length >= MAX_WARPS || left < 1) { host.say('That is the most warping one piece can hold. Undo or clear some first.'); return; }
    const round = (v: number) => Math.round(clamp(v, -1, 2) * 1e4) / 1e4;
    let [lx, ly] = spot(e);
    const stroke: Warp = { kind, size, pts: [round(lx), round(ly)] }, next: Recipe = { ...start, warps: [...start.warps, stroke] };
    const add = () => {
      if (kind === 'drip') stroke.pts.splice(2, 2, round(lx), round(ly));
      else {
        const full = stroke.pts.length >= MAX_POINTS;
        if (!full) stroke.pts.push(round(lx), round(ly));
        if (full || workOf([stroke]) > left) { if (!full) stroke.pts.length -= 2; clearInterval(hold); return; }
      }
      soon(() => now.painter.rewarp(next.warps));
    };
    // Holding still keeps going, except for the ones that follow the pointer
    const hold = kind === 'push' || kind === 'drip' ? 0 : window.setInterval(add, 40);
    if (hold) add();
    track(e, (x, y) => {
      if (Math.hypot((x - lx) * art.w, (y - ly) * art.h) < size * short * (hold ? 0.12 : 0.04)) return;
      lx = x; ly = y;
      add();
    }, (keep) => { clearInterval(hold); if (keep && stroke.pts.length > 2) host.commit(next); });
  }

  function aim(e: PointerEvent, now: Live) {
    const start = host.recipe(), { w, h } = now.plan.art, source = now.painter.source;
    const to = (px: number, py: number): Recipe => { const [x, y] = source(px * w, py * h).map((v, i) => v / (i ? h : w)); return ({ ...start, focus: { ...start.focus, amount: start.focus.amount || FOCUS, at: [clamp(x, 0, 1), clamp(y, 0, 1)] } }); };
    host.draft(to(...spot(e)));
    track(e, (x, y) => host.draft(to(x, y)), () => {});
  }

  overlay.addEventListener('pointerdown', (e) => {
    const now = host.live(), tool = host.tool();
    dragged = false;
    if (!now || tool === 'view' || e.button || !e.isPrimary) return;
    // Off the selected shape, a finger scrolls the page or taps
    if (tool === 'shapes' && e.pointerType === 'touch' && (locked || !box.contains(e.target as Node))) return;
    dragged = true;
    // Stops the drag from selecting text on the page
    e.preventDefault();
    overlay.focus({ preventScroll: true });
    ({ shapes: dragShape, photo: dragPhoto, brush, focus: aim, warp })[tool](e, now);
  });
  // On touch screens the canvas scrolls the page until a shape is tapped
  overlay.addEventListener('click', (e) => {
    const now = host.live();
    const tool = host.tool();
    if (!now || dragged || (tool !== 'view' && !(tool === 'shapes' && coarse()))) return;
    const inBox = box.contains(e.target as Node);
    const [x, y] = spot(e as PointerEvent), i = hit(now, x * now.plan.art.w, y * now.plan.art.h) ?? (inBox ? host.selected() : null);
    if (i === null && tool === 'view') return;
    host.select(i);
    lock(false);
    place();
  });
  overlay.addEventListener('pointermove', (e) => {
    const now = host.live();
    const tool = host.tool();
    ring.hidden = (tool !== 'brush' && tool !== 'warp') || !now;
    if (ring.hidden) return;
    const [x, y] = spot(e), { art } = now!.plan;
    ring.style.width = `${((tool === 'warp' ? host.warp() : host.brush()).size * Math.min(art.w, art.h) * 100) / art.w}%`;
    ring.style.left = `${x * 100}%`;
    ring.style.top = `${y * 100}%`;
  });
  addEventListener('scroll', () => { if (!locked && !stop && coarse() && Math.abs(scrollY - from) > 40) lock(true); }, { passive: true, signal });
  overlay.addEventListener('pointerleave', () => { ring.hidden = true; });

  overlay.addEventListener('keydown', (e) => {
    const tool = host.tool(), r = host.recipe(), step = e.shiftKey ? 0.05 : 0.01;
    if ((tool !== 'shapes' && tool !== 'photo' && tool !== 'focus') || e.metaKey || e.ctrlKey || e.altKey) return;
    const [dx, dy] = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key] ?? [0, 0];
    const scale = e.key === '+' || e.key === '=' ? 1.05 : e.key === '-' || e.key === '_' ? 1 / 1.05 : 1;
    const turn = tool === 'shapes' ? (e.key === ']' ? 0.0873 : e.key === '[' ? -0.0873 : 0) : 0;
    if (e.key === 'Escape') { host.select(null); place(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && tool === 'shapes') { e.preventDefault(); host.remove(); return; }
    if (!dx && !dy && scale === 1 && !turn) return;
    e.preventDefault();
    if (tool === 'focus') {
      const { at, amount, size } = r.focus;
      if (amount) host.commit({ ...r, focus: { amount, size: clamp(size + Math.log(scale), 0, 1), at: [clamp(at[0] + dx, 0, 1), clamp(at[1] + dy, 0, 1)] } });
      return;
    }
    if (tool === 'photo') {
      const next = structuredClone(r), look = next.layers[host.layer()];
      look.x = clamp(look.x + dx, -3, 3); look.y = clamp(look.y + dy, -3, 3); look.zoom = clamp(look.zoom * scale, 0.2, 5);
      host.commit(next);
      return;
    }
    if (host.selected() === null) host.select(0);
    host.commit(movePiece(r, host.selected()!, { dx, dy, scale, turn }));
  });

  return {
    place,
    busy: () => stop !== null,
    /** Drop whatever is being dragged or painted. Returns whether anything was. */
    cancel() { const busy = stop !== null; stop?.(false); return busy; },
  };
}

import { photoRect } from './compose';
import { coarse, FOCUS, startEditor, type Tool } from './edit';
import { startGuide } from './lab-guide';
import { startPhotos } from './lab-photos';
import { startPiece } from './lab-piece';
import { startSaving } from './lab-save';
import { startShapes } from './lab-shapes';
import { startSign } from './lab-sign';
import { allowed, BATCH, frame, keyOf, list, photosFor, shownFor, toggle, type Lab, type Pair, type Showing } from './lab-state';
import { startTabs } from './lab-tabs';
import { startPin, startSliders, startTaps } from './lab-touch';
import { startVary } from './lab-vary';
import type { Stroke, Warp } from './layers';
import { makeMarks, type Marks } from './marks';
import { moods, moodForPhoto, type MoodId } from './moods';
import { isSvg } from './own';
import { createPainter, type Painter } from './paint';
import { patternIds } from './patterns';
import { describePhoto } from './photo';
import { backgroundOf, middleOf, plan, type Plan } from './plan';
import { DPI, firstRecipe, fitSize, keepGround, layouts, looks, paletteFor, reroll, type Locks, type Recipe, type Wishes } from './recipe';
import { silhouettes } from './silhouettes';

interface State { id: number; recipe: Recipe; photos: Pair; mood: Wishes['mood'] }
interface Kept extends State { thumb: string }

const BUILD_MS = 2600;
const MAX_KEPT = 12;
const MAX_UNDO = 60;
const PREVIEW_EDGE = 1600;
/** The same on phones and tablets while a slider moves */
const DRAFT_EDGE = 800;
/** Drafts slower than this wait for the slider to pause, so it doesn't stick (ms) */
const SLOW = 250;

/** Runs the page. Returns a function that stops everything when the visitor leaves. */
export function startLab(root: HTMLElement): () => void {
  const gone = new AbortController(), { signal } = gone;
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const all = <T extends HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = $<HTMLCanvasElement>('[data-canvas]');
  const status = $('[data-status]');
  const buildBtn = $<HTMLButtonElement>('[data-build]');
  const photoNote = $('[data-photo-note]');
  const lookSel = $<HTMLSelectElement>('[data-look]');
  const layoutSel = $<HTMLSelectElement>('[data-layout]');
  const backdropSel = $<HTMLSelectElement>('[data-backdrop]');
  const sourceSel = $<HTMLSelectElement>('[data-source]');
  const moodSel = $<HTMLSelectElement>('[data-mood]');
  const formatSel = $<HTMLSelectElement>('[data-format]');
  const fillSel = $<HTMLSelectElement>('[data-fill]');
  const insideSel = $<HTMLSelectElement>('[data-inside]');
  const styleSel = $<HTMLSelectElement>('[data-style]');
  const strip = $('[data-kept]');
  const undoBtn = $<HTMLButtonElement>('[data-undo]');

  const turns: Lab['turns'] = { photo: [0, 0], recipe: 0 };
  const lab: Lab = {
    $, all, signal, turns,
    recipe: firstRecipe(), photos: [null, null], layer: 0, tool: matchMedia('(pointer: fine)').matches ? 'shapes' : 'view', selected: null,
    pool: { shapes: [], patterns: [] }, mine: [],
    say, sync: syncControls, openTab: (id) => tabs.openTab(id), show, tweak, accept, preview, recolor, surprise, dropLoads, locks, setKeep, wishes, anything, calm,
  };
  type Drawn = { plan: Plan; painter: Painter; canvas: HTMLCanvasElement };
  let live: Drawn | null = null;
  /** The last finished picture, kept while the next one is drawn */
  let drawn: Drawn | null = null;
  let past: State[] = [];
  let last: State | null = null;
  let changedAt = 0;
  /** Set by a press, so the next change undoes on its own */
  let pressed = false;
  let kept: Kept[] = [];
  let current: Kept | null = null;
  let pieceCount = 0;
  /** A new piece that isn't in the strip yet */
  let fresh: number | null = null;
  let run = 0;
  let pending = 0;
  let building = false;
  let stopRequested = false;
  let drafting = false;
  let stale = false;
  /** When the last slider change came in, and how long the last draft took */
  let changed = 0, took = 0;
  let cached: { key: string; marks: Marks } | null = null;

  function say(text: string) { status.textContent = text; }
  function locks(): Locks {
    const on = (id: string) => $(`[data-lock="${id}"]`).getAttribute('aria-pressed') === 'true';
    return { layout: on('layout'), color: on('color'), shapes: on('shapes'), ground: on('ground') };
  }
  function wishes(): Wishes { return { look: lookSel.value as Wishes['look'], layout: layoutSel.value as Wishes['layout'], mood: moodSel.value as Wishes['mood'], style: styleSel.value as Wishes['style'], ...lab.pool }; }
  function calm() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function dropLoads() { turns.photo[0]++; turns.photo[1]++; turns.recipe++; }
  function accept(next: Recipe) { lab.recipe = next; tweak(); }

  const describe = (r: Recipe) => `${moods[r.mood].label} ${silhouettes[plan(r).art.groups[0].shape].label.toLowerCase()}, ${looks[r.look].toLowerCase()}, ${layouts[r.layout].toLowerCase()}`;

  /* ---------- Drawing ---------- */

  async function marksFor(p: Plan, live: () => boolean) {
    const key = keyOf(p);
    if (cached?.key === key) return cached.marks;
    let last = performance.now();
    const marks = await makeMarks(p.art, async () => {
      if (performance.now() - last > 30) { await frame(); last = performance.now(); }
      return live();
    });
    if (marks && live()) cached = { key, marks };
    return marks;
  }
  async function show(how: Showing = {}): Promise<boolean> {
    const id = ++run;
    try { return await render(id, how); } catch (e) {
      console.error(e);
      if (id === run) { idle(); say("That piece couldn't be drawn. Undo goes back to the last one."); }
      return false;
    }
  }
  function idle() { building = false; buildBtn.textContent = 'Replay build'; }

  async function render(id: number, { animate = false, keep = false, draft = false }: Showing): Promise<boolean> {
    clearTimeout(pending);
    if (keep) { editor.cancel(); fresh = ++pieceCount; }
    // The page can change while this draws, so work from copies
    const now: State = { id: fresh ?? current?.id ?? (fresh = ++pieceCount), recipe: structuredClone(lab.recipe), photos: [...lab.photos], mood: wishes().mood }, { recipe: art } = now;
    if (!draft) log(now, keep);
    building = false;
    // Drafts leave the selection box up while the next picture is on its way
    if (!draft) live = null;
    const piece = plan(art), { w, h } = piece.art;
    const px = (draft && matchMedia('(pointer: coarse)').matches ? DRAFT_EDGE : PREVIEW_EDGE) / Math.max(w, h), width = Math.round(w * px), height = Math.round(h * px);
    const marks = await marksFor(piece, () => id === run);
    if (!marks || id !== run) return false;
    animate &&= !calm();
    building = animate;
    stopRequested = false;
    buildBtn.textContent = animate ? 'Stop here' : 'Replay build';

    // Tweaks draw off-screen and swap in, so the picture never flashes
    const target = animate ? canvas : document.createElement('canvas');
    target.width = width; target.height = height;
    const painter = createPainter(target.getContext('2d')!, piece, marks, px, photosFor(art, now.photos));
    const goal = Math.round(painter.total * art.stop);
    for (const el of [canvas, canvas.parentElement!]) el.style.setProperty('--ratio', String(w / h));

    let done = 0;
    const start = performance.now();
    while (done < goal) {
      const t = animate ? Math.min(1, (performance.now() - start) / BUILD_MS) : 1;
      const to = animate ? Math.max(done + 1, Math.round(goal * t)) : goal;
      const until = performance.now() + (animate ? 14 : 40);
      while (done < Math.min(to, goal) && performance.now() < until) { const end = Math.min(to, goal, done + BATCH); painter.draw(done, end); done = end; }
      if (animate) painter.refresh();
      if (stopRequested) break;
      if (done < goal) await frame();
      if (id !== run) { painter.free(); return false; }
    }
    if (stopRequested) lab.recipe.stop = art.stop = done / painter.total;
    painter.finish();
    if (target !== canvas) {
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d')!.drawImage(target, 0, 0);
    }
    idle();
    // Phones run out of canvas memory if old pictures wait to be cleaned up
    if (drawn && !editor.busy()) { drawn.painter.free(); if (drawn.canvas !== canvas) drawn.canvas.width = 0; }
    live = drawn = { plan: piece, painter, canvas: target };
    if (lab.selected !== null && lab.selected >= piece.art.groups.length) lab.selected = null;
    editor.place();
    canvas.setAttribute('aria-label', `Generated art: ${describe(art)}, ${art.width} by ${art.height} inches`);
    if (!draft) remember(now);
    return true;
  }

  function remember(now: State) {
    const small = document.createElement('canvas');
    const k = 160 / Math.max(canvas.width, canvas.height);
    small.width = Math.round(canvas.width * k); small.height = Math.round(canvas.height * k);
    const sctx = small.getContext('2d')!;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(canvas, 0, 0, small.width, small.height);
    const entry: Kept = { ...now, thumb: small.toDataURL('image/jpeg', 0.8) };
    kept = fresh !== null ? [entry, ...kept].slice(0, MAX_KEPT) : kept.map((k) => (k === current ? entry : k));
    fresh = null;
    current = entry;
    paintStrip();
  }

  const differs = (a: State, b: Pick<State, 'recipe' | 'photos'>) => JSON.stringify(a.recipe) !== JSON.stringify(b.recipe) || a.photos.some((p, i) => p !== b.photos[i]);
  /** Remember the state before each change. Quick changes from one press, like a slider drag, undo as one. */
  function log(now: State, asNew: boolean) {
    if (last && differs(last, now)) {
      if (asNew || pressed || performance.now() - changedAt > 700) past = [...past, last].slice(-MAX_UNDO);
      changedAt = performance.now();
      pressed = false;
    }
    last = now;
    undoBtn.disabled = !past.length;
  }
  function restore(state: State) {
    editor.cancel();
    dropLoads();
    fresh = null;
    lab.recipe = structuredClone(state.recipe);
    lab.photos = [...state.photos];
    moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = !lab.photos[0];
    moodSel.value = state.mood === 'photo' && !lab.photos[0] ? 'any' : state.mood;
    if (!lab.photos[lab.layer]) lab.layer = 0;
    lab.selected = null;
    syncControls();
  }
  function undo() {
    // Mid-drag, undo only drops the drag
    const midway = editor.cancel() || (last && differs(last, { recipe: lab.recipe, photos: lab.photos })), back = midway ? last : past.pop();
    if (!back) return;
    // Undoing a reroll goes back to that piece in the strip instead of replacing this one
    if (current?.id !== back.id) current = kept.find((k) => k.id === back.id) ?? null;
    const was = lab.selected;
    restore(back);
    lab.selected = was;
    syncControls();
    last = back;
    changedAt = 0;
    say('Undone.');
    void show();
  }
  undoBtn.addEventListener('click', undo);
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
    if ((e.target as HTMLElement).matches?.('input[type="text"], input[type="number"], textarea')) return;
    e.preventDefault();
    undo();
  }, { signal });

  function paintStrip() {
    const focused = strip.contains(document.activeElement) ? [...strip.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement) : -1;
    strip.replaceChildren(...kept.map((entry, i) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kept';
      btn.setAttribute('aria-label', `Go back to piece ${kept.length - i}: ${describe(entry.recipe)}`);
      if (entry === current) btn.setAttribute('aria-current', 'true');
      const img = new Image();
      img.src = entry.thumb;
      img.alt = '';
      btn.append(img);
      btn.addEventListener('click', () => {
        current = entry;
        restore(entry);
        void show();
      });
      li.append(btn);
      return li;
    }));
    if (focused >= 0) strip.querySelectorAll('button')[Math.min(focused, kept.length - 1)]?.focus();
  }

  /* ---------- Controls ---------- */

  startPin(lab);
  startSliders(root, signal);
  startTaps(root, signal);
  const tabs = startTabs(lab), { openTab } = tabs;
  addEventListener('pointerdown', () => { pressed = true; }, { capture: true, signal });
  const piece = startPiece(lab), sign = startSign(lab);
  const { setMine, restoreShapes, toggleShape, addShapes, pickShape } = startShapes(lab, piece.changeShape);
  const vary = startVary(lab, () => (cached ? [[cached.key, cached.marks]] : []));
  const { addPhoto, pickPhoto } = startPhotos(lab);
  startGuide(lab, pickPhoto, pickShape);
  startSaving(lab, marksFor, setMine);
  function syncPiece() { piece.syncPiece(); editor.place(); }

  function syncControls() {
    for (const input of all<HTMLInputElement>('[data-dial]')) {
      const value = lab.recipe[input.dataset.dial as 'density'];
      input.value = String(value);
      const out = root.querySelector(`[data-out="${input.dataset.dial}"]`);
      if (out) out.textContent = input.dataset.dial === 'symmetry' ? String(value) : `${Math.round(value * 100)}%`;
    }
    for (const kind of ['shapes', 'patterns'] as const) {
      const on: string[] = lab.pool[kind];
      for (const chip of all(`[data-pick="${kind}"]`)) chip.setAttribute('aria-pressed', String(on.includes(chip.dataset.id!)));
      $(`[data-clear="${kind}"]`).hidden = !on.length;
    }
    backdropSel.value = lab.recipe.backdrop;
    sourceSel.value = lab.recipe.source;
    const { colors } = plan(lab.recipe), { pair } = backgroundOf(lab.recipe), { kind } = lab.recipe.ground;
    for (const swatch of all<HTMLInputElement>('[data-swatch]')) {
      const [group, i] = swatch.dataset.swatch!.split('-');
      swatch.value = (group === 'bg' ? pair : colors.inks)[Number(i)];
    }
    fillSel.value = uses('page') ? 'photo' : kind;
    insideSel.value = uses('shape') ? 'photo' : 'patterns';
    $('[data-bg-name]').textContent = kind === 'solid' ? 'Background color' : 'Color 1';
    $('[data-only="backdrop"]').hidden = lab.recipe.backdrop === 'none';
    $('[data-only="kaleidoscope"]').hidden = lab.recipe.layout !== 'kaleidoscope';
    const count = (n: number, word: string) => (n ? `${n} ${word}${n > 1 ? 's' : ''}` : `any ${word === 'shape' && lab.mine.length ? 'built-in ' : ''}${word}`);
    $('[data-pool-now]').textContent = `Now: ${count(lab.pool.shapes.length, 'shape')}, ${count(lab.pool.patterns.length, 'pattern')}.`;
    for (const chip of all('[data-pick="patterns"]')) chip.hidden = !allowed(lookSel.value, chip.dataset.id!);
    syncLayers();
    syncPiece();
    $('[data-mood-now]').textContent = moods[lab.recipe.mood].label;

    const size = [lab.recipe.width, lab.recipe.height];
    const id = `${Math.min(...size)}x${Math.max(...size)}`;
    formatSel.value = [...formatSel.options].some((o) => o.value === id) ? id : 'custom';
    $('[data-custom]').hidden = formatSel.value !== 'custom';
    $<HTMLInputElement>('[data-w]').value = String(lab.recipe.width);
    $<HTMLInputElement>('[data-h]').value = String(lab.recipe.height);
    $<HTMLButtonElement>('[data-turn]').disabled = lab.recipe.width === lab.recipe.height;
    $('[data-pixels]').textContent = `${Math.round(lab.recipe.width * DPI)} × ${Math.round(lab.recipe.height * DPI)} px at ${DPI} DPI`;
    const [photo] = lab.photos;
    photoNote.textContent = photo
      ? `${photo.name} reads as ${moods[moodForPhoto(photo.traits)].label.toLowerCase()}: ${describePhoto(photo.traits)}.`
      : lab.recipe.photo ? `This piece used ${lab.recipe.photo.name}. Add it again to complete the picture.`
      : 'A new piece takes its colors, light and mood from the photo. The other choices keep the piece you have. Photos stay on this device.';
    if (lab.photos[lab.layer] && lab.layer) photoNote.textContent = `${lab.photos[1]!.name} blends with your first photo.`;
    else if (lab.recipe.photo2 && !lab.photos[1]) photoNote.textContent += ` This piece also used ${lab.recipe.photo2.name}.`;
    $('[data-photo-pick]').textContent = photo ? 'Swap photo' : 'Choose a photo';
    for (const o of root.querySelectorAll<HTMLOptionElement>('[data-needs-photo]')) o.disabled = !photo;
  }

  /** Whether a loaded photo is used this way */
  function uses(use: 'page' | 'shape') { return lab.photos.some((p, i) => p && lab.recipe.layers[i].use === use); }

  /* Settings inside the recipe, bound by path. "layer" is whichever photo is being adjusted. */
  const holder = (path: string): [any, string] => {
    const [part, key] = path.split('.');
    return [part === 'layer' ? lab.recipe.layers[lab.layer] : lab.recipe[part as 'lines' | 'finish' | 'ground' | 'feel' | 'focus'], key];
  };
  function syncLayers() {
    for (const input of all<HTMLInputElement | HTMLSelectElement>('[data-set]')) {
      const [from, key] = holder(input.dataset.set!);
      if (input !== document.activeElement || input.type !== 'text') input.value = String(from[key]);
      const out = root.querySelector(`[data-out="${input.dataset.set}"]`);
      if (out) out.textContent = key === 'angle' ? `${from[key]}°` : `${Math.round(from[key] * 100)}%`;
    }
    $('[data-slip]').style.transform = `rotate(${lab.recipe.feel.angle}deg)`;
    const look = lab.recipe.layers[lab.layer], showing = lab.photos.some((p, i) => p && lab.recipe.layers[i].use !== 'guide');
    const when: Record<string, boolean> = {
      photo: !!lab.photos[0], 'no-photo': !lab.photos[0], 'one-photo': !lab.photos[1], pair: !!(lab.photos[0] && lab.photos[1]), placed: !!lab.photos[lab.layer] && look.use !== 'guide', fade: look.fade !== 'none',
      front: lab.recipe.lines.front !== 'none', page: uses('page'), behind: uses('page'),
      'two-colors': lab.recipe.ground.kind !== 'solid', angle: lab.recipe.ground.kind === 'linear' && !uses('page'), 'own-ground': lab.recipe.ownBackground,
      border: lab.recipe.finish.border !== 'none', 'line-border': lab.recipe.finish.border === 'line', brush: lab.tool === 'brush', focus: lab.tool === 'focus', focused: lab.recipe.focus.amount > 0, misprint: lab.recipe.feel.misprint > 0, signed: lab.recipe.finish.sign.length > 0, strokes: lab.recipe.strokes.length > 0, warp: lab.tool === 'warp', warped: lab.recipe.warps.length > 0,
      resign: !lab.recipe.finish.sign.length && !!sign.savedSign(), moved: lab.recipe.pieces !== null,
    };
    for (const el of all('[data-only]')) if (el.dataset.only! in when) el.hidden = !when[el.dataset.only!];
    for (const btn of all('[data-layer]')) btn.setAttribute('aria-pressed', String(Number(btn.dataset.layer) === lab.layer));
    for (const btn of all<HTMLButtonElement>('[data-tool]')) {
      if (btn.dataset.tool === 'photo') btn.disabled = !showing;
      if (btn.disabled && lab.tool === btn.dataset.tool) lab.tool = 'shapes';
    }
    for (const btn of all('[data-tool]')) btn.setAttribute('aria-pressed', String(btn.dataset.tool === lab.tool));
    overlay.dataset.tool = lab.tool;
    const { brushOn } = brushEls;
    for (const o of brushOn.options) o.disabled = o.value !== 'lines' && !(lab.photos[o.value === 'photo' ? 0 : 1] && lab.recipe.layers[o.value === 'photo' ? 0 : 1].use !== 'guide');
    if (brushOn.selectedOptions[0]?.disabled) brushOn.value = 'lines';
    $('[data-photo-sharp]').textContent = sharpness();
    sign.drawSign();
  }

  /** Say so when a photo will be soft in print. */
  function sharpness(): string {
    const dpi = shownFor(lab.recipe, lab.photos).map(({ bitmap, look }) => bitmap.width / photoRect(bitmap, look, lab.recipe.width, lab.recipe.height).w);
    const least = Math.round(Math.min(DPI, ...dpi));
    if (!dpi.length || least >= 200) return '';
    return `Print sharpness: about ${least} pixels per inch at this size. The lines stay crisp, but the photo will look ${least < 100 ? 'soft' : 'a little soft'} up close.`;
  }

  function tweak() {
    editor.cancel();
    syncControls();
    clearTimeout(pending);
    // Stop drawing the old settings right away
    run++;
    idle();
    // Repainting is instant; redrawing shapes waits for quick changes to settle
    pending = window.setTimeout(() => void show(), cached?.key === keyOf(plan(lab.recipe)) ? 0 : 120);
  }

  async function preview() {
    syncControls();
    clearTimeout(pending);
    stale = true;
    changed = performance.now();
    if (drafting) {
      if (took > SLOW) run++;
      return;
    }
    drafting = true;
    let done = false, mine = 0;
    while (stale) {
      while (took > SLOW && performance.now() - changed < 120) await frame();
      stale = false;
      const start = performance.now();
      done = await show({ draft: true });
      if (done) took = performance.now() - start;
      mine = run;
      await frame();
    }
    drafting = false;
    if (done && mine === run && !signal.aborted) pending = window.setTimeout(() => void show(), 150);
  }

  function surprise(set: Partial<Recipe> = {}) {
    lab.recipe = { ...reroll(lab.recipe, locks(), wishes(), lab.photos[0]?.traits ?? null), ...set };
    if (!locks().layout) {
      lab.selected = null;
      lab.recipe.focus = { ...lab.recipe.focus, at: middleOf(lab.recipe) };
    }
    syncControls();
    say(`New piece: ${describe(lab.recipe)}.`);
    void show({ animate: true, keep: true });
  }

  $('[data-surprise]').addEventListener('click', () => surprise());

  for (const btn of all('[data-lock]')) btn.addEventListener('click', () => {
    btn.setAttribute('aria-pressed', String(btn.getAttribute('aria-pressed') !== 'true'));
    syncKeep();
  });
  function setKeep(...ids: string[]) {
    for (const btn of all('[data-lock]')) btn.setAttribute('aria-pressed', String(ids.includes(btn.dataset.lock!)));
    syncKeep();
  }
  function anything() {
    setKeep();
    lab.pool = { shapes: [], patterns: [] };
    for (const sel of [lookSel, layoutSel, moodSel, styleSel]) sel.value = 'any';
  }
  function syncKeep() {
    const named = (on: boolean) => list(all('[data-lock]').filter((b) => (b.getAttribute('aria-pressed') === 'true') === on).map((b) => b.textContent!.trim().toLowerCase()));
    const kept = named(true), rest = named(false);
    $('[data-keep-note]').textContent = !kept ? 'Keep the parts you like. Surprise me changes the rest.'
      : !rest ? 'Everything is kept, so Surprise me has nothing to change.'
      : `Keeping ${kept}. Surprise me will change ${rest}.`;
  }
  buildBtn.addEventListener('click', () => {
    if (building) { stopRequested = true; return; }
    lab.recipe.stop = 1;
    void show({ animate: true });
  });
  lookSel.addEventListener('change', () => {
    if (lookSel.value === 'any') { syncControls(); return; }
    lab.recipe.look = lookSel.value as Recipe['look'];
    tweak();
  });
  layoutSel.addEventListener('change', () => {
    if (layoutSel.value === 'any') return;
    lab.recipe.layout = layoutSel.value as Recipe['layout'];
    lab.recipe.pieces = null;
    tweak();
  });
  backdropSel.addEventListener('change', () => {
    lab.recipe.backdrop = backdropSel.value as Recipe['backdrop'];
    tweak();
  });
  function recolor() {
    const palette = paletteFor(lab.recipe.mood, lab.recipe.source, lab.photos[0]?.traits ?? null, lab.recipe.seeds.color);
    if (locks().ground) Object.assign(lab.recipe, keepGround(lab.recipe, palette));
    else Object.assign(lab.recipe, { palette, ownBackground: false, ground: { kind: lab.recipe.ground.kind, angle: lab.recipe.ground.angle } });
    tweak();
  }
  moodSel.addEventListener('change', () => {
    if (moodSel.value === 'any') return;
    lab.recipe.mood = moodSel.value === 'photo' && lab.photos[0] ? moodForPhoto(lab.photos[0].traits) : (moodSel.value as MoodId);
    recolor();
  });
  sourceSel.addEventListener('change', () => {
    lab.recipe.source = sourceSel.value as Recipe['source'];
    if (lab.recipe.source !== 'palette') lab.recipe.photoAmount ||= 0.6;
    recolor();
  });
  for (const input of all<HTMLInputElement>('[data-dial]')) input.addEventListener('input', () => {
    lab.recipe[input.dataset.dial as 'density'] = Number(input.value);
    // The number of copies only applies to a fresh layout
    if (input.dataset.dial === 'symmetry') lab.recipe.pieces = null;
    void preview();
  });
  for (const chip of all('[data-pick]')) chip.addEventListener('click', () => {
    const { pick, id } = chip.dataset;
    if (pick === 'shapes') toggleShape(id!);
    else { lab.pool.patterns = toggle(patternIds, lab.pool.patterns, id!); syncControls(); }
  });
  for (const btn of all('[data-clear]')) btn.addEventListener('click', () => {
    const kind = btn.dataset.clear as 'shapes' | 'patterns';
    lab.pool[kind] = [];
    syncControls();
    $(`[data-pick="${kind}"]`).focus();
  });
  for (const swatch of all<HTMLInputElement>('[data-swatch]')) swatch.addEventListener('input', () => {
    const [group, i] = swatch.dataset.swatch!.split('-');
    lab.recipe.palette = structuredClone(lab.recipe.palette);
    if (group === 'bg') { lab.recipe.palette.bg = [...backgroundOf(lab.recipe).pair]; lab.recipe.ownBackground = true; }
    lab.recipe.palette[group as 'bg' | 'inks'][Number(i)] = swatch.value;
    tweak();
  });

  /* ---------- Format ---------- */

  function resize(width: number, height: number) {
    const size = fitSize(width, height);
    Object.assign(lab.recipe, size);
    if (size.width !== width || size.height !== height) say(`Adjusted to ${size.width} × ${size.height} in to stay inside the size limits.`);
    tweak();
  }
  formatSel.addEventListener('change', () => {
    if (formatSel.value === 'custom') { $('[data-custom]').hidden = false; $('[data-w]').focus(); return; }
    const [a, b] = formatSel.value.split('x').map(Number);
    const wide = lab.recipe.width > lab.recipe.height;
    resize(wide ? b : a, wide ? a : b);
  });
  $('[data-turn]').addEventListener('click', () => resize(lab.recipe.height, lab.recipe.width));
  for (const sel of ['[data-w]', '[data-h]']) $(sel).addEventListener('change', () => {
    const w = $<HTMLInputElement>('[data-w]').valueAsNumber, h = $<HTMLInputElement>('[data-h]').valueAsNumber;
    if (w > 0 && h > 0) resize(w, h);
    else syncControls();
  });

  for (const input of all<HTMLInputElement | HTMLSelectElement>('[data-set]')) input.addEventListener('input', () => {
    // A fresh copy, so earlier states kept for undo don't change
    lab.recipe = structuredClone(lab.recipe);
    const [to, key] = holder(input.dataset.set!);
    to[key] = input.type === 'range' ? Number(input.value) : input.value;
    if (input.type === 'range') void preview(); else tweak();
  });

  /* ---------- Canvas tools ---------- */

  const overlay = $('[data-overlay]');
  const brushEls = { brushOn: $<HTMLSelectElement>('[data-brush-on]'), brushSize: $<HTMLInputElement>('[data-brush-size]'), brushMode: $<HTMLSelectElement>('[data-brush-mode]') };
  const warpEls = { kind: $<HTMLSelectElement>('[data-warp-kind]'), size: $<HTMLInputElement>('[data-warp-size]') };
  const editor = startEditor(overlay, {
    recipe: () => lab.recipe,
    live: () => live,
    shown: (r) => shownFor(r, lab.photos),
    flip: () => { if (live && live.canvas !== canvas) canvas.getContext('2d')!.drawImage(live.canvas, 0, 0); },
    draft: (r) => { lab.recipe = r; void preview(); },
    commit: accept,
    tool: () => lab.tool,
    layer: () => lab.layer,
    brush: () => ({ on: brushEls.brushOn.value as Stroke['on'], back: brushEls.brushMode.value === 'back', size: Number(brushEls.brushSize.value) }),
    warp: () => ({ kind: warpEls.kind.value as Warp['kind'], size: Number(warpEls.size.value) }),
    selected: () => lab.selected,
    select: (i) => {
      // On touch screens the settings stay put, so scrolling past the picture can't change them
      if (i !== null && !coarse()) openTab('shapes');
      if (i === lab.selected && lab.tool !== 'view') return;
      const swapped = (lab.selected === null) !== (i === null);
      lab.selected = i;
      if (lab.tool === 'view') { lab.tool = 'shapes'; syncControls(); } else syncPiece();
      if (swapped) tabs.reveal();
    },
    empty: () => { if (!coarse()) openTab('background'); },
    remove: piece.removeSelected,
    say,
  }, signal);
  const hints: Record<Tool, string> = {
    view: '', shapes: `${coarse() ? 'Tap' : 'Click'} a shape to select it, then drag ${coarse() ? 'its box ' : ''}to move. The corner resizes and the top dot turns.`,
    photo: 'Drag to move the photo. Zoom is under Photo.', brush: 'Paint over the picture to fade it away.',
    focus: 'Click or drag to set where the eye should land. The rest gets quieter.',
    warp: 'Drag on the picture to bend it. Swirl, swell and pinch keep going while you hold.',
  };
  for (const btn of all('[data-tool]')) btn.addEventListener('click', () => {
    lab.tool = lab.tool === btn.dataset.tool ? 'view' : (btn.dataset.tool as Tool);
    if (lab.tool === 'brush' && brushEls.brushOn.value === 'lines' && shownFor(lab.recipe, lab.photos).length && !lab.recipe.strokes.length) {
      const id = lab.recipe.layers[lab.layer].use !== 'guide' && lab.layer ? 'photo2' : 'photo';
      if (!brushEls.brushOn.querySelector<HTMLOptionElement>(`[value="${id}"]`)!.disabled) brushEls.brushOn.value = id;
    }
    if (lab.tool === 'photo') openTab('photo');
    if (lab.tool === 'focus' && !lab.recipe.focus.amount) accept({ ...lab.recipe, focus: { ...lab.recipe.focus, at: middleOf(lab.recipe, lab.selected ?? 0), amount: FOCUS } });
    else syncControls();
    say(hints[lab.tool]);
  });
  $('[data-only="focused"]').addEventListener('click', () => {
    lab.tool = 'shapes';
    say('Focal point removed.');
    accept({ ...lab.recipe, focus: { ...lab.recipe.focus, amount: 0 } });
    $('[data-tool="focus"]').focus();
  });
  $('[data-only="strokes"]').addEventListener('click', () => { say('Brush fades cleared.'); accept({ ...lab.recipe, strokes: [] }); $('[data-tool="brush"]').focus(); });

  $('[data-only="warped"]').addEventListener('click', () => { say('Warps cleared.'); accept({ ...lab.recipe, warps: [] }); $('[data-tool="warp"]').focus(); });

  const stage = $('[data-stage]');
  stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('dropping'); });
  stage.addEventListener('dragleave', () => stage.classList.remove('dropping'));
  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    stage.classList.remove('dropping');
    const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (file && isSvg(file)) addShapes([file], 'canvas');
    else if (file) void addPhoto(file);
    else say('Drop an image file, such as a JPEG or PNG.');
  });

  restoreShapes();
  syncControls();
  void show({ animate: true, keep: true });

  return () => {
    gone.abort();
    run++;
    vary.stop();
    clearTimeout(pending);
    dropLoads();
    editor.cancel();
  };
}

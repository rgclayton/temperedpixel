import { photoRect, type Shown } from './compose';
import { addPiece, changePiece, FOCUS, stackPiece, startEditor, type Tool } from './edit';
import { plainMix, type Stroke, type Style, type Warp } from './layers';
import { moods, moodForPhoto, type MoodId } from './moods';
import { createPainter, makeMarks, type Marks, type Painter, type Photos } from './paint';
import { patternIds, patterns } from './patterns';
import { describePhoto, readPhoto, type PhotoTraits } from './photo';
import { isSvg, readShape } from './own';
import { backgroundOf, middleOf, plan, toPieces, type Plan } from './plan';
import { withDpi } from './png';
import { DPI, firstRecipe, fitSize, keepGround, layouts, looks, paletteFor, MAX_PIECES, ownIn, parseRecipe, recipeText, reroll, restyle, type Locks, type Recipe, type Wishes } from './recipe';
import { addOwn, MAX_OWN, shapeIds, silhouettes, type ShapeId } from './silhouettes';
import { variations, type Variation } from './vary';

interface Photo { name: string; bitmap: ImageBitmap; traits: PhotoTraits }
type Pair = [Photo | null, Photo | null];
interface State { id: number; recipe: Recipe; photos: Pair; mood: Wishes['mood'] }
interface Kept extends State { thumb: string }

const BUILD_MS = 2600;
const MAX_KEPT = 12;
const MAX_UNDO = 60;
/** Biggest recipe file to read, in bytes. A full set of uploaded shapes is under half of this. */
const MAX_FILE = 8e6;
const SIGN_KEY = 'art-lab-signature';
const SHAPES_KEY = 'art-lab-shapes';
const GUIDE_KEY = 'art-lab-guide-seen';
const PREVIEW_EDGE = 1600;
const TILE_EDGE = 640;
/** Marks drawn between clock checks */
const BATCH = 12;

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** Runs the page. Returns a function that stops everything when the visitor leaves. */
export function startLab(root: HTMLElement): () => void {
  const gone = new AbortController(), { signal } = gone;
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const all = <T extends HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const canvas = $<HTMLCanvasElement>('[data-canvas]');
  const status = $('[data-status]');
  const buildBtn = $<HTMLButtonElement>('[data-build]');
  const saveBtn = $<HTMLButtonElement>('[data-save]');
  const photoInput = $<HTMLInputElement>('[data-photo]');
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

  let recipe = firstRecipe();
  let photos: Pair = [null, null];
  let layer: 0 | 1 = 0;
  let tool: Tool = matchMedia('(pointer: fine)').matches ? 'shapes' : 'view';
  let selected: number | null = null;
  /** What Surprise me may draw from. Doesn't touch the piece on screen. */
  let pool: { shapes: ShapeId[]; patterns: Recipe['patterns'] } = { shapes: [], patterns: [] };
  /** Uploaded shapes on offer. Art keeps using one after it leaves this list. */
  let mine: ShapeId[] = [];
  let live: { plan: Plan; painter: Painter; canvas: HTMLCanvasElement } | null = null;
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
  let cached: { key: string; marks: Marks } | null = null;

  const say = (text: string) => { status.textContent = text; };
  const locks = (): Locks => {
    const on = (id: string) => $(`[data-lock="${id}"]`).getAttribute('aria-pressed') === 'true';
    return { layout: on('layout'), color: on('color'), shapes: on('shapes'), ground: on('ground') };
  };
  const wishes = (): Wishes => ({ look: lookSel.value as Wishes['look'], layout: layoutSel.value as Wishes['layout'], mood: moodSel.value as Wishes['mood'], style: styleSel.value as Wishes['style'], ...pool });
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const describe = (r: Recipe) => `${moods[r.mood].label} ${silhouettes[plan(r).art.groups[0].shape].label.toLowerCase()}, ${looks[r.look].toLowerCase()}, ${layouts[r.layout].toLowerCase()}`;

  /* ---------- Drawing ---------- */

  const keyOf = (p: Plan) => JSON.stringify(p.art);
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
  const shownFor = (r: Recipe, from: Pair): Shown[] => r.layers.flatMap((look, i) => {
    const p = from[i];
    return p && look.use !== 'guide' ? [{ bitmap: p.bitmap, look, strokes: r.strokes.filter((s) => s.on === (i ? 'photo2' : 'photo')) }] : [];
  });
  const photosFor = (r: Recipe, from: Pair): Photos => ({
    guide: from[0] && {
      bitmap: from[0].bitmap, spot: r.photo?.spots[0] ?? [0.5, 0.5], amount: r.photoAmount, tint: { palette: 0, both: 0.5, photo: 1 }[r.source],
      look: r.layers[0].use === 'guide' ? null : r.layers[0],
    },
    shown: shownFor(r, from),
  });

  interface Showing { animate?: boolean; keep?: boolean; draft?: boolean }
  /** Draw the recipe. Returns false if something newer took over. A draft skips the thumbnail and undo step. */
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
    const now: State = { id: fresh ?? current?.id ?? (fresh = ++pieceCount), recipe: structuredClone(recipe), photos: [...photos], mood: wishes().mood }, { recipe: art } = now;
    if (!draft) log(now, keep);
    building = false;
    // Drafts leave the selection box up while the next picture is on its way
    if (!draft) live = null;
    const piece = plan(art), { w, h } = piece.art;
    const px = PREVIEW_EDGE / Math.max(w, h), width = Math.round(w * px), height = Math.round(h * px);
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
      if (id !== run) return false;
    }
    if (stopRequested) recipe.stop = art.stop = done / painter.total;
    painter.finish();
    if (target !== canvas) {
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d')!.drawImage(target, 0, 0);
    }
    idle();
    live = { plan: piece, painter, canvas: target };
    if (selected !== null && selected >= piece.art.groups.length) selected = null;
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
    recipe = structuredClone(state.recipe);
    photos = [...state.photos];
    moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = !photos[0];
    moodSel.value = state.mood === 'photo' && !photos[0] ? 'any' : state.mood;
    if (!photos[layer]) layer = 0;
    selected = null;
    syncControls();
  }
  function undo() {
    // Mid-drag, undo only drops the drag
    const midway = editor.cancel() || (last && differs(last, { recipe, photos })), back = midway ? last : past.pop();
    if (!back) return;
    // Undoing a reroll goes back to that piece in the strip instead of replacing this one
    if (current?.id !== back.id) current = kept.find((k) => k.id === back.id) ?? null;
    const was = selected;
    restore(back);
    selected = was;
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

  type Tab = 'shapes' | 'background' | 'photo' | 'color' | 'finish';
  const tabs = all<HTMLButtonElement>('[data-tab]');
  const panel = $('.panel');
  let pressing = false, revealing = false;
  /** Scroll back to the start of the open tab when the pinned tabs cover it */
  function reveal() {
    revealing = pressing;
    // Scrolling mid-drag would move the canvas under the pointer
    if (pressing) return;
    const section = $('[data-section]:not([hidden])');
    const gap = section.getBoundingClientRect().top - tabs[0].parentElement!.getBoundingClientRect().bottom;
    if (gap < -1) scrollBy({ top: gap, behavior: 'instant' });
  }
  addEventListener('pointerdown', () => { pressing = pressed = true; }, { capture: true, signal });
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { pressing = false; if (revealing) reveal(); }, { signal });
  function openTab(id: Tab) {
    const changed = $(`[data-section="${id}"]`).hidden;
    if (changed) panel.style.minHeight = '';
    for (const tab of tabs) {
      const on = tab.dataset.tab === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      $(`[data-section="${tab.dataset.tab}"]`).hidden = !on;
    }
    if (changed) reveal();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => openTab(tab.dataset.tab as Tab));
    tab.addEventListener('keydown', (e) => {
      const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 } as Record<string, number>)[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = tabs[(to + tabs.length) % tabs.length];
      openTab(next.dataset.tab as Tab);
      next.focus();
    });
  });

  /** Patterns a look can show */
  const allowed = (look: string, id: string) => (look === 'beads' ? id === 'beads' || id === 'tiny' : look !== 'lines' || id !== 'beads');

  function syncControls() {
    for (const input of all<HTMLInputElement>('[data-dial]')) {
      const value = recipe[input.dataset.dial as 'density'];
      input.value = String(value);
      const out = root.querySelector(`[data-out="${input.dataset.dial}"]`);
      if (out) out.textContent = input.dataset.dial === 'symmetry' ? String(value) : `${Math.round(value * 100)}%`;
    }
    for (const kind of ['shapes', 'patterns'] as const) {
      const on: string[] = pool[kind];
      for (const chip of all(`[data-pick="${kind}"]`)) chip.setAttribute('aria-pressed', String(on.includes(chip.dataset.id!)));
      $(`[data-clear="${kind}"]`).hidden = !on.length;
    }
    backdropSel.value = recipe.backdrop;
    sourceSel.value = recipe.source;
    const { colors } = plan(recipe), { pair } = backgroundOf(recipe), { kind } = recipe.ground;
    for (const swatch of all<HTMLInputElement>('[data-swatch]')) {
      const [group, i] = swatch.dataset.swatch!.split('-');
      swatch.value = (group === 'bg' ? pair : colors.inks)[Number(i)];
    }
    fillSel.value = uses('page') ? 'photo' : kind;
    insideSel.value = uses('shape') ? 'photo' : 'patterns';
    $('[data-bg-name]').textContent = kind === 'solid' ? 'Background color' : 'Color 1';
    $('[data-only="backdrop"]').hidden = recipe.backdrop === 'none';
    $('[data-only="kaleidoscope"]').hidden = recipe.layout !== 'kaleidoscope';
    const count = (n: number, word: string) => (n ? `${n} ${word}${n > 1 ? 's' : ''}` : `any ${word === 'shape' && mine.length ? 'built-in ' : ''}${word}`);
    $('[data-pool-now]').textContent = `Now: ${count(pool.shapes.length, 'shape')}, ${count(pool.patterns.length, 'pattern')}.`;
    for (const chip of all('[data-pick="patterns"]')) chip.hidden = !allowed(lookSel.value, chip.dataset.id!);
    syncLayers();
    syncPiece();
    $('[data-mood-now]').textContent = moods[recipe.mood].label;

    const size = [recipe.width, recipe.height];
    const id = `${Math.min(...size)}x${Math.max(...size)}`;
    formatSel.value = [...formatSel.options].some((o) => o.value === id) ? id : 'custom';
    $('[data-custom]').hidden = formatSel.value !== 'custom';
    $<HTMLInputElement>('[data-w]').value = String(recipe.width);
    $<HTMLInputElement>('[data-h]').value = String(recipe.height);
    $<HTMLButtonElement>('[data-turn]').disabled = recipe.width === recipe.height;
    $('[data-pixels]').textContent = `${Math.round(recipe.width * DPI)} × ${Math.round(recipe.height * DPI)} px at ${DPI} DPI`;
    const [photo] = photos;
    photoNote.textContent = photo
      ? `${photo.name} reads as ${moods[moodForPhoto(photo.traits)].label.toLowerCase()}: ${describePhoto(photo.traits)}.`
      : recipe.photo ? `This piece used ${recipe.photo.name}. Add it again to complete the picture.`
      : 'A new piece takes its colors, light and mood from the photo. The other choices keep the piece you have. Photos stay on this device.';
    if (photos[layer] && layer) photoNote.textContent = `${photos[1]!.name} blends with your first photo.`;
    else if (recipe.photo2 && !photos[1]) photoNote.textContent += ` This piece also used ${recipe.photo2.name}.`;
    $('[data-photo-pick]').textContent = photo ? 'Swap photo' : 'Choose a photo';
    for (const o of root.querySelectorAll<HTMLOptionElement>('[data-needs-photo]')) o.disabled = !photo;
  }

  /** Whether a loaded photo is used this way */
  function uses(use: 'page' | 'shape') { return photos.some((p, i) => p && recipe.layers[i].use === use); }

  /* Settings inside the recipe, bound by path. "layer" is whichever photo is being adjusted. */
  const holder = (path: string): [any, string] => {
    const [part, key] = path.split('.');
    return [part === 'layer' ? recipe.layers[layer] : recipe[part as 'lines' | 'finish' | 'ground' | 'feel' | 'focus'], key];
  };
  function syncLayers() {
    for (const input of all<HTMLInputElement | HTMLSelectElement>('[data-set]')) {
      const [from, key] = holder(input.dataset.set!);
      if (input !== document.activeElement || input.type !== 'text') input.value = String(from[key]);
      const out = root.querySelector(`[data-out="${input.dataset.set}"]`);
      if (out) out.textContent = key === 'angle' ? `${from[key]}°` : `${Math.round(from[key] * 100)}%`;
    }
    $('[data-slip]').style.transform = `rotate(${recipe.feel.angle}deg)`;
    const look = recipe.layers[layer], showing = photos.some((p, i) => p && recipe.layers[i].use !== 'guide');
    const when: Record<string, boolean> = {
      photo: !!photos[0], 'no-photo': !photos[0], 'one-photo': !photos[1], pair: !!(photos[0] && photos[1]), placed: !!photos[layer] && look.use !== 'guide', fade: look.fade !== 'none',
      front: recipe.lines.front !== 'none', page: uses('page'), behind: uses('page'),
      'two-colors': recipe.ground.kind !== 'solid', angle: recipe.ground.kind === 'linear' && !uses('page'), 'own-ground': recipe.ownBackground,
      border: recipe.finish.border !== 'none', 'line-border': recipe.finish.border === 'line', brush: tool === 'brush', focus: tool === 'focus', focused: recipe.focus.amount > 0, misprint: recipe.feel.misprint > 0, signed: recipe.finish.sign.length > 0, strokes: recipe.strokes.length > 0, warp: tool === 'warp', warped: recipe.warps.length > 0,
      resign: !recipe.finish.sign.length && !!savedSign(), moved: recipe.pieces !== null,
    };
    for (const el of all('[data-only]')) if (el.dataset.only! in when) el.hidden = !when[el.dataset.only!];
    for (const btn of all('[data-layer]')) btn.setAttribute('aria-pressed', String(Number(btn.dataset.layer) === layer));
    for (const btn of all<HTMLButtonElement>('[data-tool]')) {
      if (btn.dataset.tool === 'photo') btn.disabled = !showing;
      if (btn.disabled && tool === btn.dataset.tool) tool = 'shapes';
    }
    for (const btn of all('[data-tool]')) btn.setAttribute('aria-pressed', String(btn.dataset.tool === tool));
    overlay.dataset.tool = tool;
    const { brushOn } = brushEls;
    for (const o of brushOn.options) o.disabled = o.value !== 'lines' && !(photos[o.value === 'photo' ? 0 : 1] && recipe.layers[o.value === 'photo' ? 0 : 1].use !== 'guide');
    if (brushOn.selectedOptions[0]?.disabled) brushOn.value = 'lines';
    $('[data-photo-sharp]').textContent = sharpness();
    drawSign();
  }

  /** Say so when a photo will be soft in print. */
  function sharpness(): string {
    const dpi = shownFor(recipe, photos).map(({ bitmap, look }) => bitmap.width / photoRect(bitmap, look, recipe.width, recipe.height).w);
    const least = Math.round(Math.min(DPI, ...dpi));
    if (!dpi.length || least >= 200) return '';
    return `Print sharpness: about ${least} pixels per inch at this size. The lines stay crisp, but the photo will look ${least < 100 ? 'soft' : 'a little soft'} up close.`;
  }

  /* ---------- One shape at a time ---------- */

  function syncPiece() {
    const { art, colors, near } = plan(recipe), names = new Map<string, number>();
    const sel = $<HTMLSelectElement>('[data-piece]');
    const options = art.groups.map(({ shape, spots }, i) => {
      const n = (names.get(shape) ?? 0) + 1;
      names.set(shape, n);
      return new Option(`${silhouettes[shape].label}${n > 1 ? ` ${n}` : ''}${spots.length > 1 ? ` (ring of ${spots.length})` : ''}`, String(i));
    });
    sel.replaceChildren(new Option('Whole piece', ''), ...options);
    if (selected !== null && !art.groups[selected]) selected = null;
    sel.value = selected === null ? '' : String(selected);
    $('[data-only="piece"]').hidden = $('[data-piece-jump]').hidden = selected === null;
    $('[data-only="no-piece"]').hidden = selected !== null;
    $<HTMLButtonElement>('[data-piece-add]').disabled = art.groups.length >= MAX_PIECES;
    editor.place();
    if (selected === null) return;
    const group = art.groups[selected], own = recipe.pieces?.[selected];
    for (const chip of all('[data-piece-to]')) chip.setAttribute('aria-pressed', String(chip.dataset.pieceTo === group.shape));
    $('[data-piece-name]').textContent = `Change ${options[selected].text} to`;
    const pattern = $<HTMLSelectElement>('[data-piece-pattern]');
    pattern.value = group.pattern;
    for (const o of pattern.options) o.disabled = !allowed(recipe.look, o.value);
    const { tiny } = group.options, made = $<HTMLSelectElement>('[data-piece-tiny]');
    $('[data-tiny]').hidden = !tiny;
    if (tiny) {
      made.replaceChildren(new Option('A mix', 'mix'), ...[...new Set([...mine, ...tiny.filter((id) => !shapeIds.includes(id)), ...shapeIds])].map((id) => new Option(silhouettes[id].label, id)));
      made.value = own?.tiny === 'mix' ? 'mix' : tiny[0];
      const tinySize = own?.tinySize ?? 0.5;
      $<HTMLInputElement>('[data-piece-tiny-size]').value = String(tinySize);
      $('[data-out="tinySize"]').textContent = `${Math.round(tinySize * 100)}%`;
    }
    $('[data-piece-near-row]').hidden = !near;
    if (near) {
      const n = near[selected];
      $<HTMLInputElement>('[data-piece-near]').value = String(n);
      $('[data-out="near"]').textContent = n < 0.34 ? 'Far' : n < 0.67 ? 'Middle' : 'Near';
    }
    $('[data-piece-all]').hidden = art.groups.length < 2;
    $<HTMLInputElement>('[data-piece-color]').value = own?.color ?? colors.inks[0];
    $('[data-piece-plain]').hidden = !own?.color;
    $<HTMLButtonElement>('[data-piece-do="copy"]').disabled = art.groups.length >= MAX_PIECES;
    $<HTMLButtonElement>('[data-piece-do="remove"]').disabled = art.groups.length < 2;
    $<HTMLButtonElement>('[data-piece-do="back"]').disabled = selected === 0 && !near;
    $<HTMLButtonElement>('[data-piece-do="front"]').disabled = selected === art.groups.length - 1 && !near;
  }

  /* ---------- Uploaded shapes ---------- */

  const shapeInput = $<HTMLInputElement>('[data-own-file]');
  type ShapeAim = 'canvas' | 'pool' | 'new';
  let shapeAim: ShapeAim = 'canvas';
  function pickShape(to: ShapeAim) { shapeAim = to; shapeInput.click(); }

  function setMine(ids: ShapeId[]) {
    mine = [...new Set(ids)];
    pool.shapes = pool.shapes.filter((id) => shapeIds.includes(id) || mine.includes(id));
    // Copies of a built-in button carry its styles and state
    const chip = (sel: string, id: ShapeId) => {
      const el = $(sel).cloneNode() as HTMLElement;
      el.textContent = silhouettes[id].label;
      return el;
    };
    $('[data-own-pool]').replaceChildren(...mine.map((id) => {
      const pick = chip('[data-pick="shapes"]', id), drop = pick.cloneNode() as HTMLElement, both = document.createElement('span');
      pick.dataset.id = id;
      pick.addEventListener('click', () => toggleShape(id));
      drop.removeAttribute('data-pick');
      drop.removeAttribute('data-id');
      drop.removeAttribute('aria-pressed');
      drop.textContent = '✕';
      drop.setAttribute('aria-label', `Remove ${silhouettes[id].label} from your shapes`);
      drop.addEventListener('click', () => {
        setMine(mine.filter((x) => x !== id));
        syncControls();
        $('[data-own-add="pool"]').focus();
        say(`${silhouettes[id].label} removed from your shapes. Art that uses it keeps it.`);
      });
      both.className = 'own';
      both.append(pick, drop);
      return both;
    }));
    $('[data-own-piece]').replaceChildren(...mine.map((id) => {
      const to = chip('[data-piece-to]', id);
      to.dataset.pieceTo = id;
      to.addEventListener('click', () => changeShape(id));
      return to;
    }));
    for (const el of all('[data-own-pool], [data-own-piece]')) el.hidden = !mine.length;
    try { localStorage.setItem(SHAPES_KEY, JSON.stringify(mine.map((id) => ({ label: silhouettes[id].label, path: silhouettes[id].path })))); } catch { /* storage is off or full; they last until the page closes */ }
  }

  let tracing = Promise.resolve();
  /** One batch at a time, so each one sees the shapes before it */
  function addShapes(files: File[], to: ShapeAim) { tracing = tracing.then(() => traceShapes(files, to)); }
  async function traceShapes(files: File[], to: ShapeAim) {
    if (signal.aborted) return;
    const turn = turns.recipe;
    say(files.length > 1 ? 'Tracing your shapes…' : 'Tracing your shape…');
    await frame();
    const added: ShapeId[] = [], notes: string[] = [];
    for (const file of files) {
      if (mine.length + added.length >= MAX_OWN) { notes.push(`You can keep ${MAX_OWN} shapes. Remove one to add another.`); break; }
      try {
        const shape = await readShape(file), id = addOwn(shape);
        if (!id) throw new Error(`${file.name} is too detailed. Try a simpler version.`);
        added.push(id);
        if (shape.note) notes.push(`${silhouettes[id].label} ${shape.note}`);
      } catch (e) { notes.push((e as Error).message); }
    }
    if (signal.aborted) return;
    if (!added.length) { say(notes.join(' ')); return; }
    // Something newer was opened meanwhile, so don't replace it
    if (to === 'new' && turn !== turns.recipe) to = 'pool';
    setMine([...mine, ...added]);
    const names = [...new Set(added)].map((id) => silhouettes[id].label).join(', ');
    if (to === 'new') {
      anything();
      pool = { shapes: [...new Set(added)], patterns: [] };
      surprise();
      notes.unshift(`Set up for art from ${names}. Press Surprise me for more, or pick Anything goes in the guide to clear the limits.`);
    } else if (to === 'pool') {
      pool.shapes = [...shapeIds, ...mine].filter((id) => pool.shapes.includes(id) || added.includes(id));
      syncControls();
      notes.unshift(`${names} added and picked for the next Surprise me.`);
    } else {
      let next = recipe;
      for (const id of new Set(added)) if (toPieces(next).length < MAX_PIECES) next = addPiece(next, id);
      if (next === recipe) { syncControls(); notes.unshift(`${names} added to your shapes, but this piece is full. Delete a shape first, or change one to it.`); }
      else {
        selected = next.pieces!.length - 1;
        tool = 'shapes';
        accept(next);
        notes.unshift(`${names} added. Drag it into place. To have Surprise me use it, pick it under Limit what Surprise me uses.`);
      }
    }
    say(notes.join(' '));
  }
  shapeInput.addEventListener('change', () => {
    const files = [...(shapeInput.files ?? [])];
    shapeInput.value = '';
    if (files.length) addShapes(files, shapeAim);
  });
  for (const btn of all('[data-own-add]')) btn.addEventListener('click', () => pickShape(btn.dataset.ownAdd as ShapeAim));

  const accept = (next: Recipe) => { recipe = next; tweak(); };
  $('[data-piece-jump]').addEventListener('click', () => {
    const title = $('[data-piece]'), header = $('[data-surprise]').closest<HTMLElement>('.group')!;
    // Clear the site header, plus the Surprise me block when it's pinned
    const top = getComputedStyle(header).position === 'sticky' ? 66 + header.offsetHeight : 80;
    openTab('shapes');
    title.focus({ preventScroll: true });
    scrollTo({ top: scrollY + title.parentElement!.getBoundingClientRect().top - top, behavior: calm() ? 'instant' : 'smooth' });
  });
  $('[data-piece]').addEventListener('change', (e) => {
    const { value } = e.target as HTMLSelectElement;
    selected = value === '' ? null : Number(value);
    if (selected !== null) tool = 'shapes';
    syncControls();
  });
  function changeShape(shape: ShapeId) { if (selected !== null) accept(changePiece(recipe, selected, { shape })); }
  for (const chip of all('[data-piece-to]')) chip.addEventListener('click', () => changeShape(chip.dataset.pieceTo as ShapeId));
  $('[data-piece-add]').addEventListener('click', () => {
    const from = pool.shapes.length ? pool.shapes : shapeIds, used = plan(recipe).art.groups.map((g) => g.shape);
    const fresh = from.filter((id) => !used.includes(id)), list = fresh.length ? fresh : from;
    const shape = list[Math.floor(Math.random() * list.length)], next = addPiece(recipe, shape);
    selected = next.pieces!.length - 1;
    tool = 'shapes';
    accept(next);
    say(`${silhouettes[shape].label} added. Pick a different shape for it from the list, or drag it into place.`);
  });
  function removeSelected() {
    if (selected === null) return;
    const { groups } = plan(recipe).art, name = silhouettes[groups[selected].shape].label;
    if (groups.length < 2) { say('A piece needs at least one shape. Add another before deleting this one.'); return; }
    const pieces = toPieces(recipe).filter((_, i) => i !== selected);
    selected = null;
    accept({ ...recipe, pieces });
    say(`${name} deleted. Undo brings it back.`);
  }
  $('[data-piece-pattern]').addEventListener('change', (e) => accept(changePiece(recipe, selected!, { pattern: (e.target as HTMLSelectElement).value as Recipe['patterns'][number] })));
  $('[data-piece-tiny]').addEventListener('change', (e) => accept(changePiece(recipe, selected!, { tiny: (e.target as HTMLSelectElement).value as ShapeId | 'mix' })));
  $('[data-piece-tiny-size]').addEventListener('input', (e) => {
    recipe = changePiece(recipe, selected!, { tinySize: Number((e.target as HTMLInputElement).value) });
    void preview();
  });
  $('[data-piece-near]').addEventListener('input', (e) => {
    recipe = changePiece(recipe, selected!, { near: Number((e.target as HTMLInputElement).value) });
    void preview();
  });
  $('[data-piece-all]').addEventListener('click', () => {
    const { pattern, options } = plan(recipe).art.groups[selected!], own = toPieces(recipe)[selected!];
    accept({ ...recipe, pieces: toPieces(recipe).map((p) => ({ ...p, pattern, ...(options.tiny ? { tiny: own.tiny ?? options.tiny[0], tinySize: own.tinySize } : {}) })) });
    say(`Every shape now uses ${patterns[pattern].label.toLowerCase()}.`);
  });
  $('[data-piece-done]').addEventListener('click', () => { selected = null; syncControls(); $('[data-piece]').focus({ preventScroll: true }); });
  $('[data-piece-color]').addEventListener('input', (e) => accept(changePiece(recipe, selected!, { color: (e.target as HTMLInputElement).value })));
  $('[data-piece-plain]').addEventListener('click', () => { accept(changePiece(recipe, selected!, { color: undefined })); $('[data-piece-color]').focus(); });
  for (const btn of all('[data-piece-do]')) btn.addEventListener('click', () => {
    if (selected === null) return;
    if (btn.dataset.pieceDo === 'remove') {
      removeSelected();
      if (selected === null) $('[data-piece]').focus();
      return;
    }
    const name = silhouettes[plan(recipe).art.groups[selected].shape].label, what = btn.dataset.pieceDo;
    if (what === 'copy') {
      const pieces = structuredClone(toPieces(recipe)), piece = pieces[selected], twin = structuredClone(piece);
      twin.at = [Math.min(0.95, piece.at[0] + 0.08), Math.min(0.95, piece.at[1] + 0.06)];
      selected = pieces.push(twin) - 1;
      say(`${name} copied.`);
      accept({ ...recipe, pieces });
      return;
    }
    const next = stackPiece(recipe, selected, what === 'front');
    selected = next.at;
    say(what === 'front' ? `${name} brought to the front.` : `${name} sent behind the others.`);
    accept(next.recipe);
  });
  $('[data-only="moved"]').addEventListener('click', () => { selected = null; say('Shapes are back where they started.'); accept({ ...recipe, pieces: null }); $('[data-piece]').focus(); });

  function tweak() {
    editor.cancel();
    syncControls();
    clearTimeout(pending);
    // Stop drawing the old settings right away
    run++;
    idle();
    // Repainting is instant; redrawing shapes waits for quick changes to settle
    pending = window.setTimeout(() => void show(), cached?.key === keyOf(plan(recipe)) ? 0 : 120);
  }

  /** Keep drawing the newest settings while a slider moves, then record the result once it rests. */
  async function preview() {
    syncControls();
    clearTimeout(pending);
    stale = true;
    if (drafting) return;
    drafting = true;
    let done = false, mine = 0;
    while (stale) {
      stale = false;
      done = await show({ draft: true });
      mine = run;
      await frame();
    }
    drafting = false;
    if (done && mine === run && !signal.aborted) pending = window.setTimeout(() => void show(), 150);
  }

  function surprise(set: Partial<Recipe> = {}) {
    recipe = { ...reroll(recipe, locks(), wishes(), photos[0]?.traits ?? null), ...set };
    if (!locks().layout) {
      selected = null;
      recipe.focus = { ...recipe.focus, at: middleOf(recipe) };
    }
    syncControls();
    say(`New piece: ${describe(recipe)}.`);
    void show({ animate: true, keep: true });
  }

  $('[data-surprise]').addEventListener('click', () => surprise());

  const vary = $<HTMLDialogElement>('[data-vary]'), varyGrid = $('[data-vary-grid]'), varySize = all('[data-vary-size]');
  let varyRun = 0;
  function useVariation(v: Variation, name: string) {
    vary.close();
    recipe = structuredClone(v.recipe);
    if (selected !== null && selected >= plan(recipe).art.groups.length) selected = null;
    syncControls();
    canvas.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    say(`${name}. The piece you started from is under Recent pieces.`);
    void show({ keep: true });
  }
  async function fillVary() {
    const id = ++varyRun, from = photos, bold = varySize.some((b) => b.dataset.varySize === 'big' && b.getAttribute('aria-pressed') === 'true');
    const nine = variations(recipe, locks(), wishes(), photos[0]?.traits ?? null, bold);
    const kept = all('[data-lock][aria-pressed="true"]').map((b) => b.textContent!.trim().toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
    $<HTMLButtonElement>('[data-vary-more]').disabled = !nine.length;
    $('[data-vary-note]').textContent = nine.length ? `Pick one to keep working from it. ${kept ? `Keeping ${kept}.` : 'To hold something still, close this and use Keep.'}`
      : 'Everything here is being kept. Close this and turn off a Keep button to see variations.';
    const { w, h } = plan(recipe).art, px = TILE_EDGE / Math.max(w, h);
    const tiles = nine.map((v, i) => {
      const li = document.createElement('li'), btn = document.createElement('button'), tile = document.createElement('canvas'), text = document.createElement('span');
      const name = v.changes.join(' · ');
      btn.type = 'button';
      btn.setAttribute('aria-busy', 'true');
      btn.setAttribute('aria-label', `Variation ${i + 1}: ${v.changes.join(', ')}`);
      tile.width = Math.round(w * px); tile.height = Math.round(h * px);
      text.textContent = name;
      btn.append(tile, text);
      btn.addEventListener('click', () => useVariation(v, name));
      li.append(btn);
      return { btn, tile };
    });
    varyGrid.replaceChildren(...tiles.map((t) => t.btn.parentElement!));
    const live = () => id === varyRun, drawn = new Map(cached ? [[cached.key, cached.marks]] : []);
    let rested = performance.now();
    const rest = async () => {
      if (performance.now() - rested > 30) { await frame(); rested = performance.now(); }
      return live();
    };
    for (const [i, { btn, tile }] of tiles.entries()) {
      if (!await rest()) return;
      try {
        const piece = plan(nine[i].recipe), key = keyOf(piece), marks = drawn.get(key) ?? await makeMarks(piece.art, rest);
        if (!marks) return;
        drawn.set(key, marks);
        const painter = createPainter(tile.getContext('2d')!, piece, marks, px, photosFor(nine[i].recipe, from));
        for (let done = 0; done < painter.total; done += BATCH) {
          painter.draw(done, Math.min(painter.total, done + BATCH));
          if (!await rest()) return;
        }
        painter.finish();
        btn.removeAttribute('aria-busy');
      } catch (e) {
        console.error(e);
        btn.parentElement!.remove();
      }
    }
  }
  $('[data-vary-open]').addEventListener('click', () => { vary.showModal(); $('#vary-title').focus(); void fillVary(); });
  $('[data-vary-more]').addEventListener('click', () => void fillVary());
  for (const btn of varySize) btn.addEventListener('click', () => {
    for (const b of varySize) b.setAttribute('aria-pressed', String(b === btn));
    void fillVary();
  });
  $('[data-vary-close]').addEventListener('click', () => vary.close());
  vary.addEventListener('click', (e) => {
    // Gaps between the tiles report the dialog too, so check for the backdrop itself
    const box = vary.getBoundingClientRect();
    if (e.target === vary && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)) vary.close();
  });
  vary.addEventListener('close', () => { varyRun++; varyGrid.replaceChildren(); });

  for (const btn of all('[data-lock]')) btn.addEventListener('click', () => {
    btn.setAttribute('aria-pressed', String(btn.getAttribute('aria-pressed') !== 'true'));
    syncKeep();
  });
  function syncKeep() {
    const named = (on: boolean) => all('[data-lock]').filter((b) => (b.getAttribute('aria-pressed') === 'true') === on).map((b) => b.textContent!.trim().toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
    const kept = named(true), rest = named(false);
    $('[data-keep-note]').textContent = !kept ? 'Keep the parts you like. Surprise me changes the rest.'
      : !rest ? 'Everything is kept, so Surprise me has nothing to change.'
      : `Keeping ${kept}. Surprise me will change ${rest}.`;
  }
  buildBtn.addEventListener('click', () => {
    if (building) { stopRequested = true; return; }
    recipe.stop = 1;
    void show({ animate: true });
  });
  lookSel.addEventListener('change', () => {
    if (lookSel.value === 'any') { syncControls(); return; }
    recipe.look = lookSel.value as Recipe['look'];
    tweak();
  });
  layoutSel.addEventListener('change', () => {
    if (layoutSel.value === 'any') return;
    recipe.layout = layoutSel.value as Recipe['layout'];
    recipe.pieces = null;
    tweak();
  });
  backdropSel.addEventListener('change', () => {
    recipe.backdrop = backdropSel.value as Recipe['backdrop'];
    tweak();
  });
  function recolor() {
    const palette = paletteFor(recipe.mood, recipe.source, photos[0]?.traits ?? null, recipe.seeds.color);
    if (locks().ground) Object.assign(recipe, keepGround(recipe, palette));
    else Object.assign(recipe, { palette, ownBackground: false, ground: { kind: recipe.ground.kind, angle: recipe.ground.angle } });
    tweak();
  }
  moodSel.addEventListener('change', () => {
    if (moodSel.value === 'any') return;
    recipe.mood = moodSel.value === 'photo' && photos[0] ? moodForPhoto(photos[0].traits) : (moodSel.value as MoodId);
    recolor();
  });
  sourceSel.addEventListener('change', () => {
    recipe.source = sourceSel.value as Recipe['source'];
    if (recipe.source !== 'palette') recipe.photoAmount ||= 0.6;
    recolor();
  });
  for (const input of all<HTMLInputElement>('[data-dial]')) input.addEventListener('input', () => {
    recipe[input.dataset.dial as 'density'] = Number(input.value);
    // The number of copies only applies to a fresh layout
    if (input.dataset.dial === 'symmetry') recipe.pieces = null;
    void preview();
  });
  const toggle = <T extends string>(ids: T[], on: T[], id: string) => ids.filter((x) => (x === id) !== on.includes(x));
  function toggleShape(id: string) { pool.shapes = toggle([...shapeIds, ...mine], pool.shapes, id); syncControls(); }
  for (const chip of all('[data-pick]')) chip.addEventListener('click', () => {
    const { pick, id } = chip.dataset;
    if (pick === 'shapes') toggleShape(id!);
    else { pool.patterns = toggle(patternIds, pool.patterns, id!); syncControls(); }
  });
  for (const btn of all('[data-clear]')) btn.addEventListener('click', () => {
    const kind = btn.dataset.clear as 'shapes' | 'patterns';
    pool[kind] = [];
    syncControls();
    $(`[data-pick="${kind}"]`).focus();
  });
  for (const swatch of all<HTMLInputElement>('[data-swatch]')) swatch.addEventListener('input', () => {
    const [group, i] = swatch.dataset.swatch!.split('-');
    recipe.palette = structuredClone(recipe.palette);
    if (group === 'bg') { recipe.palette.bg = [...backgroundOf(recipe).pair]; recipe.ownBackground = true; }
    recipe.palette[group as 'bg' | 'inks'][Number(i)] = swatch.value;
    tweak();
  });

  /* ---------- Format ---------- */

  function resize(width: number, height: number) {
    const size = fitSize(width, height);
    Object.assign(recipe, size);
    if (size.width !== width || size.height !== height) say(`Adjusted to ${size.width} × ${size.height} in to stay inside the size limits.`);
    tweak();
  }
  formatSel.addEventListener('change', () => {
    if (formatSel.value === 'custom') { $('[data-custom]').hidden = false; $('[data-w]').focus(); return; }
    const [a, b] = formatSel.value.split('x').map(Number);
    const wide = recipe.width > recipe.height;
    resize(wide ? b : a, wide ? a : b);
  });
  $('[data-turn]').addEventListener('click', () => resize(recipe.height, recipe.width));
  for (const sel of ['[data-w]', '[data-h]']) $(sel).addEventListener('change', () => {
    const w = $<HTMLInputElement>('[data-w]').valueAsNumber, h = $<HTMLInputElement>('[data-h]').valueAsNumber;
    if (w > 0 && h > 0) resize(w, h);
    else syncControls();
  });

  /* ---------- Background and photo ---------- */

  /** Use the photo here: any that isn't showing yet, or the one being adjusted. */
  function place(use: 'page' | 'shape') {
    const idle = [0, 1].filter((i) => photos[i] && recipe.layers[i].use === 'guide');
    const chosen = idle.length ? idle : [layer];
    recipe = { ...recipe, layers: recipe.layers.map((l, i) => (chosen.includes(i) ? { ...l, use } : l)) as Recipe['layers'] };
    if (use === 'page') say('Your photo is the background. If the art hides too much of it, lower Pattern strength or Line opacity.');
    else say(`Your photo fills the shapes.${showInside()}`);
    tweak();
  }
  /** Beads cover a photo inside the shapes, so switch to a look that shows it. */
  function showInside() {
    if (recipe.look !== 'beads') return '';
    recipe.look = 'lines';
    lookSel.value = 'any';
    return ` Look changed to ${looks.lines} so it shows.`;
  }
  function lift(use: 'page' | 'shape') {
    recipe = { ...recipe, layers: recipe.layers.map((l) => (l.use === use ? { ...l, use: 'guide' } : l)) as Recipe['layers'] };
  }
  fillSel.addEventListener('change', () => {
    if (fillSel.value === 'photo') { place('page'); return; }
    lift('page');
    recipe.ground = { ...recipe.ground, kind: fillSel.value as Recipe['ground']['kind'] };
    tweak();
  });
  insideSel.addEventListener('change', () => {
    if (insideSel.value === 'photo') { place('shape'); return; }
    lift('shape');
    tweak();
  });
  $('[data-bg-plain]').addEventListener('click', () => {
    recipe = { ...recipe, ownBackground: false, ground: { kind: recipe.ground.kind, angle: recipe.ground.angle } };
    recipe.palette = { ...recipe.palette, bg: paletteFor(recipe.mood, recipe.source, photos[0]?.traits ?? null, recipe.seeds.color).bg };
    tweak();
    fillSel.focus();
  });

  /** Where a new photo goes. "swap" takes over the old one's place; null starts a new piece. */
  type Aim = 'page' | 'shape' | 'guide' | 'swap' | null;
  let adding: 0 | 1 = 0, aim: Aim = null;
  /** Counts what was picked last, so a slow file can't land on top of a newer choice */
  const turns = { photo: [0, 0], recipe: 0 };
  function dropLoads() { turns.photo[0]++; turns.photo[1]++; turns.recipe++; }
  function pickPhoto(to: Aim, slot: 0 | 1 = 0) {
    adding = slot;
    aim = to;
    photoInput.click();
  }
  async function addPhoto(file: File, slot: 0 | 1 = 0, to: Aim = null) {
    const turn = ++turns.photo[slot];
    turns.recipe++;
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
      if (turn !== turns.photo[slot]) { bitmap.close(); return; }
    } catch {
      if (turn === turns.photo[slot]) say(`This browser can't open ${file.name}. Try a JPEG or PNG.`);
      return;
    }
    const k = 96 / Math.max(bitmap.width, bitmap.height);
    const small = document.createElement('canvas');
    small.width = Math.max(8, Math.round(bitmap.width * k)); small.height = Math.max(8, Math.round(bitmap.height * k));
    const sctx = small.getContext('2d', { willReadFrequently: true })!;
    // White behind transparent graphics, so empty areas don't read as black
    sctx.fillStyle = 'white';
    sctx.fillRect(0, 0, small.width, small.height);
    sctx.drawImage(bitmap, 0, 0, small.width, small.height);
    const traits = readPhoto(sctx.getImageData(0, 0, small.width, small.height).data, small.width, small.height);

    const ref = slot ? 'photo2' : 'photo', added = { name: file.name, bitmap, traits };
    // A reopened recipe waiting for this photo should come back exactly, not reroll
    const waiting = (['photo', 'photo2'] as const).findIndex((k, i) => !photos[i] && recipe[k]?.name === file.name);
    if (waiting >= 0) {
      photos = waiting ? [photos[0], added] : [added, photos[1]];
      moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = !photos[0];
      say(`${file.name} added back to the piece.`);
      tweak();
      return;
    }
    openTab('photo');
    panel.style.minHeight = '';
    const replacing = !!photos[0];
    photos = slot ? [photos[0], added] : [added, photos[1]];
    recipe = { ...recipe, [ref]: { name: file.name, spots: traits.spots }, strokes: recipe.strokes.filter((s) => s.on !== ref) };
    layer = slot;
    if (to === 'swap') {
      recipe.layers = recipe.layers.map((l, i) => (i === slot ? { ...l, x: 0, y: 0, zoom: 1 } : l)) as Recipe['layers'];
      say(`Swapped in ${file.name}. Your other settings stay the same.`);
      if (!slot && recipe.source !== 'palette' && !locks().color) recolor(); else tweak();
      return;
    }
    if (slot) {
      // The first photo has to be on the page for the two to blend
      const [first] = recipe.layers;
      recipe.layers = [first.use === 'guide' ? { ...first, use: 'page' } : first, plainMix().layers[1]];
      say(`${file.name} added. It fades into your first photo.`);
      tweak();
      return;
    }
    moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = false;
    if (to) {
      const shown = to === 'page' || to === 'shape';
      recipe.layers = [{ ...plainMix().layers[0], use: shown ? to : 'guide' }, recipe.layers[1]];
      if (shown) {
        // Leave the line work as it is
        Object.assign(recipe, { source: 'palette', photoAmount: 0 });
        say(to === 'page' ? `${file.name} is the background. If the art hides too much of it, lower Pattern strength or Line opacity.` : `${file.name} fills the shapes.${showInside()}`);
        tweak();
      } else {
        recipe.source = 'photo';
        recipe.photoAmount ||= 0.6;
        say(`Colors now come from ${file.name}.`);
        recolor();
      }
      return;
    }
    recipe.photoAmount ||= 0.6;
    if (!locks().ground || !replacing) recipe.layers = [plainMix().layers[0], recipe.layers[1]];
    if (locks().layout && !locks().ground) Object.assign(recipe, restyle(recipe, 'over', traits, false));
    if (!locks().color) recipe.source = 'photo';
    moodSel.value = 'photo';
    surprise();
  }
  photoInput.addEventListener('change', () => {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (file) void addPhoto(file, photos[0] ? adding : 0, aim);
  });
  const photoFor = $<HTMLSelectElement>('[data-photo-for]');
  $('[data-photo-pick]').addEventListener('click', () => {
    if (photos[0]) pickPhoto('swap', layer);
    else pickPhoto(photoFor.value === 'new' ? null : (photoFor.value as Aim));
  });
  $('[data-photo-pick2]').addEventListener('click', () => pickPhoto(null, 1));
  $('[data-to-photo]').addEventListener('click', () => { openTab('photo'); $('[data-photo-pick]').focus({ preventScroll: true }); });
  $('[data-photo-clear]').addEventListener('click', () => {
    dropLoads();
    const plain = plainMix(), gone = layer, pick = $('[data-photo-pick]');
    const before = pick.getBoundingClientRect().top;
    // Keep the page as tall as it was, so the button stays under the pointer
    panel.style.minHeight = `${panel.offsetHeight}px`;
    const strokes = recipe.strokes.filter((s) => s.on !== (gone ? 'photo2' : 'photo'));
    say('Photo removed.');
    if (photos[1]) {
      // The remaining photo becomes the first one
      if (!gone) { photos = [photos[1], null]; recipe.photo = recipe.photo2; recipe.layers = [recipe.layers[1], plain.layers[1]]; }
      else { photos = [photos[0], null]; recipe.layers = [recipe.layers[0], plain.layers[1]]; }
      recipe.strokes = strokes.map((s) => (s.on === 'photo2' ? { ...s, on: 'photo' } : s));
      recipe.photo2 = null;
      layer = 0;
      tweak();
    } else {
      photos = [null, null];
      Object.assign(recipe, { photo: null, photo2: null, layers: plain.layers, lines: plain.lines, strokes, source: 'palette' });
      if (moodSel.value === 'photo') moodSel.value = 'any';
      moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = true;
      recolor();
    }
    pick.focus({ preventScroll: true });
    scrollBy({ top: pick.getBoundingClientRect().top - before, behavior: 'instant' });
  });
  for (const btn of all('[data-layer]')) btn.addEventListener('click', () => { layer = Number(btn.dataset.layer) as 0 | 1; syncControls(); });
  styleSel.addEventListener('change', () => {
    if (styleSel.value === 'any' || !photos[0]) return;
    Object.assign(recipe, restyle(recipe, styleSel.value as Style, photos[0].traits, lookSel.value === 'any'));
    layer = 0;
    tweak();
  });
  for (const input of all<HTMLInputElement | HTMLSelectElement>('[data-set]')) input.addEventListener('input', () => {
    // A fresh copy, so earlier states kept for undo don't change
    recipe = structuredClone(recipe);
    const [to, key] = holder(input.dataset.set!);
    to[key] = input.type === 'range' ? Number(input.value) : input.value;
    if (input.type === 'range') void preview(); else tweak();
  });

  /* ---------- Canvas tools ---------- */

  const overlay = $('[data-overlay]');
  const brushEls = { brushOn: $<HTMLSelectElement>('[data-brush-on]'), brushSize: $<HTMLInputElement>('[data-brush-size]'), brushMode: $<HTMLSelectElement>('[data-brush-mode]') };
  const warpEls = { kind: $<HTMLSelectElement>('[data-warp-kind]'), size: $<HTMLInputElement>('[data-warp-size]') };
  const editor = startEditor(overlay, {
    recipe: () => recipe,
    live: () => live,
    shown: (r) => shownFor(r, photos),
    flip: () => { if (live && live.canvas !== canvas) canvas.getContext('2d')!.drawImage(live.canvas, 0, 0); },
    draft: (r) => { recipe = r; void preview(); },
    commit: accept,
    tool: () => tool,
    layer: () => layer,
    brush: () => ({ on: brushEls.brushOn.value as Stroke['on'], back: brushEls.brushMode.value === 'back', size: Number(brushEls.brushSize.value) }),
    warp: () => ({ kind: warpEls.kind.value as Warp['kind'], size: Number(warpEls.size.value) }),
    selected: () => selected,
    select: (i) => {
      if (i !== null) openTab('shapes');
      if (i === selected && tool !== 'view') return;
      const swapped = (selected === null) !== (i === null);
      selected = i;
      if (tool === 'view') { tool = 'shapes'; syncControls(); } else syncPiece();
      if (swapped) reveal();
    },
    empty: () => openTab('background'),
    remove: removeSelected,
    say,
  });
  const hints: Record<Tool, string> = {
    view: '', shapes: 'Click a shape to select it, then drag to move. The corner resizes and the top dot turns.',
    photo: 'Drag to move the photo. Zoom is under Photo.', brush: 'Paint over the picture to fade it away.',
    focus: 'Click or drag to set where the eye should land. The rest gets quieter.',
    warp: 'Drag on the picture to bend it. Swirl, swell and pinch keep going while you hold.',
  };
  for (const btn of all('[data-tool]')) btn.addEventListener('click', () => {
    tool = tool === btn.dataset.tool ? 'view' : (btn.dataset.tool as Tool);
    if (tool === 'brush' && brushEls.brushOn.value === 'lines' && shownFor(recipe, photos).length && !recipe.strokes.length) {
      const id = recipe.layers[layer].use !== 'guide' && layer ? 'photo2' : 'photo';
      if (!brushEls.brushOn.querySelector<HTMLOptionElement>(`[value="${id}"]`)!.disabled) brushEls.brushOn.value = id;
    }
    if (tool === 'photo') openTab('photo');
    if (tool === 'focus' && !recipe.focus.amount) accept({ ...recipe, focus: { ...recipe.focus, at: middleOf(recipe, selected ?? 0), amount: FOCUS } });
    else syncControls();
    say(hints[tool]);
  });
  $('[data-only="focused"]').addEventListener('click', () => {
    tool = 'shapes';
    say('Focal point removed.');
    accept({ ...recipe, focus: { ...recipe.focus, amount: 0 } });
    $('[data-tool="focus"]').focus();
  });
  $('[data-only="strokes"]').addEventListener('click', () => { say('Brush fades cleared.'); accept({ ...recipe, strokes: [] }); $('[data-tool="brush"]').focus(); });

  $('[data-only="warped"]').addEventListener('click', () => { say('Warps cleared.'); accept({ ...recipe, warps: [] }); $('[data-tool="warp"]').focus(); });

  /* ---------- Signature ---------- */

  const pad = $<HTMLCanvasElement>('[data-sign]');
  let pen: number[] | null = null, penId = 0;
  function savedSign(): number[][] | null {
    try { const v = JSON.parse(localStorage.getItem(SIGN_KEY) ?? 'null'); return Array.isArray(v) && v.length ? v : null; } catch { return null; }
  }
  function drawSign() {
    const c = pad.getContext('2d')!;
    c.clearRect(0, 0, pad.width, pad.height);
    c.strokeStyle = getComputedStyle(pad).color;
    c.lineWidth = 4;
    c.lineCap = c.lineJoin = 'round';
    for (const s of [...recipe.finish.sign, ...(pen ? [pen] : [])]) {
      c.beginPath();
      for (let i = 0; i < s.length; i += 2) c.lineTo(s[i] * pad.width, s[i + 1] * pad.width);
      c.stroke();
    }
  }
  const signAt = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect(), fix = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1e4) / 1e4;
    return [fix((e.clientX - r.left) / r.width), fix((e.clientY - r.top) / r.width)];
  };
  pad.addEventListener('pointerdown', (e) => { if (pen) return; pad.setPointerCapture(e.pointerId); penId = e.pointerId; pen = [...signAt(e), ...signAt(e)]; drawSign(); });
  pad.addEventListener('pointermove', (e) => { if (pen && e.pointerId === penId && pen.length < 600) { pen.push(...signAt(e)); drawSign(); } });
  const setSign = (sign: number[][]) => accept({ ...recipe, finish: { ...recipe.finish, sign } });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) pad.addEventListener(type, (e) => {
    if (!pen || e.pointerId !== penId) return;
    const sign = [...recipe.finish.sign, pen].slice(0, 60);
    pen = null;
    try { localStorage.setItem(SIGN_KEY, JSON.stringify(sign)); } catch { /* storage is off; the piece still keeps it */ }
    setSign(sign);
  });
  $('[data-only="signed"]').addEventListener('click', () => { setSign([]); $('[data-only="resign"]').focus(); });
  $('[data-only="resign"]').addEventListener('click', () => { setSign(savedSign() ?? []); $('[data-only="signed"]').focus(); });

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

  /* ---------- Guide ---------- */

  const guide = $<HTMLDialogElement>('[data-guide]'), hello = $('[data-hello]');
  function greeted() {
    hello.hidden = true;
    try { localStorage.setItem(GUIDE_KEY, '1'); } catch { /* storage is off; the hint shows again next time */ }
  }
  try { hello.hidden = localStorage.getItem(GUIDE_KEY) !== null; } catch { hello.hidden = false; }
  $('[data-hello-close]').addEventListener('click', () => { greeted(); $('[data-guide-open]').focus(); });
  $('[data-guide-open]').addEventListener('click', () => { greeted(); guide.showModal(); $('#guide-title').focus(); });
  $('[data-guide-close]').addEventListener('click', () => guide.close());
  // Only the backdrop reports the dialog itself as the target
  guide.addEventListener('click', (e) => { if (e.target === guide) guide.close(); });

  const setKeep = (...ids: string[]) => {
    for (const btn of all('[data-lock]')) btn.setAttribute('aria-pressed', String(ids.includes(btn.dataset.lock!)));
    syncKeep();
  };
  function anything() {
    setKeep();
    pool = { shapes: [], patterns: [] };
    for (const sel of [lookSel, layoutSel, moodSel, styleSel]) sel.value = 'any';
  }
  const tries: Record<string, () => void> = {
    skull() {
      anything();
      pool = { shapes: ['skull'], patterns: ['flow'] };
      lookSel.value = 'lines'; layoutSel.value = 'hero';
      surprise({ density: 0.75, scale: 0.8, chaos: 0.35, backdrop: 'contour' });
      say('Set up for line-art skulls. Press Surprise me for more, or pick Anything goes in the guide to clear the limits.');
    },
    mandala() {
      anything();
      pool = { shapes: ['eye', 'moth', 'heart'], patterns: [] };
      lookSel.value = 'beads'; layoutSel.value = 'kaleidoscope'; moodSel.value = 'electric';
      surprise({ symmetry: 12 });
      say('Set up for mandalas. Drag Symmetry to change the points, or pick Anything goes in the guide to clear the limits.');
    },
    collage() {
      anything();
      styleSel.value = 'fade';
      pickPhoto(null);
    },
    tiny() {
      anything();
      pool = { shapes: ['skull', 'moth'], patterns: ['tiny'] };
      lookSel.value = 'lines'; layoutSel.value = 'hero';
      surprise({ density: 0.7, scale: 0.8, chaos: 0.35 });
      openTab('shapes');
      say('A big shape made of tiny ones. Click it, then change Made of to try something else.');
    },
    shape() { pickShape('new'); },
    recolor() {
      setKeep('layout', 'shapes');
      moodSel.value = 'any';
      surprise();
      say('Same art, new colors. Composition and Shapes are kept, so Surprise me keeps changing just the colors.');
    },
    open() { anything(); surprise(); },
  };
  for (const btn of all('[data-try]')) btn.addEventListener('click', () => {
    guide.close();
    scrollTo({ top: 0, behavior: 'instant' });
    tries[btn.dataset.try!]();
  });

  /* ---------- Saving ---------- */

  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  const fileName = (r: Recipe) => `art-${r.mood}-${r.seeds.layout}-${r.width}x${r.height}in`;

  async function savePrint() {
    // Work from copies: the visitor can keep playing while the file renders
    const piece = structuredClone(recipe), source = photosFor(piece, [...photos]);
    const big = document.createElement('canvas');
    big.width = Math.round(piece.width * DPI);
    big.height = Math.round(piece.height * DPI);
    saveBtn.disabled = true;
    try {
      const ctx = big.getContext('2d');
      if (!ctx) throw new Error('No canvas');
      const art = plan(piece), marks = await marksFor(art, () => true);
      const painter = createPainter(ctx, art, marks!, big.width / art.art.w, source, true);
      const goal = Math.round(painter.total * piece.stop);
      let told = -1;
      for (let i = 0; i < goal;) {
        const until = performance.now() + 60;
        while (i < goal && performance.now() < until) { const end = Math.min(goal, i + BATCH); painter.draw(i, end); i = end; }
        const quarter = Math.floor((i / goal) * 4) * 25;
        if (quarter !== told) { told = quarter; say(`Drawing at full size: ${quarter}%`); }
        await frame();
      }
      painter.finish();
      // Oversized canvases go blank instead of throwing; the background is always opaque
      if (ctx.getImageData(0, 0, 1, 1).data[3] === 0) throw new Error('Canvas too large');
      painter.free();
      say('Writing the file…');
      const png = await new Promise<Blob | null>((done) => big.toBlob(done, 'image/png'));
      if (!png) throw new Error('No image data');
      download(await withDpi(png, DPI), `${fileName(piece)}.png`);
      say(`Saved: ${piece.width} × ${piece.height} in, ${big.width} × ${big.height} px, ${DPI} DPI.`);
    } catch {
      say("This device couldn't make a file that large. Try a smaller size or a desktop browser.");
    } finally {
      big.width = big.height = 0;
      saveBtn.disabled = false;
    }
  }
  saveBtn.addEventListener('click', () => void savePrint());

  $('[data-recipe-save]').addEventListener('click', () => {
    download(new Blob([recipeText(recipe)], { type: 'application/json' }), `${fileName(recipe)}.json`);
    say(recipe.photo ? 'Recipe saved. Keep your photos too: the recipe only stores their names.' : 'Recipe saved.');
  });
  const recipeInput = $<HTMLInputElement>('[data-recipe]');
  $('[data-recipe-open]').addEventListener('click', () => recipeInput.click());
  recipeInput.addEventListener('change', async () => {
    const file = recipeInput.files?.[0];
    recipeInput.value = '';
    if (!file) return;
    dropLoads();
    const turn = turns.recipe, opened = file.size > MAX_FILE ? null : parseRecipe(await file.text().catch(() => ''));
    if (turn !== turns.recipe) return;
    if (!opened) { say(`${file.name} isn't an art recipe.`); return; }
    recipe = opened;
    setMine([...mine, ...ownIn(opened)]);
    pool = { shapes: [...opened.shapes], patterns: [...opened.patterns] };
    photos = [photos[0]?.name === recipe.photo?.name ? photos[0] : null, photos[1]?.name === recipe.photo2?.name ? photos[1] : null];
    layer = 0;
    selected = null;
    moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = !photos[0];
    moodSel.value = photos[0] ? 'photo' : 'any';
    lookSel.value = layoutSel.value = styleSel.value = 'any';
    syncControls();
    const missing = [recipe.photo, recipe.photo2].filter((ref, i) => ref && !photos[i]).map((ref) => ref!.name);
    say(missing.length ? `Recipe opened. Add ${missing.join(' and ')} to complete it.` : 'Recipe opened.');
    void show({ keep: true });
  });

  try {
    const saved = JSON.parse(localStorage.getItem(SHAPES_KEY) ?? '[]');
    setMine((Array.isArray(saved) ? saved : []).flatMap((v) => addOwn(v) ?? []));
  } catch { setMine([]); }
  syncControls();
  void show({ animate: true, keep: true });

  return () => {
    gone.abort();
    run++;
    varyRun++;
    clearTimeout(pending);
    dropLoads();
    editor.cancel();
  };
}

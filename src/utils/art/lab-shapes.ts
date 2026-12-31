import { addPiece } from './edit';
import { frame, toggle, type Lab } from './lab-state';
import { readShape } from './own';
import { toPieces } from './plan';
import { MAX_PIECES } from './recipe';
import { addOwn, MAX_OWN, shapeIds, silhouettes, type ShapeId } from './silhouettes';

const SHAPES_KEY = 'art-lab-shapes';

/** Shapes the visitor uploads. `change` turns the selected shape into one. */
export function startShapes(lab: Lab, change: (id: ShapeId) => void) {
  const { $, all, signal, say, accept, surprise, anything, turns } = lab, syncControls = lab.sync;
  const shapeInput = $<HTMLInputElement>('[data-own-file]');
  type ShapeAim = 'canvas' | 'pool' | 'new';
  let shapeAim: ShapeAim = 'canvas';
  function pickShape(to: ShapeAim) { shapeAim = to; shapeInput.click(); }

  function setMine(ids: ShapeId[]) {
    lab.mine = [...new Set(ids)];
    lab.pool.shapes = lab.pool.shapes.filter((id) => shapeIds.includes(id) || lab.mine.includes(id));
    // Copies of a built-in button carry its styles and state
    const chip = (sel: string, id: ShapeId) => {
      const el = $(sel).cloneNode() as HTMLElement;
      el.textContent = silhouettes[id].label;
      return el;
    };
    $('[data-own-pool]').replaceChildren(...lab.mine.map((id) => {
      const pick = chip('[data-pick="shapes"]', id), drop = pick.cloneNode() as HTMLElement, both = document.createElement('span');
      pick.dataset.id = id;
      pick.addEventListener('click', () => toggleShape(id));
      drop.removeAttribute('data-pick');
      drop.removeAttribute('data-id');
      drop.removeAttribute('aria-pressed');
      drop.textContent = '✕';
      drop.setAttribute('aria-label', `Remove ${silhouettes[id].label} from your shapes`);
      drop.addEventListener('click', () => {
        setMine(lab.mine.filter((x) => x !== id));
        syncControls();
        $('[data-own-add="pool"]').focus();
        say(`${silhouettes[id].label} removed from your shapes. Art that uses it keeps it.`);
      });
      both.className = 'own';
      both.append(pick, drop);
      return both;
    }));
    $('[data-own-piece]').replaceChildren(...lab.mine.map((id) => {
      const to = chip('[data-piece-to]', id);
      to.dataset.pieceTo = id;
      to.addEventListener('click', () => change(id));
      return to;
    }));
    for (const el of all('[data-own-pool], [data-own-piece]')) el.hidden = !lab.mine.length;
    try { localStorage.setItem(SHAPES_KEY, JSON.stringify(lab.mine.map((id) => ({ label: silhouettes[id].label, path: silhouettes[id].path })))); } catch { /* storage is off or full; they last until the page closes */ }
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
      if (lab.mine.length + added.length >= MAX_OWN) { notes.push(`You can keep ${MAX_OWN} shapes. Remove one to add another.`); break; }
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
    setMine([...lab.mine, ...added]);
    const names = [...new Set(added)].map((id) => silhouettes[id].label).join(', ');
    if (to === 'new') {
      anything();
      lab.pool = { shapes: [...new Set(added)], patterns: [] };
      surprise();
      notes.unshift(`Set up for art from ${names}. Press Surprise me for more, or pick Anything goes in the guide to clear the limits.`);
    } else if (to === 'pool') {
      lab.pool.shapes = [...shapeIds, ...lab.mine].filter((id) => lab.pool.shapes.includes(id) || added.includes(id));
      syncControls();
      notes.unshift(`${names} added and picked for the next Surprise me.`);
    } else {
      let next = lab.recipe;
      for (const id of new Set(added)) if (toPieces(next).length < MAX_PIECES) next = addPiece(next, id);
      if (next === lab.recipe) { syncControls(); notes.unshift(`${names} added to your shapes, but this piece is full. Delete a shape first, or change one to it.`); }
      else {
        lab.selected = next.pieces!.length - 1;
        lab.tool = 'shapes';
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

  function toggleShape(id: string) { lab.pool.shapes = toggle([...shapeIds, ...lab.mine], lab.pool.shapes, id); syncControls(); }
  function restoreShapes() {
    try {
      const saved = JSON.parse(localStorage.getItem(SHAPES_KEY) ?? '[]');
      setMine((Array.isArray(saved) ? saved : []).flatMap((v) => addOwn(v) ?? []));
    } catch { setMine([]); }
  }

  return { setMine, restoreShapes, toggleShape, addShapes, pickShape };
}

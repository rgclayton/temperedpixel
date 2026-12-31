import { addPiece, changePiece, stackPiece } from './edit';
import { allowed, type Lab } from './lab-state';
import { pinnedHeight } from './lab-touch';
import { patterns } from './patterns';
import { plan, toPieces } from './plan';
import { MAX_PIECES, type Recipe } from './recipe';
import { shapeIds, silhouettes, type ShapeId } from './silhouettes';

/** The settings for one selected shape */
export function startPiece(lab: Lab) {
  const { $, all, say, accept, openTab, calm } = lab, syncControls = lab.sync, { preview } = lab;
  function syncPiece() {
    const { art, colors, near } = plan(lab.recipe), names = new Map<string, number>();
    const sel = $<HTMLSelectElement>('[data-piece]');
    const options = art.groups.map(({ shape, spots }, i) => {
      const n = (names.get(shape) ?? 0) + 1;
      names.set(shape, n);
      return new Option(`${silhouettes[shape].label}${n > 1 ? ` ${n}` : ''}${spots.length > 1 ? ` (ring of ${spots.length})` : ''}`, String(i));
    });
    sel.replaceChildren(new Option('Whole piece', ''), ...options);
    if (lab.selected !== null && !art.groups[lab.selected]) lab.selected = null;
    sel.value = lab.selected === null ? '' : String(lab.selected);
    $('[data-only="piece"]').hidden = $('[data-piece-jump]').hidden = lab.selected === null;
    $('[data-only="no-piece"]').hidden = lab.selected !== null;
    $<HTMLButtonElement>('[data-piece-add]').disabled = art.groups.length >= MAX_PIECES;
    if (lab.selected === null) return;
    const group = art.groups[lab.selected], own = lab.recipe.pieces?.[lab.selected];
    for (const chip of all('[data-piece-to]')) chip.setAttribute('aria-pressed', String(chip.dataset.pieceTo === group.shape));
    $('[data-piece-name]').textContent = `Change ${options[lab.selected].text} to`;
    const pattern = $<HTMLSelectElement>('[data-piece-pattern]');
    pattern.value = group.pattern;
    for (const o of pattern.options) o.disabled = !allowed(lab.recipe.look, o.value);
    const { tiny } = group.options, made = $<HTMLSelectElement>('[data-piece-tiny]');
    $('[data-tiny]').hidden = !tiny;
    if (tiny) {
      made.replaceChildren(new Option('A mix', 'mix'), ...[...new Set([...lab.mine, ...tiny.filter((id) => !shapeIds.includes(id)), ...shapeIds])].map((id) => new Option(silhouettes[id].label, id)));
      made.value = own?.tiny === 'mix' ? 'mix' : tiny[0];
      const tinySize = own?.tinySize ?? 0.5;
      $<HTMLInputElement>('[data-piece-tiny-size]').value = String(tinySize);
      $('[data-out="tinySize"]').textContent = `${Math.round(tinySize * 100)}%`;
    }
    $('[data-piece-near-row]').hidden = !near;
    if (near) {
      const n = near[lab.selected];
      $<HTMLInputElement>('[data-piece-near]').value = String(n);
      $('[data-out="near"]').textContent = n < 0.34 ? 'Far' : n < 0.67 ? 'Middle' : 'Near';
    }
    $('[data-piece-all]').hidden = art.groups.length < 2;
    $<HTMLInputElement>('[data-piece-color]').value = own?.color ?? colors.inks[0];
    $('[data-piece-plain]').hidden = !own?.color;
    $<HTMLButtonElement>('[data-piece-do="copy"]').disabled = art.groups.length >= MAX_PIECES;
    $<HTMLButtonElement>('[data-piece-do="remove"]').disabled = art.groups.length < 2;
    $<HTMLButtonElement>('[data-piece-do="back"]').disabled = lab.selected === 0 && !near;
    $<HTMLButtonElement>('[data-piece-do="front"]').disabled = lab.selected === art.groups.length - 1 && !near;
  }

  $('[data-piece-jump]').addEventListener('click', () => {
    const title = $('[data-piece]'), stage = $('[data-stage]'), header = $('[data-surprise]').closest<HTMLElement>('.group')!;
    // Clear the site header, plus the picture or the Surprise me block when it's pinned
    const sticks = (el: HTMLElement) => getComputedStyle(el).position === 'sticky';
    const top = sticks(header) ? 66 + header.offsetHeight : sticks(stage) ? 80 + pinnedHeight(stage) : 80;
    openTab('shapes');
    title.focus({ preventScroll: true });
    scrollTo({ top: scrollY + title.parentElement!.getBoundingClientRect().top - top, behavior: calm() ? 'instant' : 'smooth' });
  });
  $('[data-piece]').addEventListener('change', (e) => {
    const { value } = e.target as HTMLSelectElement;
    lab.selected = value === '' ? null : Number(value);
    if (lab.selected !== null) lab.tool = 'shapes';
    syncControls();
  });
  function changeShape(shape: ShapeId) { if (lab.selected !== null) accept(changePiece(lab.recipe, lab.selected, { shape })); }
  for (const chip of all('[data-piece-to]')) chip.addEventListener('click', () => changeShape(chip.dataset.pieceTo as ShapeId));
  $('[data-piece-add]').addEventListener('click', () => {
    const from = lab.pool.shapes.length ? lab.pool.shapes : shapeIds, used = plan(lab.recipe).art.groups.map((g) => g.shape);
    const fresh = from.filter((id) => !used.includes(id)), list = fresh.length ? fresh : from;
    const shape = list[Math.floor(Math.random() * list.length)], next = addPiece(lab.recipe, shape);
    lab.selected = next.pieces!.length - 1;
    lab.tool = 'shapes';
    accept(next);
    say(`${silhouettes[shape].label} added. Pick a different shape for it from the list, or drag it into place.`);
  });
  function removeSelected() {
    if (lab.selected === null) return;
    const { groups } = plan(lab.recipe).art, name = silhouettes[groups[lab.selected].shape].label;
    if (groups.length < 2) { say('A piece needs at least one shape. Add another before deleting this one.'); return; }
    const pieces = toPieces(lab.recipe).filter((_, i) => i !== lab.selected);
    lab.selected = null;
    accept({ ...lab.recipe, pieces });
    say(`${name} deleted. Undo brings it back.`);
  }
  $('[data-piece-pattern]').addEventListener('change', (e) => accept(changePiece(lab.recipe, lab.selected!, { pattern: (e.target as HTMLSelectElement).value as Recipe['patterns'][number] })));
  $('[data-piece-tiny]').addEventListener('change', (e) => accept(changePiece(lab.recipe, lab.selected!, { tiny: (e.target as HTMLSelectElement).value as ShapeId | 'mix' })));
  $('[data-piece-tiny-size]').addEventListener('input', (e) => {
    lab.recipe = changePiece(lab.recipe, lab.selected!, { tinySize: Number((e.target as HTMLInputElement).value) });
    void preview();
  });
  $('[data-piece-near]').addEventListener('input', (e) => {
    lab.recipe = changePiece(lab.recipe, lab.selected!, { near: Number((e.target as HTMLInputElement).value) });
    void preview();
  });
  $('[data-piece-all]').addEventListener('click', () => {
    const { pattern, options } = plan(lab.recipe).art.groups[lab.selected!], own = toPieces(lab.recipe)[lab.selected!];
    accept({ ...lab.recipe, pieces: toPieces(lab.recipe).map((p) => ({ ...p, pattern, ...(options.tiny ? { tiny: own.tiny ?? options.tiny[0], tinySize: own.tinySize } : {}) })) });
    say(`Every shape now uses ${patterns[pattern].label.toLowerCase()}.`);
  });
  $('[data-piece-done]').addEventListener('click', () => { lab.selected = null; syncControls(); $('[data-piece]').focus({ preventScroll: true }); });
  $('[data-piece-color]').addEventListener('input', (e) => accept(changePiece(lab.recipe, lab.selected!, { color: (e.target as HTMLInputElement).value })));
  $('[data-piece-plain]').addEventListener('click', () => { accept(changePiece(lab.recipe, lab.selected!, { color: undefined })); $('[data-piece-color]').focus(); });
  for (const btn of all('[data-piece-do]')) btn.addEventListener('click', () => {
    if (lab.selected === null) return;
    if (btn.dataset.pieceDo === 'remove') {
      removeSelected();
      if (lab.selected === null) $('[data-piece]').focus();
      return;
    }
    const name = silhouettes[plan(lab.recipe).art.groups[lab.selected].shape].label, what = btn.dataset.pieceDo;
    if (what === 'copy') {
      const pieces = structuredClone(toPieces(lab.recipe)), piece = pieces[lab.selected], twin = structuredClone(piece);
      twin.at = [Math.min(0.95, piece.at[0] + 0.08), Math.min(0.95, piece.at[1] + 0.06)];
      lab.selected = pieces.push(twin) - 1;
      say(`${name} copied.`);
      accept({ ...lab.recipe, pieces });
      return;
    }
    const next = stackPiece(lab.recipe, lab.selected, what === 'front');
    lab.selected = next.at;
    say(what === 'front' ? `${name} brought to the front.` : `${name} sent behind the others.`);
    accept(next.recipe);
  });
  $('[data-only="moved"]').addEventListener('click', () => { lab.selected = null; say('Shapes are back where they started.'); accept({ ...lab.recipe, pieces: null }); $('[data-piece]').focus(); });
  return { syncPiece, changeShape, removeSelected };
}

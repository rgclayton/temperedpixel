import { BATCH, frame, list, photosFor, type Lab } from './lab-state';
import type { Marks } from './marks';
import { createPainter } from './paint';
import { plan, type Plan } from './plan';
import { withDpi } from './png';
import { DPI, ownIn, parseRecipe, recipeText, type Recipe } from './recipe';
import { MAX_OWN, shapeIds, type ShapeId } from './silhouettes';

/** Biggest recipe file to read, in bytes. A full set of uploaded shapes is under half of this. */
const MAX_FILE = 8e6;

/** Print files and recipe files */
export function startSaving(lab: Lab, marksFor: (p: Plan, live: () => boolean) => Promise<Marks | null>, setMine: (ids: ShapeId[]) => void) {
  const { $, say, show, turns, dropLoads } = lab, syncControls = lab.sync, saveBtn = $<HTMLButtonElement>('[data-save]');
  const [lookSel, layoutSel, moodSel, styleSel] = ['look', 'layout', 'mood', 'style'].map((id) => $<HTMLSelectElement>(`[data-${id}]`));
  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  const fileName = (r: Recipe) => `art-${r.mood}-${r.seeds.layout}-${r.width}x${r.height}in`;

  async function savePrint() {
    // Work from copies: the visitor can keep playing while the file renders
    const piece = structuredClone(lab.recipe), source = photosFor(piece, [...lab.photos]);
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
    download(new Blob([recipeText(lab.recipe)], { type: 'application/json' }), `${fileName(lab.recipe)}.json`);
    const { photo, photo2, finish } = lab.recipe, holds = [finish.title && 'title', finish.date && 'date', finish.sign.length && 'signature'].filter(Boolean) as string[];
    say(['Recipe saved.', holds.length && `It includes your ${list(holds)}, so keep that in mind if you share it.`, (photo || photo2) && 'Keep your photos too: the recipe only stores their names.'].filter(Boolean).join(' '));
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
    lab.recipe = opened;
    setMine([...new Set([...lab.mine, ...ownIn(opened)])].slice(0, Math.max(MAX_OWN, lab.mine.length)));
    // Shapes past the limit stay in the piece, but not in the list
    lab.pool = { shapes: opened.shapes.filter((id) => shapeIds.includes(id) || lab.mine.includes(id)), patterns: [...opened.patterns] };
    lab.photos = [lab.photos[0]?.name === lab.recipe.photo?.name ? lab.photos[0] : null, lab.photos[1]?.name === lab.recipe.photo2?.name ? lab.photos[1] : null];
    lab.layer = 0;
    lab.selected = null;
    moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = !lab.photos[0];
    moodSel.value = lab.photos[0] ? 'photo' : 'any';
    lookSel.value = layoutSel.value = styleSel.value = 'any';
    syncControls();
    const missing = [lab.recipe.photo, lab.recipe.photo2].filter((ref, i) => ref && !lab.photos[i]).map((ref) => ref!.name);
    say(missing.length ? `Recipe opened. Add ${missing.join(' and ')} to complete it.` : 'Recipe opened.');
    void show({ keep: true });
  });
}

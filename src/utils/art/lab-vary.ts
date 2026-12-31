import { BATCH, frame, keyOf, list, photosFor, type Lab } from './lab-state';
import { makeMarks, type Marks } from './marks';
import { createPainter } from './paint';
import { plan } from './plan';
import { variations, type Variation } from './vary';

const TILE_EDGE = 640;

/** The nine variations dialog. `known` gives marks already worked out, by key. */
export function startVary(lab: Lab, known: () => [string, Marks][]) {
  const { $, all, say, show, locks, wishes } = lab, syncControls = lab.sync, canvas = $('[data-canvas]');
  const vary = $<HTMLDialogElement>('[data-vary]'), varyGrid = $('[data-vary-grid]'), varySize = all('[data-vary-size]');
  let varyRun = 0;
  function useVariation(v: Variation, name: string) {
    vary.close();
    lab.recipe = structuredClone(v.recipe);
    if (lab.selected !== null && lab.selected >= plan(lab.recipe).art.groups.length) lab.selected = null;
    syncControls();
    canvas.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    say(`${name}. The piece you started from is under Recent pieces.`);
    void show({ keep: true });
  }
  async function fillVary() {
    const id = ++varyRun, from = lab.photos, bold = varySize.some((b) => b.dataset.varySize === 'big' && b.getAttribute('aria-pressed') === 'true');
    const nine = variations(lab.recipe, locks(), wishes(), lab.photos[0]?.traits ?? null, bold);
    const kept = list(all('[data-lock][aria-pressed="true"]').map((b) => b.textContent!.trim().toLowerCase()));
    $<HTMLButtonElement>('[data-vary-more]').disabled = !nine.length;
    $('[data-vary-note]').textContent = nine.length ? `Pick one to keep working from it. ${kept ? `Keeping ${kept}.` : 'To hold something still, close this and use Keep.'}`
      : 'Everything here is being kept. Close this and turn off a Keep button to see variations.';
    const { w, h } = plan(lab.recipe).art, px = TILE_EDGE / Math.max(w, h);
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
    const start = known(), live = () => id === varyRun, drawn = new Map(start);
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
  return { stop() { varyRun++; } };
}

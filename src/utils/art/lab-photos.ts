import { plainMix, type Style } from './layers';
import type { Aim, Lab } from './lab-state';
import { readPhoto } from './photo';
import { looks, paletteFor, restyle, type Recipe } from './recipe';

/** The background, and adding, placing, swapping and removing photos */
export function startPhotos(lab: Lab) {
  const { $, all, say, tweak, recolor, surprise, openTab, locks, turns, dropLoads } = lab, syncControls = lab.sync, panel = $('.panel');
  const lookSel = $<HTMLSelectElement>('[data-look]'), moodSel = $<HTMLSelectElement>('[data-mood]'), styleSel = $<HTMLSelectElement>('[data-style]');
  const fillSel = $<HTMLSelectElement>('[data-fill]'), insideSel = $<HTMLSelectElement>('[data-inside]'), photoInput = $<HTMLInputElement>('[data-photo]');
  /** Use the photo here: any that isn't showing yet, or the one being adjusted. */
  function place(use: 'page' | 'shape') {
    const idle = [0, 1].filter((i) => lab.photos[i] && lab.recipe.layers[i].use === 'guide');
    const chosen = idle.length ? idle : [lab.layer];
    lab.recipe = { ...lab.recipe, layers: lab.recipe.layers.map((l, i) => (chosen.includes(i) ? { ...l, use } : l)) as Recipe['layers'] };
    if (use === 'page') say('Your photo is the background. If the art hides too much of it, lower Pattern strength or Line opacity.');
    else say(`Your photo fills the shapes.${showInside()}`);
    tweak();
  }
  /** Beads cover a photo inside the shapes, so switch to a look that shows it. */
  function showInside() {
    if (lab.recipe.look !== 'beads') return '';
    lab.recipe.look = 'lines';
    lookSel.value = 'any';
    return ` Look changed to ${looks.lines} so it shows.`;
  }
  function lift(use: 'page' | 'shape') {
    lab.recipe = { ...lab.recipe, layers: lab.recipe.layers.map((l) => (l.use === use ? { ...l, use: 'guide' } : l)) as Recipe['layers'] };
  }
  fillSel.addEventListener('change', () => {
    if (fillSel.value === 'photo') { place('page'); return; }
    lift('page');
    lab.recipe.ground = { ...lab.recipe.ground, kind: fillSel.value as Recipe['ground']['kind'] };
    tweak();
  });
  insideSel.addEventListener('change', () => {
    if (insideSel.value === 'photo') { place('shape'); return; }
    lift('shape');
    tweak();
  });
  $('[data-bg-plain]').addEventListener('click', () => {
    lab.recipe = { ...lab.recipe, ownBackground: false, ground: { kind: lab.recipe.ground.kind, angle: lab.recipe.ground.angle } };
    lab.recipe.palette = { ...lab.recipe.palette, bg: paletteFor(lab.recipe.mood, lab.recipe.source, lab.photos[0]?.traits ?? null, lab.recipe.seeds.color).bg };
    tweak();
    fillSel.focus();
  });

  let adding: 0 | 1 = 0, aim: Aim = null;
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
    const waiting = (['photo', 'photo2'] as const).findIndex((k, i) => !lab.photos[i] && lab.recipe[k]?.name === file.name);
    if (waiting >= 0) {
      lab.photos = waiting ? [lab.photos[0], added] : [added, lab.photos[1]];
      moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = !lab.photos[0];
      say(`${file.name} added back to the piece.`);
      tweak();
      return;
    }
    openTab('photo');
    panel.style.minHeight = '';
    const replacing = !!lab.photos[0];
    lab.photos = slot ? [lab.photos[0], added] : [added, lab.photos[1]];
    lab.recipe = { ...lab.recipe, [ref]: { name: file.name, spots: traits.spots }, strokes: lab.recipe.strokes.filter((s) => s.on !== ref) };
    lab.layer = slot;
    if (to === 'swap') {
      lab.recipe.layers = lab.recipe.layers.map((l, i) => (i === slot ? { ...l, x: 0, y: 0, zoom: 1 } : l)) as Recipe['layers'];
      say(`Swapped in ${file.name}. Your other settings stay the same.`);
      if (!slot && lab.recipe.source !== 'palette' && !locks().color) recolor(); else tweak();
      return;
    }
    if (slot) {
      // The first photo has to be on the page for the two to blend
      const [first] = lab.recipe.layers;
      lab.recipe.layers = [first.use === 'guide' ? { ...first, use: 'page' } : first, plainMix().layers[1]];
      say(`${file.name} added. It fades into your first photo.`);
      tweak();
      return;
    }
    moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = false;
    if (to) {
      const shown = to === 'page' || to === 'shape';
      lab.recipe.layers = [{ ...plainMix().layers[0], use: shown ? to : 'guide' }, lab.recipe.layers[1]];
      if (shown) {
        // Leave the line work as it is
        Object.assign(lab.recipe, { source: 'palette', photoAmount: 0 });
        say(to === 'page' ? `${file.name} is the background. If the art hides too much of it, lower Pattern strength or Line opacity.` : `${file.name} fills the shapes.${showInside()}`);
        tweak();
      } else {
        lab.recipe.source = 'photo';
        lab.recipe.photoAmount ||= 0.6;
        say(`Colors now come from ${file.name}.`);
        recolor();
      }
      return;
    }
    lab.recipe.photoAmount ||= 0.6;
    if (!locks().ground || !replacing) lab.recipe.layers = [plainMix().layers[0], lab.recipe.layers[1]];
    if (locks().layout && !locks().ground) Object.assign(lab.recipe, restyle(lab.recipe, 'over', traits, false));
    if (!locks().color) lab.recipe.source = 'photo';
    moodSel.value = 'photo';
    surprise();
  }
  photoInput.addEventListener('change', () => {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (file) void addPhoto(file, lab.photos[0] ? adding : 0, aim);
  });
  const photoFor = $<HTMLSelectElement>('[data-photo-for]');
  $('[data-photo-pick]').addEventListener('click', () => {
    if (lab.photos[0]) pickPhoto('swap', lab.layer);
    else pickPhoto(photoFor.value === 'new' ? null : (photoFor.value as Aim));
  });
  $('[data-photo-pick2]').addEventListener('click', () => pickPhoto(null, 1));
  $('[data-to-photo]').addEventListener('click', () => { openTab('photo'); $('[data-photo-pick]').focus({ preventScroll: true }); });
  $('[data-photo-clear]').addEventListener('click', () => {
    dropLoads();
    const plain = plainMix(), gone = lab.layer, pick = $('[data-photo-pick]');
    const before = pick.getBoundingClientRect().top;
    // Keep the page as tall as it was, so the button stays under the pointer
    panel.style.minHeight = `${panel.offsetHeight}px`;
    const strokes = lab.recipe.strokes.filter((s) => s.on !== (gone ? 'photo2' : 'photo'));
    say('Photo removed.');
    if (lab.photos[1]) {
      // The remaining photo becomes the first one
      if (!gone) { lab.photos = [lab.photos[1], null]; lab.recipe.photo = lab.recipe.photo2; lab.recipe.layers = [lab.recipe.layers[1], plain.layers[1]]; }
      else { lab.photos = [lab.photos[0], null]; lab.recipe.layers = [lab.recipe.layers[0], plain.layers[1]]; }
      lab.recipe.strokes = strokes.map((s) => (s.on === 'photo2' ? { ...s, on: 'photo' } : s));
      lab.recipe.photo2 = null;
      lab.layer = 0;
      tweak();
    } else {
      lab.photos = [null, null];
      Object.assign(lab.recipe, { photo: null, photo2: null, layers: plain.layers, lines: plain.lines, strokes, source: 'palette' });
      if (moodSel.value === 'photo') moodSel.value = 'any';
      moodSel.querySelector<HTMLOptionElement>('[value="photo"]')!.disabled = true;
      recolor();
    }
    pick.focus({ preventScroll: true });
    scrollBy({ top: pick.getBoundingClientRect().top - before, behavior: 'instant' });
  });
  for (const btn of all('[data-layer]')) btn.addEventListener('click', () => { lab.layer = Number(btn.dataset.layer) as 0 | 1; syncControls(); });
  styleSel.addEventListener('change', () => {
    if (styleSel.value === 'any' || !lab.photos[0]) return;
    Object.assign(lab.recipe, restyle(lab.recipe, styleSel.value as Style, lab.photos[0].traits, lookSel.value === 'any'));
    lab.layer = 0;
    tweak();
  });
  return { addPhoto, pickPhoto };
}

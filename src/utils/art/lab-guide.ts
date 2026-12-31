import type { Aim, Lab } from './lab-state';

const GUIDE_KEY = 'art-lab-guide-seen';

/** The guide, and its ready-made starting points */
export function startGuide(lab: Lab, pickPhoto: (to: Aim) => void, pickShape: (to: 'new') => void) {
  const { $, all, say, surprise, openTab, setKeep, anything } = lab;
  const [lookSel, layoutSel, moodSel, styleSel] = ['look', 'layout', 'mood', 'style'].map((id) => $<HTMLSelectElement>(`[data-${id}]`));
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

  const tries: Record<string, () => void> = {
    skull() {
      anything();
      lab.pool = { shapes: ['skull'], patterns: ['flow'] };
      lookSel.value = 'lines'; layoutSel.value = 'hero';
      surprise({ density: 0.75, scale: 0.8, chaos: 0.35, backdrop: 'contour' });
      say('Set up for line-art skulls. Press Surprise me for more, or pick Anything goes in the guide to clear the limits.');
    },
    mandala() {
      anything();
      lab.pool = { shapes: ['eye', 'moth', 'heart'], patterns: [] };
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
      lab.pool = { shapes: ['skull', 'moth'], patterns: ['tiny'] };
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
}

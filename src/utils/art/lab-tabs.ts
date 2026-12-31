import type { Lab, Tab } from './lab-state';

/** The tabs beside the canvas */
export function startTabs({ $, all, signal }: Pick<Lab, '$' | 'all' | 'signal'>) {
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
  addEventListener('pointerdown', () => { pressing = true; }, { capture: true, signal });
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
  return { openTab, reveal };
}

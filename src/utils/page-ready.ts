/**
 * Runs `fn` now and after each client-side navigation, once per page.
 * `astro:page-load` alone waits for every image and video on a first visit,
 * which leaves controls dead for seconds on slow phones.
 */
export function onPageReady(fn: () => void) {
  let doneFor: HTMLElement | null = null;
  const run = () => {
    // The router swaps in a new <body>, so this marks a new page
    if (doneFor === document.body) return;
    doneFor = document.body;
    fn();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
  document.addEventListener('astro:page-load', run);
}

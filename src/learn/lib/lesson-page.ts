import { onPageReady } from '../../utils/page-ready';

/** Mounts a lesson on its own page and tears it down before the router swaps pages. */
export function runLesson(num: string, mount: (root: HTMLElement) => () => void) {
  let cleanup: (() => void) | null = null;
  const teardown = () => {
    cleanup?.();
    cleanup = null;
  };
  document.addEventListener('astro:before-swap', teardown);
  onPageReady(() => {
    teardown();
    // Every lesson script stays loaded after a visit, so match this lesson's root only
    const root = document.querySelector<HTMLElement>(`[data-lesson="${num}"]`);
    if (root) cleanup = mount(root);
  });
}

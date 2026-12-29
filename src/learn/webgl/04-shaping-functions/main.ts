import { mountPlayground } from '../../lib/playground';
import { mountPlot, mountEdges } from './demos';
import fragment from './sunset.frag?raw';

export function mountLesson(root: HTMLElement): () => void {
  const cleanups = [
    mountPlot(root.querySelector<HTMLElement>('[data-demo="plot"]')!),
    mountEdges(root.querySelector<HTMLElement>('[data-demo="edges"]')!),
    mountPlayground(root.querySelector<HTMLElement>('[data-playground]')!, {
      fragment,
      storageKey: 'tp:learn:webgl:04:sunset',
    }),
  ];
  return () => cleanups.forEach((c) => c());
}

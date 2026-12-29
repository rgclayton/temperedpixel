import { mountPlayground } from '../../lib/playground';
import { mountSpaces, mountLive } from './demos';
import fragment from './circle.frag?raw';

export function mountLesson(root: HTMLElement): () => void {
  const cleanups = [
    mountSpaces(root.querySelector<HTMLElement>('[data-demo="spaces"]')!),
    mountLive(root.querySelector<HTMLElement>('[data-demo="live"]')!),
    mountPlayground(root.querySelector<HTMLElement>('[data-playground]')!, {
      fragment,
      storageKey: 'tp:learn:webgl:03:circle',
    }),
  ];
  return () => cleanups.forEach((c) => c());
}

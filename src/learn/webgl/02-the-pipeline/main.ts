import { mountPlayground } from '../../lib/playground';
import { mountSteps } from './steps';
import { mountClip } from './clip';
import fragment from './first.frag?raw';

export function mountLesson(root: HTMLElement): () => void {
  const cleanups = [
    mountSteps(root.querySelector<HTMLElement>('[data-demo="steps"]')!),
    mountClip(root.querySelector<HTMLElement>('[data-demo="clip"]')!),
    mountPlayground(root.querySelector<HTMLElement>('[data-playground]')!, {
      fragment,
      storageKey: 'tp:learn:webgl:02:first',
    }),
  ];
  return () => cleanups.forEach((c) => c());
}

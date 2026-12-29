import { createStage, loopWhileVisible, prefersReducedMotion, type UniformValue } from './gl';
import { trackPointer, type Pointer } from './pointer';
import type { ShaderEditor } from './editor';

export interface FrameInfo {
  /** Seconds of play time (stops while paused) */
  t: number;
  /** Canvas size in device pixels */
  w: number;
  h: number;
  pointer: Pointer;
}

export interface PlaygroundOptions {
  fragment: string;
  /** localStorage key for the reader's edits */
  storageKey: string;
  image?: TexImageSource;
  /** Extra uniforms on top of uResolution, uMouse, uTime and uImage */
  uniforms?(f: FrameInfo): Record<string, UniformValue>;
}

/**
 * Live shader editor and preview inside a Playground.astro root.
 * Always sends uResolution, uMouse (device px, origin bottom-left) and uTime.
 */
export function mountPlayground(root: HTMLElement, opts: PlaygroundOptions): () => void {
  const canvas = root.querySelector('canvas')!;
  const status = root.querySelector<HTMLElement>('.status')!;
  const pauseBtn = root.querySelector<HTMLButtonElement>('[data-action="pause"]');
  const stage = createStage(canvas);
  if (!stage) {
    status.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  const ac = new AbortController();
  const signal = ac.signal;
  let alive = true;
  let stopLoop = () => {};
  let editor: ShaderEditor | null = null;
  if (opts.image) stage.setTexture(0, opts.image);
  const pointer = trackPointer(canvas, signal);

  // Reduced motion starts paused; Play is one click away
  let paused = prefersReducedMotion();
  let time = 0;
  let last = 0;
  const syncPause = () => {
    if (pauseBtn) pauseBtn.textContent = paused ? 'Play' : 'Pause';
  };
  pauseBtn?.addEventListener('click', () => {
    paused = !paused;
    syncPause();
  }, { signal });
  syncPause();

  const apply = (src: string) => {
    const result = stage.setFragment(src);
    if (result.ok) {
      editor?.showErrors([]);
      status.textContent = 'Compiled ✓';
      status.dataset.state = 'ok';
    } else {
      editor?.showErrors(result.errors);
      const n = result.errors.length;
      status.textContent = `${n} error${n === 1 ? '' : 's'}: ${result.errors[0]?.message ?? ''} (showing last good version)`;
      status.dataset.state = 'error';
    }
  };

  // CodeMirror is big, so it loads after the page's demos
  import('./editor').then(({ createShaderEditor }) => {
    if (!alive) return;
    editor = createShaderEditor(root.querySelector<HTMLElement>('.editor')!, {
      initial: opts.fragment,
      storageKey: opts.storageKey,
      onChange: (src) => alive && apply(src),
    });
    root.querySelector('[data-action="reset"]')?.addEventListener('click', () => editor?.reset(), { signal });
    apply(editor.source());

    stopLoop = loopWhileVisible(canvas, (t) => {
      // Cap the step so time doesn't jump after the loop pauses offscreen
      const dt = Math.min(last ? t - last : 0, 0.1);
      last = t;
      if (!paused) time += dt;
      const [w, h] = stage.size();
      stage.draw({
        uImage: 0,
        uResolution: [w, h],
        uMouse: [pointer.x * w, (1 - pointer.y) * h],
        uTime: time,
        ...opts.uniforms?.({ t: time, w, h, pointer }),
      });
    });
  });

  return () => {
    alive = false;
    ac.abort();
    stopLoop();
    stage.destroy();
  };
}

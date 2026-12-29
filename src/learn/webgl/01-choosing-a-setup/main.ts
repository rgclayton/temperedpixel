import { createStage, loadImage, loopWhileVisible, prefersReducedMotion } from '../../lib/gl';
import fragment from './spotlight.frag?raw';
import cssSource from './demo-css.ts?raw';
import canvasSource from './demo-canvas2d.ts?raw';
import threeSource from './demo-three.ts?raw';
import rawSource from './demo-raw.ts?raw';
import glSource from '../../lib/gl.ts?raw';
import type { Frame } from './state';
import { mountCss } from './demo-css';
import { mountCanvas2d } from './demo-canvas2d';
import { mountRaw, drawSpotlight } from './demo-raw';

/** Lines of real code: skip blanks, comments and imports */
const countLines = (src: string) =>
  src.split('\n').filter((l) => {
    const t = l.trim();
    return t && !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*') && !t.startsWith('import ');
  }).length;

/** Starts every demo in `root`. Returns a cleanup for page navigation. */
export function mountLesson(root: HTMLElement, photo: string): () => void {
  const reduced = prefersReducedMotion();
  const frame: Frame = { x: 0.5, y: 0.5, radius: 0.2, softness: 0.08, ripple: 0, time: 0 };
  let pointer: { x: number; y: number } | null = null;
  let alive = true;
  const stops: (() => void)[] = [];
  const ac = new AbortController();
  const on = { signal: ac.signal };

  const label = (id: string, text: string) => {
    const el = root.querySelector(`[data-lines="${id}"]`);
    if (el) el.textContent = text;
  };

  const drift = (t: number) =>
    reduced ? { x: 0.5, y: 0.5 } : { x: 0.5 + 0.28 * Math.cos(t * 0.5), y: 0.5 + 0.22 * Math.sin(t * 0.7) };

  function bindSliders() {
    for (const input of root.querySelectorAll<HTMLInputElement>('[data-setting]')) {
      const key = input.dataset.setting as 'radius' | 'softness' | 'ripple';
      const out = input.parentElement!.querySelector('output');
      const sync = () => {
        frame[key] = Number(input.value);
        if (out) out.textContent = key === 'ripple' ? input.value : `${Math.round(Number(input.value) * 100)}%`;
      };
      input.addEventListener('input', sync, on);
      sync();
    }
  }

  // Pointer over any panel moves the spotlight in all of them, so they're easy to compare
  function bindPointer(panels: HTMLElement[]) {
    for (const panel of panels) {
      panel.addEventListener('pointermove', (e) => {
        const r = panel.getBoundingClientRect();
        pointer = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      }, on);
      panel.addEventListener('pointerleave', () => (pointer = null), on);
    }
  }

  async function start() {
    label('css', `${countLines(cssSource)} lines`);
    label('canvas', `${countLines(canvasSource)} lines`);
    label('three', `${countLines(threeSource)} lines + three.js`);
    label('raw', `${countLines(rawSource)} lines + ${countLines(glSource)}-line helper`);

    bindSliders();
    const img = await loadImage(photo);
    if (!alive) return;
    const grid = root.querySelector<HTMLElement>('.demo-grid')!;
    const panel = (name: string) => grid.querySelector<HTMLElement>(`[data-demo="${name}"] .panel`)!;

    const renderers: ((f: Frame) => void)[] = [
      mountCss(panel('css'), photo),
      mountCanvas2d(panel('canvas'), img),
      mountRaw(panel('raw'), img, fragment).render,
    ];
    bindPointer([...grid.querySelectorAll<HTMLElement>('.panel')]);

    // three.js loads as its own chunk so you can compare download sizes in DevTools
    import('./demo-three').then(({ mountThree }) => {
      if (alive) renderers.push(mountThree(panel('three'), img, fragment));
    });

    stops.push(loopWhileVisible(grid, (t) => {
      frame.time = reduced ? 0 : t;
      // Ease towards the pointer, or drift slowly when idle
      const target = pointer ?? drift(t);
      frame.x += (target.x - frame.x) * 0.2;
      frame.y += (target.y - frame.y) * 0.2;
      for (const render of renderers) render(frame);
    }));

    mountPlayground(img);
  }

  async function mountPlayground(img: HTMLImageElement) {
    const pg = root.querySelector<HTMLElement>('.playground')!;
    const canvas = pg.querySelector('canvas')!;
    const status = pg.querySelector<HTMLElement>('.status')!;
    const stage = createStage(canvas);
    if (!stage) {
      status.textContent = 'WebGL2 is not available in this browser.';
      return;
    }
    stops.push(() => stage.destroy());
    stage.setTexture(0, img);
    let local = { x: 0.5, y: 0.5 };
    let over = false;
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      local = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      over = true;
    }, on);
    canvas.addEventListener('pointerleave', () => (over = false), on);

    const apply = (src: string) => {
      const result = stage.setFragment(src);
      if (result.ok) {
        editor.showErrors([]);
        status.textContent = 'Compiled ✓';
        status.dataset.state = 'ok';
      } else {
        editor.showErrors(result.errors);
        status.textContent = `${result.errors.length} error${result.errors.length === 1 ? '' : 's'}: ${result.errors[0]?.message ?? ''} (showing last good version)`;
        status.dataset.state = 'error';
      }
    };

    // CodeMirror is big, so load it after the demos are running
    const { createShaderEditor } = await import('../../lib/editor');
    if (!alive) return;
    const editor = createShaderEditor(pg.querySelector<HTMLElement>('.editor')!, {
      initial: fragment,
      storageKey: 'tp:learn:webgl:01:spotlight',
      onChange: apply,
    });
    pg.querySelector('[data-action="reset"]')!.addEventListener('click', () => editor.reset(), on);
    apply(editor.source());

    stops.push(loopWhileVisible(canvas, (t) => {
      drawSpotlight(stage, { ...frame, ...(over ? local : drift(t)), time: reduced ? 0 : t });
    }));
  }

  start();

  return () => {
    alive = false;
    ac.abort();
    for (const stop of stops) stop();
    // Free GPU contexts now rather than waiting for garbage collection
    for (const c of root.querySelectorAll('canvas')) {
      (c.getContext('webgl2') as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}

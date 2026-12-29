import { createProgram, FULLSCREEN_VERT } from '../../lib/gl';
import { TRIANGLE_VERT, SOLID_FRAG } from './shaders';
import uvFrag from './first.frag?raw';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** "Five steps to a pixel": each button reruns the steps up to that point. */
export function mountSteps(root: HTMLElement): () => void {
  const canvas = root.querySelector('canvas')!;
  const log = root.querySelector<HTMLElement>('.log')!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-step]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-step-panel]')];
  const gl = canvas.getContext('webgl2');
  if (!gl) {
    log.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  const ac = new AbortController();
  const triangle = createProgram(gl, TRIANGLE_VERT, SOLID_FRAG);
  const full = createProgram(gl, FULLSCREEN_VERT, uvFrag);
  const vao = gl.createVertexArray();
  let step = 1;

  const render = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = (canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr)));
    const h = (canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr)));

    // Step 1: just the context. Clear to transparent so the canvas looks empty.
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (step === 1) {
      log.textContent = `Context ready: ${gl.getParameter(gl.VERSION)}. Nothing drawn yet.`;
      return;
    }

    gl.clearColor(0.635, 0.349, 1.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (step === 2) {
      log.textContent = `Cleared ${fmt(w)} × ${fmt(h)} device pixels to purple.`;
      return;
    }

    if (!triangle.ok || !full.ok) {
      log.textContent = 'A shader failed to compile.';
      return;
    }
    if (step === 3) {
      log.textContent = 'Both shaders compiled and linked into a program. Still nothing new on screen.';
      return;
    }

    gl.useProgram(step === 4 ? triangle.program : full.program);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The small triangle covers 0.66 of clip space's 4 square units
    const pixels = step === 4 ? w * h * (0.66 / 4) : w * h;
    log.textContent = `Vertex shader ran 3 times. Fragment shader ran ${step === 4 ? 'about ' : ''}${fmt(pixels)} times, once per pixel covered.`;
  };

  const show = (n: number) => {
    step = n;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.step) === n)));
    panels.forEach((p) => (p.hidden = Number(p.dataset.stepPanel) !== n));
    render();
  };
  buttons.forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.step)), { signal: ac.signal }));

  // Resizing a canvas clears it, so redraw
  const ro = new ResizeObserver(render);
  ro.observe(canvas);
  show(1);

  return () => {
    ac.abort();
    ro.disconnect();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}

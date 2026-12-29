import { createProgram } from '../../lib/gl';
import { CLIP_VERT, CLIP_FRAG } from './shaders';

const CORNERS = [[-1, -1], [3, -1], [-1, 3]];

/** "Why one big triangle?": zoom out to see the triangle past the canvas edges. */
export function mountClip(root: HTMLElement): () => void {
  const canvas = root.querySelector('canvas')!;
  const screen = root.querySelector<HTMLElement>('.screen')!;
  const labels = [...root.querySelectorAll<HTMLElement>('.vertex')];
  const zoomInput = root.querySelector<HTMLInputElement>('[data-setting="zoom"]')!;
  const zoomOut = zoomInput.parentElement!.querySelector('output')!;
  const quadInput = root.querySelector<HTMLInputElement>('[data-setting="quad"]')!;
  const gl = canvas.getContext('webgl2');
  const built = gl && createProgram(gl, CLIP_VERT, CLIP_FRAG);
  if (!gl || !built || !built.ok) {
    root.querySelector('.log')!.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  const program = built.program;
  const ac = new AbortController();
  const vao = gl.createVertexArray();
  const uZoom = gl.getUniformLocation(program, 'uZoom');
  const uQuad = gl.getUniformLocation(program, 'uQuad');
  const uCenter = gl.getUniformLocation(program, 'uCenter');

  const render = () => {
    const zoom = Number(zoomInput.value);
    const quad = quadInput.checked;
    zoomOut.textContent = `${Math.round(zoom * 100)}%`;
    // Zoomed out, pan toward the triangle's middle so it fills the view
    const c = quad ? 0 : Math.min(1, (1 - zoom) / 0.7);
    const toPct = (v: number) => ((v - c) * zoom + 1) * 50;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.11, 0.11, 0.133, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniform1f(uZoom, zoom);
    gl.uniform2f(uCenter, c, c);
    gl.uniform1i(uQuad, quad ? 1 : 0);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, quad ? 6 : 3);

    screen.style.width = screen.style.height = `${zoom * 100}%`;
    screen.style.left = `${toPct(0)}%`;
    screen.style.top = `${100 - toPct(0)}%`;
    // The quad's corners sit on the dashed box, so it needs no labels
    labels.forEach((el, i) => {
      const [x, y] = CORNERS[i];
      const left = toPct(x);
      const top = 100 - toPct(y);
      el.hidden = quad || left < 0 || left > 100 || top < 0 || top > 100;
      el.style.left = `${left}%`;
      el.style.top = `${top}%`;
      el.textContent = `(${x}, ${y})`;
    });
  };

  zoomInput.addEventListener('input', render, { signal: ac.signal });
  quadInput.addEventListener('change', render, { signal: ac.signal });
  const ro = new ResizeObserver(render);
  ro.observe(canvas);

  return () => {
    ac.abort();
    ro.disconnect();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}

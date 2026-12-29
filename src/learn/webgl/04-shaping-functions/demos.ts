import { createProgram, createStage, FULLSCREEN_VERT } from '../../lib/gl';
import plotFrag from './plot.frag?raw';
import edgesFrag from './edges.frag?raw';

interface Param {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
}
interface Fn {
  name: string;
  code(a: string, b: string): string;
  note: string;
  a?: Param;
  b?: Param;
  wide?: boolean;
}

export const FNS: Fn[] = [
  { name: 'step', code: (a) => `step(${a}, x)`, note: '0 before the edge, 1 from the edge on. A hard switch.', a: { label: 'edge', min: 0, max: 1, step: 0.01, value: 0.5 } },
  { name: 'smoothstep', code: (a, b) => `smoothstep(${a}, ${b}, x)`, note: 'An S-curve from 0 to 1 between two edges. The workhorse for soft edges.', a: { label: 'edge0', min: 0, max: 1, step: 0.01, value: 0.2 }, b: { label: 'edge1', min: 0, max: 1, step: 0.01, value: 0.8 } },
  { name: 'mix', code: (a, b) => `mix(${a}, ${b}, x)`, note: 'Blends from a to b as x goes from 0 to 1. Works on colours too.', a: { label: 'a', min: 0, max: 1, step: 0.01, value: 0.2 }, b: { label: 'b', min: 0, max: 1, step: 0.01, value: 0.9 } },
  { name: 'clamp', code: (a, b) => `clamp(x, ${a}, ${b})`, note: 'Holds x inside a range.', a: { label: 'min', min: 0, max: 1, step: 0.01, value: 0.2 }, b: { label: 'max', min: 0, max: 1, step: 0.01, value: 0.7 } },
  { name: 'fract', code: (a) => `fract(x * ${a})`, note: 'Keeps the part after the decimal point, so anything you feed it repeats.', a: { label: 'repeats', min: 1, max: 10, step: 1, value: 4 } },
  { name: 'sin', code: (a) => `0.5 + 0.5 * sin(x * ${a})`, note: 'Smooth waves, moved from −1..1 into 0..1.', a: { label: 'frequency', min: 1, max: 40, step: 0.5, value: 12 } },
  { name: 'abs', code: () => 'abs(x)', note: 'Folds negatives up. Makes V shapes and mirror images.', wide: true },
  { name: 'sq', code: () => 'x * x', note: 'Squares x. Safe for negative x.', wide: true },
  { name: 'pow', code: (a) => `pow(x, ${a})`, note: 'x to a power. Undefined for x < 0, so the left half depends on your GPU: right, missing, or dark red in the strip (NaN).', a: { label: 'exponent', min: 0.25, max: 4, step: 0.25, value: 2 }, wide: true },
];

/** GLSL float literal: 4 -> "4.0", 0.25 -> "0.25" */
export const glslFloat = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(Number(v.toFixed(2))));

/** "Plot it": pick a function, drag its parameters, see the curve and the shade it makes. */
export function mountPlot(root: HTMLElement): () => void {
  const canvas = root.querySelector('canvas')!;
  const stage = createStage(canvas);
  if (!stage) {
    root.querySelector('.log')!.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  stage.setFragment(plotFrag);
  const ac = new AbortController();
  const on = { signal: ac.signal };
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-fn]')];
  const code = root.querySelector<HTMLElement>('.plot-code code')!;
  const note = root.querySelector<HTMLElement>('[data-note]')!;
  const range = root.querySelector<HTMLElement>('[data-range]')!;
  const params = (['a', 'b'] as const).map((key) => {
    const label = root.querySelector<HTMLLabelElement>(`[data-param="${key}"]`)!;
    return { key, label, name: label.querySelector('span')!, input: label.querySelector('input')!, out: label.querySelector('output')! };
  });
  let fn = 1;

  const draw = () => {
    const f = FNS[fn];
    const [a, b] = params.map((p) => Number(p.input.value));
    params.forEach((p) => (p.out.textContent = glslFloat(Number(p.input.value))));
    code.textContent = `float y = ${f.code(glslFloat(a), glslFloat(b))};`;
    stage.draw({ uFn: fn, uA: a, uB: b, uWide: f.wide ? 1 : 0 });
  };

  const select = (n: number) => {
    fn = n;
    const f = FNS[n];
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.fn) === n)));
    for (const p of params) {
      const spec = f[p.key];
      p.label.hidden = !spec;
      if (!spec) continue;
      p.name.textContent = spec.label;
      Object.assign(p.input, { min: spec.min, max: spec.max, step: spec.step });
      p.input.value = String(spec.value);
    }
    note.textContent = f.note;
    range.textContent = f.wide ? 'x from −1 to 1' : 'x from 0 to 1';
    draw();
  };

  buttons.forEach((b) => b.addEventListener('click', () => select(Number(b.dataset.fn)), on));
  params.forEach((p) => p.input.addEventListener('input', draw, on));
  // The stage resizes on draw, so redraw when the canvas changes size
  const ro = new ResizeObserver(draw);
  ro.observe(canvas);
  select(fn);

  return () => {
    ac.abort();
    ro.disconnect();
    stage.destroy();
  };
}

/** "Hard and soft edges": a tiny canvas scaled up so you can see each pixel. */
export function mountEdges(root: HTMLElement): () => void {
  const canvas = root.querySelector('canvas')!;
  const input = root.querySelector<HTMLInputElement>('[data-setting="width"]')!;
  const out = input.parentElement!.querySelector('output')!;
  const gl = canvas.getContext('webgl2', { antialias: false });
  const built = gl && createProgram(gl, FULLSCREEN_VERT, edgesFrag);
  if (!gl || !built || !built.ok) {
    root.querySelector('.log')!.textContent = 'WebGL2 is not available in this browser.';
    return () => {};
  }
  const program = built.program;
  const vao = gl.createVertexArray();
  const uRes = gl.getUniformLocation(program, 'uResolution');
  const uWidth = gl.getUniformLocation(program, 'uWidth');
  // Fixed low resolution; CSS scales it up with image-rendering: pixelated
  canvas.width = 96;
  canvas.height = 48;

  const draw = () => {
    const width = Number(input.value);
    out.textContent = `${width} px`;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.uniform2f(uRes, canvas.width, canvas.height);
    gl.uniform1f(uWidth, width);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const ac = new AbortController();
  input.addEventListener('input', draw, { signal: ac.signal });
  draw();

  return () => {
    ac.abort();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}

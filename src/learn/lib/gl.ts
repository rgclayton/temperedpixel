import { parseShaderLog, type ShaderError } from './shader-errors';

/** Full-screen triangle from gl_VertexID; no buffers needed. vUv is 0..1, origin bottom-left. */
export const FULLSCREEN_VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export type CompileResult =
  | { ok: true; program: WebGLProgram }
  | { ok: false; stage: 'vertex' | 'fragment' | 'link'; errors: ShaderError[] };

export type UniformValue = number | [number, number] | [number, number, number] | [number, number, number, number];

export interface Stage {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  /** Compile and swap in a new fragment shader; keeps the old one if it fails */
  setFragment(source: string): CompileResult;
  setTexture(unit: number, image: TexImageSource): void;
  /** Canvas size in device pixels */
  size(): [number, number];
  dpr(): number;
  draw(values: Record<string, UniformValue>): void;
  destroy(): void;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | ShaderError[] {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const errors = parseShaderLog(gl.getShaderInfoLog(shader) ?? 'Unknown compile error');
  gl.deleteShader(shader);
  return errors;
}

export function createProgram(gl: WebGL2RenderingContext, vert: string, frag: string): CompileResult {
  const vs = compile(gl, gl.VERTEX_SHADER, vert);
  if (Array.isArray(vs)) return { ok: false, stage: 'vertex', errors: vs };
  const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
  if (Array.isArray(fs)) {
    gl.deleteShader(vs);
    return { ok: false, stage: 'fragment', errors: fs };
  }
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const errors = parseShaderLog(gl.getProgramInfoLog(program) ?? 'Link failed');
    gl.deleteProgram(program);
    return { ok: false, stage: 'link', errors };
  }
  return { ok: true, program };
}

/**
 * A canvas that draws one fragment shader over its whole area.
 * Handles DPR (capped), resizing and uniform lookup so lessons can focus on the shader.
 */
export function createStage(canvas: HTMLCanvasElement, { dprCap = 2 } = {}): Stage | null {
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false });
  if (!gl) return null;

  let program: WebGLProgram | null = null;
  let uniforms = new Map<string, { loc: WebGLUniformLocation; type: number }>();
  const vao = gl.createVertexArray();
  const dpr = () => Math.min(window.devicePixelRatio || 1, dprCap);

  const resize = () => {
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr()));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr()));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  const readUniforms = (p: WebGLProgram) => {
    const map = new Map<string, { loc: WebGLUniformLocation; type: number }>();
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i)!;
      map.set(info.name, { loc: gl.getUniformLocation(p, info.name)!, type: info.type });
    }
    return map;
  };

  return {
    gl,
    canvas,
    setFragment(source) {
      const result = createProgram(gl, FULLSCREEN_VERT, source);
      if (result.ok) {
        if (program) gl.deleteProgram(program);
        program = result.program;
        uniforms = readUniforms(program);
      }
      return result;
    },
    setTexture(unit, image) {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      // Images load top-down; flip so uv (0,0) is the bottom-left like vUv
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    },
    size: () => [canvas.width, canvas.height],
    dpr,
    draw(values) {
      if (!program) return;
      resize();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      for (const [name, value] of Object.entries(values)) {
        const u = uniforms.get(name);
        if (!u) continue; // the compiler drops unused uniforms; that's fine
        const { loc, type } = u;
        if (typeof value === 'number') {
          // Samplers take a texture unit number; ints and bools need the int setter too
          if (type === gl.SAMPLER_2D || type === gl.INT || type === gl.BOOL) gl.uniform1i(loc, value);
          else gl.uniform1f(loc, value);
        } else if (value.length === 2) gl.uniform2fv(loc, value);
        else if (value.length === 3) gl.uniform3fv(loc, value);
        else gl.uniform4fv(loc, value);
      }
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      ro.disconnect();
      if (program) gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });
}

/** Runs `frame` every animation frame while the element is on screen and the tab is visible. */
export function loopWhileVisible(el: Element, frame: (t: number) => void): () => void {
  let raf = 0;
  let visible = false;
  const tick = (t: number) => {
    frame(t / 1000);
    raf = requestAnimationFrame(tick);
  };
  const sync = () => {
    cancelAnimationFrame(raf);
    if (visible && !document.hidden) raf = requestAnimationFrame(tick);
  };
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  });
  io.observe(el);
  document.addEventListener('visibilitychange', sync);
  return () => {
    io.disconnect();
    document.removeEventListener('visibilitychange', sync);
    cancelAnimationFrame(raf);
  };
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Small WebGL2 core shared by the gallery concepts: context, programs, meshes,
// cached textures, DPR-capped sizing and a render loop that pauses when unseen.

export interface Program { p: WebGLProgram; u(name: string): WebGLUniformLocation | null }
export interface Texture { tex: WebGLTexture; w: number; h: number }
export interface Mesh { vao: WebGLVertexArrayObject; count: number; indexed: boolean }

export interface Core {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  /** Canvas size in CSS px, and the capped device pixel ratio */
  view: { w: number; h: number; dpr: number };
  program(vert: string, frag: string): Program;
  /** 0–1 plane split into `seg`×`seg` cells, so vertex shaders can bend it */
  plane(seg: number): Mesh;
  /** One triangle that covers the canvas */
  fullscreen(): Mesh;
  draw(mesh: Mesh): void;
  texture(url: string): Promise<Texture>;
  /** A texture if it has already loaded */
  peek(url: string): Texture | undefined;
  /** `frame` returns true while it still needs frames */
  loop(frame: (now: number, dt: number) => boolean): void;
  wake(): void;
  destroy(): void;
}

interface Options {
  maxDpr?: number;
  /** The context was lost; the caller should fall back to its DOM version */
  onLost?(): void;
}

export function createCore(canvas: HTMLCanvasElement, opts: Options = {}): Core | null {
  const ctx = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'default' });
  if (!ctx || ctx.isContextLost()) return null;
  const gl: WebGL2RenderingContext = ctx;
  const maxDpr = opts.maxDpr ?? 2;
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const view = { w: 1, h: 1, dpr: 1 };
  const textures = new Map<string, Promise<Texture>>();
  const loaded = new Map<string, Texture>();
  let frame: ((now: number, dt: number) => boolean) | null = null;
  let raf = 0;
  let last = 0;
  let visible = true;
  let dead = false;

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };

  function program(vert: string, frag: string): Program {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vert));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const locs = new Map<string, WebGLUniformLocation | null>();
    return { p, u: (n) => (locs.has(n) ? locs.get(n)! : locs.set(n, gl.getUniformLocation(p, n)).get(n)!) };
  }

  function plane(seg: number): Mesh {
    const pos: number[] = [];
    for (let y = 0; y <= seg; y++) for (let x = 0; x <= seg; x++) pos.push(x / seg, y / seg);
    const idx: number[] = [];
    for (let y = 0; y < seg; y++) for (let x = 0; x < seg; x++) {
      const i = y * (seg + 1) + x;
      idx.push(i, i + 1, i + seg + 1, i + 1, i + seg + 2, i + seg + 1);
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length, indexed: true };
  }

  function fullscreen(): Mesh {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { vao, count: 3, indexed: false };
  }

  function draw(mesh: Mesh) {
    gl.bindVertexArray(mesh.vao);
    if (mesh.indexed) gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    else gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  function texture(url: string): Promise<Texture> {
    let p = textures.get(url);
    if (p) return p;
    p = (async () => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      if (dead) throw new Error('destroyed');
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      const t = { tex, w: img.naturalWidth, h: img.naturalHeight };
      loaded.set(url, t);
      wake();
      return t;
    })();
    p.catch(() => textures.delete(url));
    textures.set(url, p);
    return p;
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, maxDpr);
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    view.w = w; view.h = h; view.dpr = dpr;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    gl.viewport(0, 0, pw, ph);
  }

  function tick(now: number) {
    raf = 0;
    if (!frame || dead) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    resize();
    if (frame(now, dt)) wake();
    else last = 0;
  }

  function wake() {
    if (!raf && !dead && visible && !document.hidden && frame) raf = requestAnimationFrame(tick);
  }

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); });
  io.observe(canvas);
  const onVisibility = () => { last = 0; wake(); };
  document.addEventListener('visibilitychange', onVisibility);
  const ro = new ResizeObserver(() => wake());
  ro.observe(canvas);
  const onLost = (e: Event) => { e.preventDefault(); dead = true; opts.onLost?.(); };
  canvas.addEventListener('webglcontextlost', onLost);

  return {
    gl, canvas, view, program, plane, fullscreen, draw, texture,
    peek: (url) => loaded.get(url),
    loop(f) { frame = f; wake(); },
    wake,
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      // Free GPU memory now rather than at garbage collection; browsers cap live contexts
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      // A lost context sticks to its canvas, so leave a fresh one for the next createCore
      canvas.replaceWith(canvas.cloneNode());
    },
  };
}

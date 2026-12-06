// WebGL2 hero effects, drawn over the CSS hero photo (which stays as the
// fallback). A low-res "heat field" ping-pongs between two framebuffers: the
// pointer adds heat, which spreads and cools each frame. Effects read it.

export type HeroEffect = 'lens' | 'heat' | 'pixel' | 'combo' | 'forge';

export interface HeroGL {
  setEffect(effect: HeroEffect): void;
  setImage(src: string): Promise<void>;
  setAmbient(on: boolean): void;
  setIntroTiming(ms: number, cue: number): void;
  replayIntro(): void;
  destroy(): void;
}

interface Options {
  effect: HeroEffect;
  /** Play the load-in animation. A function is checked at the first frame. */
  intro: boolean | (() => boolean);
  /** No cursor: the effect follows a slow wandering path instead */
  ambient: boolean;
  onReady(): void;
  onFail(): void;
  /** Called once per intro, at `introCue` progress, to start the letters */
  onIntroCue?(): void;
  /** Intro length override in ms */
  introMs?: number;
  /** 0-1: how far into the intro to call onIntroCue */
  introCue?: number;
  /** Crop focus [x%, y%] from top-left, matching the CSS background-position */
  focus?: [number, number];
}

const INTRO_MS: Record<HeroEffect, number> = { lens: 2600, heat: 2400, pixel: 2000, combo: 2000, forge: 1500 };
// Combo: after the pixel intro, a glass sheen sweeps over before the lens appears
const COMBO_SHEEN_MS = 1400;
const MAX_DPR = 1.5;
const HEAT_SCALE = 0.25;

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const COMMON = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
uniform sampler2D uHeat;
uniform vec2 uRes;
uniform vec2 uImgSize;
uniform float uTime;
uniform float uIntro;
uniform vec2 uPointer;
uniform vec2 uVel;
uniform float uPresence;
uniform float uDpr;
uniform vec2 uFocus;

const vec3 STRAW = vec3(0.941, 0.843, 0.549);
const vec3 BRONZE = vec3(0.788, 0.541, 0.294);
const vec3 PURPLE = vec3(0.635, 0.349, 1.0);
const vec3 BG = vec3(0.067, 0.067, 0.078);

// Same crop as CSS background-size: cover at background-position uFocus
vec2 cover(vec2 uv) {
  float rs = uRes.x / uRes.y, ri = uImgSize.x / uImgSize.y;
  vec2 s = rs > ri ? vec2(1.0, ri / rs) : vec2(rs / ri, 1.0);
  return uv * s + (1.0 - s) * uFocus;
}
vec3 img(vec2 uv) { return texture(uImage, cover(uv)).rgb; }
// Mip level that averages one block of bs device pixels. Explicit, because
// implicit derivatives jump at block edges and draw seams.
float blockLod(float bs) {
  float rs = uRes.x / uRes.y, ri = uImgSize.x / uImgSize.y;
  return log2(max(bs * uImgSize.y * (rs > ri ? ri / rs : 1.0) / uRes.y, 1.0));
}
// pow(x, 2.0) is undefined for x < 0 in GLSL
float sq(float x) { return x * x; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
// Steel temper colours: straw (cool) -> bronze -> purple (hot)
vec3 temper(float h) { return h < 0.5 ? mix(STRAW, BRONZE, h * 2.0) : mix(BRONZE, PURPLE, h * 2.0 - 1.0); }
`;

// Heat field: R = heat, GB = velocity. Spreads, cools, and takes a splat along
// the pointer's path this frame (a segment, so fast moves don't leave dots).
const HEAT_FRAG = `${COMMON}
uniform sampler2D uPrev;
uniform vec2 uTexel;
uniform vec2 uFrom;
uniform float uStrength;
uniform float uRadius;
uniform float uDecay;
uniform float uSweep;
void main() {
  vec4 c = texture(uPrev, vUv);
  vec4 n = texture(uPrev, vUv + vec2(uTexel.x, 0.0)) + texture(uPrev, vUv - vec2(uTexel.x, 0.0))
         + texture(uPrev, vUv + vec2(0.0, uTexel.y)) + texture(uPrev, vUv - vec2(0.0, uTexel.y));
  c = mix(c, n * 0.25, 0.45);
  // Subtract a little too, so 8-bit values can't get stuck above zero
  float heat = max(c.r * uDecay - 0.003, 0.0);
  vec2 vel = (c.gb * 2.0 - 1.0) * uDecay;

  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 p = vUv * asp, a = uFrom * asp, b = uPointer * asp, ab = b - a;
  float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  float d = length(p - (a + ab * t));
  float s = exp(-d * d / (uRadius * uRadius)) * uStrength;
  heat += s * (1.0 - heat);
  vel = mix(vel, clamp(uVel, -1.0, 1.0), clamp(s * 2.0, 0.0, 1.0));

  // Intro: a ragged band of heat sweeps left to right
  if (uSweep > -1.0) {
    float edge = uSweep + (noise(vec2(vUv.y * 6.0, uTime)) - 0.5) * 0.12;
    float band = exp(-sq((vUv.x - edge) * asp.x / 0.07));
    heat = max(heat, band * 0.85);
  }
  outColor = vec4(clamp(heat, 0.0, 1.0), clamp(vel * 0.5 + 0.5, 0.0, 1.0), 1.0);
}`;

// A. Tempered glass lens: a dome of glass magnifies and bends the photo, with
// a chromatic fringe and lit rim. Inside, faint iridescent strain marks, like
// real tempered glass seen through polarised light. Stretches with speed.
const LENS_FRAG = `${COMMON}
uniform float uRadius;
void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;
  vec3 col = img(uv);

  // Intro: light catches a pane of glass and sweeps across once
  if (uIntro < 1.0) {
    float diag = (uv.x * aspect * 0.7 + uv.y * 0.3) / (aspect * 0.7 + 0.3);
    float band = exp(-sq((diag - (uIntro * 1.5 - 0.25)) / 0.05));
    float wide = exp(-sq((diag - (uIntro * 1.5 - 0.3)) / 0.18));
    col = mix(col, vec3(img(uv + vec2(0.012, 0.0) * band).r, col.g, img(uv - vec2(0.012, 0.0) * band).b), band);
    col += mix(STRAW, vec3(1.0), 0.5) * (band * 0.22 + wide * 0.05);
  }

  float R = uRadius * smoothstep(0.0, 1.0, uPresence);
  if (R > 0.001) {
    vec2 dv = uv - uPointer;
    vec2 p = dv * vec2(aspect, 1.0);
    float sp = length(uVel);
    vec2 dir = sp > 1e-4 ? uVel / sp : vec2(1.0, 0.0);
    float k = clamp(sp * 0.22, 0.0, 0.3);
    vec2 q = vec2(dot(p, dir) / (1.0 + k), dot(p, vec2(-dir.y, dir.x)) * (1.0 + k * 0.4));
    float d = length(q) / R;
    float aa = fwidth(d) * 1.5;
    float inside = 1.0 - smoothstep(1.0 - aa, 1.0, d);

    if (inside > 0.0) {
      float h = sqrt(max(1.0 - d * d, 0.0));
      float mag = 0.42 * h;
      // Thin dispersion edge; larger offsets read as a separate rainbow band
      float ca = 0.03 * pow(1.0 - h, 2.0);
      vec3 lc = vec3(
        img(uv - dv * (mag + ca)).r,
        img(uv - dv * mag).g,
        img(uv - dv * (mag - ca)).b
      ) * 1.05;
      float strain = noise(q / R * 2.6 + vec2(uTime * 0.04, 0.0)) * noise(q / R * 5.0 - 3.1);
      vec3 film = 0.5 + 0.5 * cos(6.2832 * (strain * 2.2 + vec3(0.0, 0.33, 0.67)));
      lc = mix(lc, lc * film * 1.35, 0.09 * h);
      float rim = smoothstep(0.8, 1.0, d);
      vec2 L = normalize(vec2(-0.6, 0.8));
      float spec = pow(max(dot(normalize(q + 1e-5), L), 0.0), 6.0) * rim;
      float glint = exp(-pow(length(q / R - vec2(-0.38, 0.42)) / 0.16, 2.0)) * 0.18;
      lc += mix(STRAW, vec3(1.0), 0.45) * (spec * 0.6 + glint) + rim * 0.05;
      col = mix(col, lc, inside);
    }
    col *= 1.0 - (1.0 - smoothstep(1.0, 1.45, d)) * (1.0 - inside) * 0.38 * uPresence;
  }
  outColor = vec4(col, 1.0);
}`;

// B. Heat shimmer: hot air bends the photo, and heated areas take on temper
// colours, cooling back from purple through bronze to straw.
const HEAT_DISPLAY_FRAG = `${COMMON}
void main() {
  vec2 uv = vUv;
  vec4 hv = texture(uHeat, uv);
  float heat = hv.r;
  vec2 tx = 1.0 / vec2(textureSize(uHeat, 0));
  vec2 grad = vec2(texture(uHeat, uv + vec2(tx.x, 0.0)).r - texture(uHeat, uv - vec2(tx.x, 0.0)).r,
                   texture(uHeat, uv + vec2(0.0, tx.y)).r - texture(uHeat, uv - vec2(0.0, tx.y)).r);
  vec2 rise = vec2(0.0, -uTime * 0.9);
  vec2 n = vec2(noise(uv * vec2(22.0, 12.0) + rise), noise(uv * vec2(22.0, 12.0) + rise + 7.3)) - 0.5;
  vec2 off = n * heat * 0.03 + grad * 0.06;
  vec3 col = vec3(img(uv + off * 1.08).r, img(uv + off).g, img(uv + off * 0.92).b);
  float tint = smoothstep(0.04, 0.9, heat);
  vec3 tc = temper(heat);
  col = mix(col, 1.0 - (1.0 - col) * (1.0 - tc * 0.85), tint * 0.75);
  col += tc * pow(heat, 2.0) * 0.22;
  outColor = vec4(col, 1.0);
}`;

// C. Pixel temper: the photo resolves from coarse pixel blocks on load, and
// the cursor re-pixelates what it touches, and hot blocks glow.
const PIXEL_FRAG = `${COMMON}
void main() {
  vec2 px = vUv * uRes;
  float heat = texture(uHeat, vUv).r;
  float r = hash(floor(px / (64.0 * uDpr)));
  float pop = clamp(uIntro * 1.45 - r * 0.45, 0.0, 1.0);
  float amt = max(1.0 - smoothstep(0.0, 1.0, pop), smoothstep(0.05, 0.75, heat));
  float level = floor(amt * 6.0);
  float bs = level < 0.5 ? 1.0 : exp2(level) * uDpr;
  vec2 cell = (floor(px / bs) + 0.5) * bs;
  vec3 col = textureLod(uImage, cover(cell / uRes), blockLod(bs)).rgb;
  if (bs > 2.0 * uDpr) {
    float ch = texture(uHeat, cell / uRes).r;
    col += temper(ch) * 0.2 * smoothstep(0.05, 0.6, ch) * (0.6 + 0.4 * hash(cell));
  }
  // Intro: blocks flash straw as they appear out of the dark
  col = mix(BG, col, smoothstep(0.0, 0.3, pop)) + STRAW * 0.35 * smoothstep(0.0, 0.15, pop) * (1.0 - smoothstep(0.15, 0.5, pop));
  outColor = vec4(col, 1.0);
}`;

// E. Forge: hot areas melt into flickering, colour-split pixel blocks over a
// light heat shimmer and faint lens. Heat tints the photo's own colours rather
// than painting over them. The intro burns the photo in, cooling unevenly.
const FORGE_FRAG = `${COMMON}
void main() {
  vec2 uv = vUv;
  float aspect = uRes.x / uRes.y;
  float cool = clamp(uIntro * 1.4 - noise(uv * uRes / (110.0 * uDpr)) * 0.4, 0.0, 1.0);
  float cursorH = texture(uHeat, uv).r;
  float introH = 1.0 - smoothstep(0.0, 1.0, cool);
  float h = max(cursorH, introH);

  vec2 tx = 1.0 / vec2(textureSize(uHeat, 0));
  vec2 grad = vec2(texture(uHeat, uv + vec2(tx.x, 0.0)).r - texture(uHeat, uv - vec2(tx.x, 0.0)).r,
                   texture(uHeat, uv + vec2(0.0, tx.y)).r - texture(uHeat, uv - vec2(0.0, tx.y)).r);
  vec2 rise = vec2(0.0, -uTime * 1.1);
  vec2 n = vec2(noise(uv * vec2(18.0, 10.0) + rise), noise(uv * vec2(18.0, 10.0) + rise + 7.3)) - 0.5;
  vec2 dv = uv - uPointer;
  float core = (1.0 - smoothstep(0.0, 1.0, length(dv * vec2(aspect, 1.0)) / 0.15)) * uPresence;
  vec2 suv = uv + n * h * 0.018 + grad * 0.015 - dv * 0.08 * core;

  float ca = 0.004 * h + 0.003 * core;
  vec3 col = vec3(img(suv + vec2(ca, 0.0)).r, img(suv).g, img(suv - vec2(ca, 0.0)).b);
  float melt = smoothstep(0.25, 0.9, h) * 5.0;
  // Crossfade into the first block size so the melt has no hard rim
  float blockMix = smoothstep(0.5, 1.5, melt);
  if (blockMix > 0.0) {
    float bs = exp2(max(floor(melt), 1.0) + 1.0) * uDpr;
    vec2 cell = floor(suv * uRes / bs);
    vec2 c = (cell + 0.5) * bs / uRes;
    // Blurrier mip = the block's average colour; split only on cursor heat
    float lod = blockLod(bs);
    vec2 o = vec2(5.0 * uDpr / uRes.x, 0.0) * cursorH;
    vec3 bc = vec3(textureLod(uImage, cover(c + o), lod).r, textureLod(uImage, cover(c), lod).g, textureLod(uImage, cover(c - o), lod).b);
    // Flicker centred on 1 so blocks don't darken or lighten on average
    bc *= 1.0 + (hash(cell + floor(uTime * 10.0)) - 0.5) * 0.24 * h;
    col = mix(col, bc, blockMix);
  }

  // Multiply-tint keeps the photo's colours; the glow follows its brightness
  float th = max(cursorH, introH * 0.55);
  vec3 tc = temper(th);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 heated = col * mix(vec3(1.0), tc * 1.7, 0.6) + tc * lum * 0.35;
  col = mix(col, heated, smoothstep(0.05, 0.9, th));
  col += tc * th * th * 0.14 * (0.4 + lum);
  col = mix(BG, col, smoothstep(0.0, 0.2, uIntro));
  outColor = vec4(col, 1.0);
}`;

export function createHeroGL(canvas: HTMLCanvasElement, src: string, opts: Options): HeroGL | null {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) { opts.onFail(); return null; }

  const compile = (type: number, source: string) => {
    const s = gl.createShader(type);
    if (!s) throw new Error('context lost');
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  let vert: WebGLShader;
  const program = (frag: string) => {
    const p = gl.createProgram();
    if (!p) throw new Error('context lost');
    gl.attachShader(p, vert);
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const loc = new Map<string, WebGLUniformLocation | null>();
    return { p, u: (name: string) => (loc.has(name) ? loc.get(name)! : loc.set(name, gl.getUniformLocation(p, name)).get(name)!) };
  };

  type Program = ReturnType<typeof program>;
  let heatUpdate: Program;
  let display: Record<Exclude<HeroEffect, 'combo'>, Program>;
  try {
    if (gl.isContextLost()) throw new Error('context lost');
    vert = compile(gl.VERTEX_SHADER, VERT);
    heatUpdate = program(HEAT_FRAG);
    display = { lens: program(LENS_FRAG), heat: program(HEAT_DISPLAY_FRAG), pixel: program(PIXEL_FRAG), forge: program(FORGE_FRAG) };
  } catch (err) {
    console.warn('[hero-gl]', err);
    opts.onFail();
    return null;
  }

  // One triangle that covers the screen
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const makeTex = (w: number, h: number) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0.5, 0.5, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, fb };
  };

  let heatBufs: { t: WebGLTexture; fb: WebGLFramebuffer }[] = [];
  let heatW = 1, heatH = 1;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (w === canvas.width && h === canvas.height && heatBufs.length) return;
    canvas.width = w;
    canvas.height = h;
    heatBufs.forEach(({ t, fb }) => { gl.deleteTexture(t); gl.deleteFramebuffer(fb); });
    heatW = Math.max(1, Math.round(w * HEAT_SCALE));
    heatH = Math.max(1, Math.round(h * HEAT_SCALE));
    heatBufs = [makeTex(heatW, heatH), makeTex(heatW, heatH)];
  };

  const image = gl.createTexture();
  let imgSize: [number, number] = [1, 1];
  let hasImage = false;
  const setImage = async (url: string) => {
    const el = new Image();
    el.src = url;
    await el.decode();
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    imgSize = [el.naturalWidth, el.naturalHeight];
    hasImage = true;
  };

  // Pointer state, all in canvas UV (0-1, y up)
  let effect = opts.effect;
  let ambient = opts.ambient;
  const target = { x: 0.5, y: 0.5 };
  const pos = { x: 0.5, y: 0.5 };
  const from = { x: 0.5, y: 0.5 };
  const vel = { x: 0, y: 0 };
  let presence = 0, presenceTarget = 0;
  // Builds while the pointer keeps moving; widens the Forge trail
  let surge = 0;
  let introStart = -Infinity;
  let introPending = false;
  let introMs = opts.introMs;
  let introCue = opts.introCue ?? 1;
  const focus = opts.focus ?? [50, 50];

  const onMove = (e: PointerEvent) => {
    if (ambient) return;
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = 1 - (e.clientY - r.top) / r.height;
    const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    if (inside && presence < 0.01) { pos.x = from.x = x; pos.y = from.y = y; }
    target.x = x; target.y = y;
    presenceTarget = inside ? 1 : 0;
  };
  const onLeave = () => { if (!ambient) presenceTarget = 0; };
  addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);

  let visible = true;
  let raf = 0;
  let last = performance.now();
  let ready = false;
  let ping = 0;

  const draw = (now: number) => {
    raf = 0;
    // Resizing clears the canvas, so do it here rather than in the observer
    if (needsResize) { needsResize = false; resize(); }
    // Decide on the intro at the first frame, so onReady follows in the same frame
    if (!ready && (typeof opts.intro === 'function' ? opts.intro() : opts.intro)) {
      introStart = now;
      introPending = true;
    }
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const t = now / 1000;

    if (ambient) {
      target.x = 0.5 + 0.3 * Math.sin(t * 0.23) + 0.08 * Math.sin(t * 0.61);
      target.y = 0.55 + 0.2 * Math.sin(t * 0.17 + 1.3);
      presenceTarget = 1;
    }
    const ease = 1 - Math.exp(-dt * 10);
    const px = pos.x, py = pos.y;
    pos.x += (target.x - pos.x) * ease;
    pos.y += (target.y - pos.y) * ease;
    presence += (presenceTarget - presence) * (1 - Math.exp(-dt * 6));
    if (dt > 0) {
      const ve = 1 - Math.exp(-dt * 8);
      vel.x += ((pos.x - px) / dt - vel.x) * ve;
      vel.y += ((pos.y - py) / dt - vel.y) * ve;
    }

    const introDur = introMs ?? INTRO_MS[effect];
    const intro = Math.min(Math.max((now - introStart) / introDur, 0), 1);
    if (introPending && intro >= introCue) { introPending = false; opts.onIntroCue?.(); }

    // Heat field pass
    const moved = Math.hypot((pos.x - from.x) * (canvas.width / canvas.height), pos.y - from.y);
    surge = Math.min(1, surge * Math.exp(-dt * 0.8) + moved * 3);
    const strength = effect === 'combo' ? 0
      : effect === 'forge' ? presence * Math.min(moved * (ambient ? 14 : 10) + (ambient ? 0.02 : 0.03 * surge), 0.55)
      : presence * Math.min(moved * (ambient ? 14 : 9) + (ambient ? 0.02 : 0), 0.55);
    const src = heatBufs[ping], dst = heatBufs[1 - ping];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, heatW, heatH);
    gl.useProgram(heatUpdate.p);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, src.t);
    gl.uniform1i(heatUpdate.u('uPrev'), 2);
    gl.uniform2f(heatUpdate.u('uTexel'), 1 / heatW, 1 / heatH);
    gl.uniform2f(heatUpdate.u('uRes'), canvas.width, canvas.height);
    gl.uniform2f(heatUpdate.u('uFrom'), from.x, from.y);
    gl.uniform2f(heatUpdate.u('uPointer'), pos.x, pos.y);
    gl.uniform2f(heatUpdate.u('uVel'), vel.x, vel.y);
    gl.uniform1f(heatUpdate.u('uStrength'), strength);
    gl.uniform1f(heatUpdate.u('uRadius'), effect === 'forge' ? 0.15 + 0.08 * surge : effect === 'pixel' ? 0.1 : 0.09);
    gl.uniform1f(heatUpdate.u('uDecay'), Math.pow(effect === 'pixel' ? 0.972 : 0.975, dt * 60));
    gl.uniform1f(heatUpdate.u('uTime'), t);
    gl.uniform1f(heatUpdate.u('uSweep'), effect === 'heat' && intro < 1 ? intro * 1.3 - 0.15 : -2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ping = 1 - ping;
    from.x = pos.x; from.y = pos.y;

    // Display pass
    const sheen = Math.min(Math.max((now - introStart - introDur) / COMBO_SHEEN_MS, 0), 1);
    const mode = effect === 'combo' ? (intro < 1 ? 'pixel' : 'lens') : effect;
    const prog = display[mode];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.uniform1i(prog.u('uImage'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, heatBufs[ping].t);
    gl.uniform1i(prog.u('uHeat'), 1);
    gl.uniform2f(prog.u('uRes'), canvas.width, canvas.height);
    gl.uniform2f(prog.u('uImgSize'), imgSize[0], imgSize[1]);
    gl.uniform2f(prog.u('uFocus'), focus[0] / 100, 1 - focus[1] / 100);
    gl.uniform1f(prog.u('uTime'), t);
    gl.uniform1f(prog.u('uIntro'), effect === 'combo' && intro >= 1 ? sheen : intro);
    gl.uniform2f(prog.u('uPointer'), pos.x, pos.y);
    gl.uniform2f(prog.u('uVel'), vel.x, vel.y);
    gl.uniform1f(prog.u('uPresence'), effect === 'combo' ? presence * sheen : presence);
    gl.uniform1f(prog.u('uDpr'), Math.min(devicePixelRatio || 1, MAX_DPR));
    gl.uniform1f(prog.u('uRadius'), 0.17);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!ready) { ready = true; opts.onReady(); }
    schedule();
  };

  const schedule = () => {
    if (!raf && visible && !document.hidden && hasImage) raf = requestAnimationFrame(draw);
  };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };

  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { last = performance.now(); schedule(); } else stop(); });
  io.observe(canvas);
  const onVisibility = () => { if (document.hidden) stop(); else { last = performance.now(); schedule(); } };
  document.addEventListener('visibilitychange', onVisibility);
  let needsResize = false;
  const ro = new ResizeObserver(() => { needsResize = true; schedule(); });
  ro.observe(canvas);

  let dead = false;
  const onLost = (e: Event) => { e.preventDefault(); dead = true; stop(); opts.onFail(); };
  canvas.addEventListener('webglcontextlost', onLost);

  resize();
  setImage(src).then(() => {
    if (dead) return;
    schedule();
  }, () => opts.onFail());

  return {
    setEffect(next) { effect = next; },
    async setImage(url) { await setImage(url); },
    setIntroTiming(ms, cue) { introMs = ms; introCue = cue; },
    setAmbient(on) { ambient = on; if (!on) presenceTarget = 0; },
    replayIntro() { introStart = performance.now(); introPending = true; },
    destroy() {
      dead = true;
      stop();
      io.disconnect();
      ro.disconnect();
      removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

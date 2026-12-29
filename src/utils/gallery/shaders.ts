// GLSL for the gallery. Positions are CSS px from the canvas's top-left; shaders convert to NDC.

const TEMPER = /* glsl */ `
vec3 temper(float t) {
  vec3 straw = vec3(0.941, 0.843, 0.549);
  vec3 bronze = vec3(0.788, 0.541, 0.294);
  vec3 purple = vec3(0.635, 0.349, 1.0);
  return t < 0.5 ? mix(straw, bronze, t * 2.0) : mix(bronze, purple, t * 2.0 - 1.0);
}`;

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { return 0.5 * noise(p) + 0.3 * noise(p * 2.1) + 0.2 * noise(p * 4.3); }`;

export const PHOTO_VERT = /* glsl */ `#version 300 es
in vec2 aPos;
uniform vec4 uRect;
uniform vec2 uView;
uniform float uBend;
uniform float uBulge;
uniform vec2 uTilt;
uniform float uLift;
out vec2 vUv;
out vec2 vPos;
void main() {
  vUv = aPos;
  // Tilt in 3D around the tile centre; uTilt is sin(angle) for x and y
  vec2 l = (aPos - 0.5) * uRect.zw * (1.0 + uLift);
  float z = -(l.x * uTilt.x + l.y * uTilt.y);
  float w = 1.0 - z / 1200.0;
  vec2 p = uRect.xy + uRect.zw * 0.5 + l / w;
  p.y += uBend * sin(3.14159265 * clamp(p.x / uView.x, 0.0, 1.0));
  vPos = p;
  vec2 ndc = p / uView * 2.0 - 1.0;
  ndc.y = -ndc.y;
  // Lens: s' = s(1+k)/(1+k s²); layout.ts unbulge() inverts this for picking
  float s = length(ndc) / 1.41421356;
  if (uBulge != 0.0 && s > 0.0) ndc *= (1.0 + uBulge) / (1.0 + uBulge * s * s);
  // Multiplying by w keeps the texture perspective-correct across the tilt
  gl_Position = vec4(ndc * w, 0.0, w);
}`;

export const PHOTO_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vPos;
uniform sampler2D uTex;
uniform vec2 uTexSize;
uniform vec4 uRect;
uniform vec4 uCover;
uniform float uDpr;
uniform float uRadius;
uniform float uReveal;
uniform float uHeat;
uniform float uHeatSize;
uniform vec2 uMouse;
uniform float uTemper;
uniform float uRgb;
uniform float uFocus;
uniform float uAlpha;
uniform int uHoverMode;
uniform float uHover;
uniform vec2 uLook;
uniform float uLight;
uniform float uDim;
uniform float uEdge;
out vec4 outColor;
${TEMPER}

float uvZoom = 0.0;
vec2 uvShift = vec2(0.0);

vec3 sampleAt(vec2 local, float block) {
  // Spotlight zooms in slightly and shifts against the tilt for depth
  local = (local - uRect.zw * 0.5) / (1.0 + uvZoom) + uRect.zw * 0.5 + uvShift;
  vec2 uv = local / uRect.zw * uCover.xy + uCover.zw;
  // Explicit lod: implicit derivatives jump at block edges and leave seams
  float texPerPx = uCover.x * uTexSize.x / uRect.z;
  // One block, or one device pixel when not pixelating
  float lod = log2(max(texPerPx * (block > 1.0 ? block : 1.0 / uDpr) / (1.0 + uvZoom), 1.0)) - 0.5;
  if (uRgb == 0.0) return textureLod(uTex, uv, lod).rgb;
  vec2 off = vec2(0.0, uRgb / uRect.w * uCover.y);
  return vec3(textureLod(uTex, uv + off, lod).r, textureLod(uTex, uv, lod).g, textureLod(uTex, uv - off, lod).b);
}

void main() {
  vec2 local = vUv * uRect.zw;
  vec2 q = abs(local - uRect.zw * 0.5) - uRect.zw * 0.5 + uRadius;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;

  // Whole-tile pixelation: load-in and the viewer burst
  float block = max((1.0 - uReveal) * 32.0, sin(3.14159265 * uTemper) * 40.0);
  block = block > 1.5 ? floor(block / 2.0) * 2.0 : 1.0;

  float hs = 0.0;
  float hc = 0.0;
  vec3 col;
  if (uHoverMode == 0) {
    // Heat: judged per cell so melted pixels stay square
    float cell = 12.0;
    vec2 c = (floor(local / cell) + 0.5) * cell;
    hc = uHeat * smoothstep(uHeatSize, uHeatSize * 0.15, distance(uRect.xy + c, uMouse));
    hs = uHeat * smoothstep(uHeatSize * 1.4, 0.0, distance(vPos, uMouse));
    if (hc > 0.5 && block < cell) block = cell;
    vec2 p = block > 1.0 ? (floor(local / block) + 0.5) * block : local;
    col = sampleAt(p, block);
  } else if (uHoverMode == 1) {
    uvZoom = 0.05 * uHover;
    uvShift = -uLook * uRect.zw * 0.5 * uvZoom / (1.0 + uvZoom) * 0.8;
    vec2 p = block > 1.0 ? (floor(local / block) + 0.5) * block : local;
    col = sampleAt(p, block);
    // A soft light where the cursor is, like the project cards
    float dist = distance(vPos, uMouse);
    float wash = smoothstep(uHeatSize * 2.2, 0.0, dist) * uHover * uLight;
    col *= 1.0 + 0.6 * wash;
    col += vec3(0.635, 0.349, 1.0) * 0.1 * wash;
    // The border near the cursor glows straw -> bronze -> purple
    float band = smoothstep(-3.0, -1.5, d) * (1.0 - smoothstep(-0.5, 0.5, d));
    float rimT = clamp(dist / (uHeatSize * 1.9), 0.0, 1.0);
    col = mix(col, temper(rimT), band * uHover * uLight * (1.0 - smoothstep(0.55, 1.0, rimT)));
  } else {
    // Lens: a loupe under the cursor
    vec2 m = uMouse - uRect.xy;
    float r = uHeatSize * 0.55;
    float dist = distance(local, m);
    float inside = (1.0 - smoothstep(r - 1.5, r, dist)) * uHover;
    float mag = 1.0 + 1.2 * inside;
    vec2 p = m + (local - m) / mag;
    p = block > 1.0 ? (floor(p / block) + 0.5) * block : p;
    col = sampleAt(p, block);
    float rim = smoothstep(r - 5.0, r - 1.0, dist) * (1.0 - smoothstep(r, r + 1.5, dist)) * uHover;
    col = mix(col, temper(0.5 + 0.5 * (m.y - local.y) / r), rim * 0.85);
    col *= 1.0 + 0.15 * inside;
  }

  float glow = hs * 0.22 + step(0.5, hc) * hc * 0.18 + sin(3.14159265 * uTemper) * 0.3 + (1.0 - uReveal) * 0.35;
  // Glow mostly lifts the lights; dark areas only warm slightly
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col += temper(clamp(hs + uTemper * 0.6, 0.0, 1.0)) * glow * (0.3 + 0.7 * lum);

  // Other tiles step back while one is in the light
  col = mix(col, vec3(lum) * 0.5, uDim * 0.7);

  float aa = 1.0 / uDpr;
  float a = (1.0 - smoothstep(-aa, aa, d)) * uAlpha * smoothstep(0.0, 0.25, uReveal);

  // Faint 1px edge so dark photos don't melt into the viewer backdrop
  col = mix(col, vec3(1.0), smoothstep(-1.25, -0.75, d) * uEdge);

  float ring = uFocus * (smoothstep(-4.0, -3.0, d) - smoothstep(-1.0, 0.0, d));
  col = mix(col, vec3(0.71, 0.48, 1.0), ring);

  outColor = vec4(col * a, a);
}`;

export const FULL_VERT = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const FILL_FRAG = /* glsl */ `#version 300 es
precision mediump float;
uniform vec4 uColor;
out vec4 outColor;
void main() { outColor = vec4(uColor.rgb * uColor.a, uColor.a); }`;

export const GLOW_VERT = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

/** Viewer backdrop: scrim, lifted toward the card colour in a halo around the photo */
export const GLOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec4 uColor;
uniform vec2 uView;
uniform vec4 uRect;
uniform float uGlow;
out vec4 outColor;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uView;
  // Distance outside the photo rect; the halo fades over ~a quarter of the screen
  vec2 q = abs(p - (uRect.xy + uRect.zw * 0.5)) - uRect.zw * 0.5;
  float d = length(max(q, 0.0));
  float lift = exp(-d / (0.16 * min(uView.x, uView.y))) * uGlow;
  vec3 col = mix(uColor.rgb, vec3(0.11, 0.11, 0.135), min(lift, 2.0));
  // Dither: dark gradients band visibly at 8 bits
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  col += (n - 0.5) / 255.0;
  outColor = vec4(col * uColor.a, uColor.a);
}`;

/** Two photos, each contained in its own rect, mixed by one of three effects */
export const TRANSITION_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uA;
uniform sampler2D uB;
uniform vec2 uSizeA;
uniform vec2 uSizeB;
uniform vec4 uRectA;
uniform vec4 uRectB;
uniform vec2 uView;
uniform float uDpr;
uniform float uRadius;
uniform float uProg;
uniform float uDir;
uniform int uMode;
uniform float uTime;
uniform float uEdge;
out vec4 outColor;
${TEMPER}
${NOISE}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec4 photo(sampler2D tex, vec2 size, vec4 rect, vec2 p, float block) {
  vec2 local = p - rect.xy;
  vec2 q = abs(local - rect.zw * 0.5) - rect.zw * 0.5 + uRadius;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  float a = 1.0 - smoothstep(-1.0 / uDpr, 1.0 / uDpr, d);
  if (a <= 0.0) return vec4(0.0);
  if (block > 1.0) local = (floor(local / block) + 0.5) * block;
  float lod = log2(max(size.x / rect.z * (block > 1.0 ? block : 1.0 / uDpr), 1.0)) - 0.5;
  vec3 c = textureLod(tex, clamp(local / rect.zw, 0.0, 1.0), lod).rgb;
  c = mix(c, vec3(1.0), smoothstep(-1.25, -0.75, d) * uEdge);
  return vec4(c * a, a);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr;
  float t = uProg;
  float burst = sin(3.14159265 * t);
  vec4 col;

  if (uMode == 0) {
    // Temper: both pixelate, swap at peak heat, then cool
    float block = floor(burst * 40.0 / 2.0) * 2.0;
    block = block > 1.5 ? block : 1.0;
    vec4 a = photo(uA, uSizeA, uRectA, p, block);
    vec4 b = photo(uB, uSizeB, uRectB, p, block);
    col = mix(a, b, smoothstep(0.35, 0.65, t));
    col.rgb += temper(t) * burst * 0.35 * (0.3 * col.a + 0.7 * luma(col.rgb));
  } else if (uMode == 1) {
    // Heat wipe: a hot front crosses in the travel direction and ripples what it touches
    float nx = p.x / uView.x;
    if (uDir < 0.0) nx = 1.0 - nx;
    float edge = nx - mix(-0.25, 1.25, t);
    float heat = smoothstep(0.22, 0.0, abs(edge));
    vec2 wob = vec2(0.0, sin(p.y * 0.045 + uTime * 9.0) * 14.0 + (fbm(p * 0.02 + uTime) - 0.5) * 24.0) * heat;
    vec4 a = photo(uA, uSizeA, uRectA, p + wob, 1.0);
    vec4 b = photo(uB, uSizeB, uRectB, p + wob, 1.0);
    col = mix(b, a, smoothstep(-0.02, 0.02, edge));
    col.rgb += temper(1.0 - heat) * heat * 0.45 * (0.3 * col.a + 0.7 * luma(col.rgb));
  } else {
    // Liquid: noise decides which pixels have flowed into the next photo
    float n = fbm(p * 0.006 + vec2(uDir * t * 0.4, 0.0));
    float th = mix(-0.15, 1.15, t);
    float m = smoothstep(th - 0.08, th + 0.08, n);
    vec2 flow = (vec2(fbm(p * 0.01 + 3.1), fbm(p * 0.01 + 7.7)) - 0.5) * burst * 50.0;
    vec4 a = photo(uA, uSizeA, uRectA, p + flow * (1.0 - m), 1.0);
    vec4 b = photo(uB, uSizeB, uRectB, p - flow * m, 1.0);
    col = mix(b, a, m);
    float rim = smoothstep(0.1, 0.0, abs(n - th)) * burst;
    col.rgb += temper(0.8) * rim * 0.5 * col.a;
  }
  outColor = col;
}`;

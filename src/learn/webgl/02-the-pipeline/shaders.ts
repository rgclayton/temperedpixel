// The small triangle in step 4. Corners are in clip space: -1 to 1 on both axes.
export const TRIANGLE_VERT = `#version 300 es
const vec2 CORNERS[3] = vec2[3](vec2(-0.6, -0.5), vec2(0.6, -0.5), vec2(0.0, 0.6));

void main() {
  gl_Position = vec4(CORNERS[gl_VertexID], 0.0, 1.0);
}`;

export const SOLID_FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

void main() {
  outColor = vec4(0.94, 0.84, 0.55, 1.0); // straw
}`;

// "Why one big triangle?": the full-screen triangle (or a two-triangle quad), zoomed out
export const CLIP_VERT = `#version 300 es
uniform float uZoom;
uniform vec2 uCenter;
uniform bool uQuad;
out vec2 vUv;
out vec2 vClip;
out vec3 vBary;

const vec2 TRI[3] = vec2[3](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
const vec2 QUAD[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(-1, 1), vec2(-1, 1), vec2(1, -1), vec2(1, 1));

void main() {
  int i = gl_VertexID;
  vec2 p = uQuad ? QUAD[i] : TRI[i];
  int c = i % 3;
  // Each corner gets one axis set, so the smallest component is the distance to an edge
  vBary = vec3(c == 0, c == 1, c == 2);
  vClip = p;
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4((p - uCenter) * uZoom, 0.0, 1.0);
}`;

export const CLIP_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vClip;
in vec3 vBary;
out vec4 outColor;

void main() {
  vec3 col = vec3(vUv, 0.5);
  // Dim the parts that would be clipped off the real canvas
  if (any(greaterThan(abs(vClip), vec2(1.0)))) col *= 0.28;
  vec3 a = smoothstep(vec3(0.0), fwidth(vBary) * 1.5, vBary);
  float edge = 1.0 - min(min(a.x, a.y), a.z);
  outColor = vec4(mix(col, vec3(1.0), edge), 1.0);
}`;

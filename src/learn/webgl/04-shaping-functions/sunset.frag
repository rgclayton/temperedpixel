#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uTime;
in vec2 vUv;
out vec4 outColor;

// TemperedPixel's temper colours, from the hero shader
const vec3 STRAW = vec3(0.941, 0.843, 0.549);
const vec3 BRONZE = vec3(0.788, 0.541, 0.294);
const vec3 PURPLE = vec3(0.635, 0.349, 1.0);
const vec3 BG = vec3(0.067, 0.067, 0.078);

// pow(x, 2.0) is undefined for x < 0, so square by hand
float sq(float x) { return x * x; }

// 0 = straw (cool), 0.5 = bronze, 1 = purple (hot)
vec3 temper(float h) {
  return h < 0.5 ? mix(STRAW, BRONZE, h * 2.0) : mix(BRONZE, PURPLE, h * 2.0 - 1.0);
}

void main() {
  // Sky: straw near the horizon, purple at the top
  vec3 col = temper(smoothstep(0.3, 1.0, vUv.y));

  // Sun: a soft glow, kept round by scaling x by the aspect ratio
  float aspect = uResolution.x / uResolution.y;
  vec2 p = vUv * vec2(aspect, 1.0);
  vec2 sun = vec2(0.5 * aspect, 0.42);
  float glow = exp(-sq(length(p - sun) / 0.12));
  col = mix(col, vec3(1.0, 0.96, 0.88), glow);

  // Ground: everything below a gentle wave
  float horizon = 0.35 + 0.02 * sin(vUv.x * 10.0 + uTime);
  float ground = 1.0 - smoothstep(horizon - 0.004, horizon + 0.004, vUv.y);
  col = mix(col, BG, ground);

  outColor = vec4(col, 1.0);
}

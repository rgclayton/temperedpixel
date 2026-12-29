#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform vec2 uMouse;
uniform float uTime;
out vec4 outColor;

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec2 m = (uMouse - 0.5 * uResolution) / uResolution.y;
  float r = 0.12 + 0.04 * sin(uTime * 2.0);
  float d = length(p - m) / r;
  float glow = exp(-d * d);
  // Rings move outward over time
  float rings = 0.5 + 0.5 * sin(length(p - m) * 40.0 - uTime * 3.0);
  vec3 col = vec3(0.07, 0.07, 0.08) + vec3(0.635, 0.349, 1.0) * (glow + rings * glow * 0.4);
  outColor = vec4(col, 1.0);
}

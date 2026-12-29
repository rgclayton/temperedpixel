#version 300 es
precision highp float;

uniform vec2 uResolution; // canvas size in device pixels
uniform vec2 uMouse;      // pointer in device pixels, origin bottom-left
uniform float uTime;      // seconds of play time

out vec4 outColor;

void main() {
  // Origin in the middle; dividing by height keeps circles round
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec2 m = (uMouse - 0.5 * uResolution) / uResolution.y;

  float radius = 0.15 + 0.03 * sin(uTime * 2.0);
  float d = length(p - m);
  // 1 inside, 0 outside, with a soft edge (lesson 04 covers smoothstep)
  float inside = 1.0 - smoothstep(radius - 0.01, radius, d);

  vec3 bg = vec3(0.07, 0.07, 0.08);
  vec3 purple = vec3(0.635, 0.349, 1.0);
  outColor = vec4(mix(bg, purple, inside), 1.0);
}

#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform float uWidth; // soft edge in pixels
out vec4 outColor;

void main() {
  float mid = uResolution.x * 0.5;
  bool soft = gl_FragCoord.x > mid;
  vec2 centre = vec2(soft ? mid * 1.5 : mid * 0.5, uResolution.y * 0.5);
  float r = uResolution.y * 0.36;
  float d = length(gl_FragCoord.xy - centre);

  // Left: step, a hard edge. Right: smoothstep over uWidth pixels.
  float inside = soft ? 1.0 - smoothstep(r - uWidth, r, d) : 1.0 - step(r, d);

  vec3 col = mix(vec3(0.07, 0.07, 0.08), vec3(0.635, 0.349, 1.0), inside);
  outColor = vec4(col, 1.0);
}

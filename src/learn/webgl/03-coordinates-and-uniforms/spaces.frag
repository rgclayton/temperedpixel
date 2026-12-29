#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform vec2 uMouse;
uniform int uSpace; // 0 = vUv, 1 = pixels, 2 = centred with aspect correction
in vec2 vUv;
out vec4 outColor;

// 1 on grid lines, 0 between; fwidth keeps lines about one pixel wide
float grid(vec2 p, float spacing) {
  vec2 dist = abs(fract(p / spacing + 0.5) - 0.5) * spacing;
  vec2 a = smoothstep(vec2(0.0), fwidth(p) * 1.2, dist);
  return 1.0 - min(a.x, a.y);
}

void main() {
  vec2 p;
  vec2 centre;
  float radius;
  float spacing;
  if (uSpace == 0) {
    p = vUv;
    centre = vec2(0.5);
    radius = 0.25;
    spacing = 0.1;
  } else if (uSpace == 1) {
    p = gl_FragCoord.xy;
    centre = 0.5 * uResolution;
    radius = 0.25 * uResolution.y;
    spacing = 100.0;
  } else {
    p = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
    centre = vec2(0.0);
    radius = 0.25;
    spacing = 0.1;
  }

  vec3 col = vec3(0.07, 0.07, 0.08) + grid(p, spacing) * 0.14;

  // The axes, where x or y is 0
  vec2 w = fwidth(p) * 2.0;
  float axis = 1.0 - min(smoothstep(0.0, w.x, abs(p.x)), smoothstep(0.0, w.y, abs(p.y)));
  col = mix(col, vec3(0.94, 0.84, 0.55), axis);

  // A circle with "radius 0.25" in this space
  float d = length(p - centre);
  float disc = 1.0 - smoothstep(radius - fwidth(d), radius, d);
  col = mix(col, vec3(0.635, 0.349, 1.0), disc * 0.6);

  // Pointer dot
  float m = length(gl_FragCoord.xy - uMouse) / (uResolution.y / 200.0);
  col = mix(col, vec3(1.0), 1.0 - smoothstep(3.0, 4.0, m));

  outColor = vec4(col, 1.0);
}

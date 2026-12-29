#version 300 es
precision highp float;

uniform int uFn;
uniform float uA;
uniform float uB;
uniform bool uWide; // x from -1 to 1 instead of 0 to 1
in vec2 vUv;
out vec4 outColor;

float sq(float x) { return x * x; }

float f(float x) {
  if (uFn == 0) return step(uA, x);
  if (uFn == 1) return smoothstep(uA, uB, x);
  if (uFn == 2) return mix(uA, uB, x);
  if (uFn == 3) return clamp(x, uA, uB);
  if (uFn == 4) return fract(x * uA);
  if (uFn == 5) return 0.5 + 0.5 * sin(x * uA);
  if (uFn == 6) return abs(x);
  if (uFn == 7) return sq(x);
  return pow(x, uA);
}

const float STRIP = 0.1;

void main() {
  float x = uWide ? vUv.x * 2.0 - 1.0 : vUv.x;
  float y = f(x);
  bool bad = isnan(y) || isinf(y);

  // Bottom strip: the value as a shade, which is how it looks inside a shader
  if (vUv.y < STRIP) {
    outColor = vec4(bad ? vec3(0.3, 0.0, 0.0) : vec3(clamp(y, 0.0, 1.0)), 1.0);
    return;
  }

  // Plot area: y from -0.2 to 1.2
  float py = mix(-0.2, 1.2, (vUv.y - STRIP) / (1.0 - STRIP));
  vec3 col = vec3(0.07, 0.07, 0.08);
  float pw = fwidth(py);
  float guides = 1.0 - smoothstep(0.0, pw * 1.5, min(abs(py), abs(py - 1.0)));
  float xw = fwidth(x);
  guides = max(guides, 1.0 - smoothstep(0.0, xw * 1.5, abs(x)));
  col += guides * 0.18;

  if (!bad) {
    // Fill between 0 and the curve
    if ((py > 0.0 && py < y) || (py < 0.0 && py > y)) col += vec3(0.635, 0.349, 1.0) * 0.18;
    // Line about 2px thick: distance to the curve in pixels
    float dist = abs(py - y) / max(fwidth(py - y), 1e-5);
    col = mix(col, vec3(0.71, 0.48, 1.0), 1.0 - smoothstep(1.0, 2.0, dist));
  }
  outColor = vec4(col, 1.0);
}

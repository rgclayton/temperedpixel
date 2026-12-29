#version 300 es
precision highp float;

// From the vertex shader: (0, 0) bottom-left to (1, 1) top-right
in vec2 vUv;

// Whatever you write here becomes this pixel's colour: red, green, blue, alpha (0 to 1)
out vec4 outColor;

void main() {
  outColor = vec4(vUv.x, vUv.y, 0.5, 1.0);
}

#version 300 es
precision highp float;

uniform sampler2D uImage;
uniform vec2 uResolution; // canvas size in pixels
uniform vec2 uMouse;      // pointer in pixels, origin bottom-left
uniform float uRadius;    // spotlight radius in pixels
uniform float uSoftness;  // edge blur in pixels
uniform float uRipple;    // ripple strength in pixels (0 = off)
uniform float uTime;      // seconds

in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 pixel = vUv * uResolution;
  vec2 toPixel = pixel - uMouse;
  float dist = length(toPixel);

  // Ripple: nudge where we read the photo, outward from the pointer.
  // CSS and canvas 2D can't do this: it moves every pixel differently.
  float fade = 1.0 - smoothstep(0.0, uRadius * 1.5, dist);
  float wave = sin(dist * 0.08 - uTime * 4.0) * uRipple * fade;
  vec2 uv = vUv + normalize(toPixel + 0.0001) * wave / uResolution;

  vec3 color = texture(uImage, uv).rgb;
  vec3 gray = vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))) * 0.6;

  // 1 inside the spotlight, 0 outside, soft in between
  float reveal = 1.0 - smoothstep(uRadius - uSoftness, uRadius, dist);

  outColor = vec4(mix(gray, color, reveal), 1.0);
}

import * as THREE from 'three';
import type { Frame } from './state';

// three.js: the same fragment shader as raw WebGL2. three handles the
// context, geometry, texture upload and uniforms for us.
export function mountThree(panel: HTMLElement, img: HTMLImageElement, fragment: string) {
  const canvas = document.createElement('canvas');
  panel.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const texture = new THREE.Texture(img);
  texture.needsUpdate = true;

  const uniforms = {
    uImage: { value: texture },
    uResolution: { value: new THREE.Vector2() },
    uMouse: { value: new THREE.Vector2() },
    uRadius: { value: 0 },
    uSoftness: { value: 0 },
    uRipple: { value: 0 },
    uTime: { value: 0 },
  };

  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, // three adds the #version line itself
    vertexShader: `
      in vec3 position;
      in vec2 uv;
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: fragment.replace(/^#version.*\n/, ''),
    uniforms,
  });

  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  const camera = new THREE.Camera(); // unused: the vertex shader skips projection

  return (f: Frame) => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    const { width: w, height: h } = canvas;
    uniforms.uResolution.value.set(w, h);
    uniforms.uMouse.value.set(f.x * w, (1 - f.y) * h);
    uniforms.uRadius.value = f.radius * w;
    uniforms.uSoftness.value = f.softness * w;
    uniforms.uRipple.value = f.ripple * (w / 600);
    uniforms.uTime.value = f.time;
    renderer.render(scene, camera);
  };
}

import { createStage, type Stage } from '../../lib/gl';
import type { Frame } from './state';

// Raw WebGL2: we write the setup ourselves (see src/learn/lib/gl.ts).
// No library, so nothing extra to download.
export function mountRaw(panel: HTMLElement, img: HTMLImageElement, fragment: string) {
  const canvas = document.createElement('canvas');
  panel.append(canvas);
  const stage = createStage(canvas);
  if (!stage) {
    panel.textContent = 'WebGL2 is not available in this browser.';
    return { stage: null, render: () => {} };
  }
  stage.setTexture(0, img);
  stage.setFragment(fragment);
  return { stage, render: (f: Frame) => drawSpotlight(stage, f) };
}

export function drawSpotlight(stage: Stage, f: Frame) {
  const [w, h] = stage.size();
  stage.draw({
    uImage: 0,
    uResolution: [w, h],
    uMouse: [f.x * w, (1 - f.y) * h], // GL's y axis points up
    uRadius: f.radius * w,
    uSoftness: f.softness * w,
    uRipple: f.ripple * (w / 600),
    uTime: f.time,
  });
}

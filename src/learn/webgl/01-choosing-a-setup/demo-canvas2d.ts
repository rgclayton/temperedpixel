import type { Frame } from './state';

// Canvas 2D: redraw every frame. Grey photo first, then a colour copy
// cut to a soft circle with a radial gradient.
export function mountCanvas2d(panel: HTMLElement, img: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  panel.append(canvas);
  const ctx = canvas.getContext('2d')!;
  const off = document.createElement('canvas');
  const octx = off.getContext('2d')!;

  return (f: Frame) => {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = off.width = w;
      canvas.height = off.height = h;
    }
    const x = f.x * w;
    const y = f.y * h;
    const r = f.radius * w;
    const soft = f.softness * w;

    ctx.filter = 'grayscale(1) brightness(0.6)';
    ctx.drawImage(img, 0, 0, w, h);
    ctx.filter = 'none';

    octx.globalCompositeOperation = 'source-over';
    octx.clearRect(0, 0, w, h);
    octx.drawImage(img, 0, 0, w, h);
    octx.globalCompositeOperation = 'destination-in';
    const g = octx.createRadialGradient(x, y, Math.max(0, r - soft), x, y, r);
    g.addColorStop(0, '#000');
    g.addColorStop(1, 'transparent');
    octx.fillStyle = g;
    octx.fillRect(0, 0, w, h);

    ctx.drawImage(off, 0, 0);
  };
}

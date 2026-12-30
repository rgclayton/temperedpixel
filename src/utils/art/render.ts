import { alpha, mix } from './color';
import { blobPath, blobPoints, drawMotif, type Ctx, type Motif } from './motifs';
import { rng } from './rng';
import type { Item, Scene } from './scene';

const TAU = Math.PI * 2;

export interface Painter {
  total: number;
  /** Draw items `from` up to (not including) `to` */
  draw: (from: number, to: number) => void;
  finish: () => void;
}

/** Draws a scene at any size: `px` is pixels per scene unit, so preview and print differ only in sharpness. */
export function createPainter(ctx: Ctx, scene: Scene, px: number, photo: ImageBitmap | null): Painter {
  const { w, h } = scene;
  ctx.setTransform(px, 0, 0, px, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  background(ctx, scene);

  const wedge = scene.symmetry ? Math.PI / scene.symmetry : 0;
  const reach = Math.hypot(w, h) / 2 + 10;
  const mirrored = (item: Item) => {
    for (let k = 0; k < scene.symmetry * 2; k++) {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(scene.turn + Math.floor(k / 2) * wedge * 2);
      if (k % 2) ctx.scale(1, -1);
      // Overlap neighbours by under a pixel, or the seams show as hairlines
      const over = 0.6 / px;
      ctx.beginPath();
      ctx.moveTo(-over, -over);
      ctx.lineTo(reach, -over);
      ctx.arc(0, 0, reach, 0, wedge);
      ctx.lineTo(Math.cos(wedge) * reach - Math.sin(wedge) * over, Math.sin(wedge) * reach + Math.cos(wedge) * over);
      ctx.lineTo(-Math.sin(wedge) * over - over, Math.cos(wedge) * over);
      ctx.closePath();
      ctx.clip();
      drawItem(ctx, item, scene, photo);
      ctx.restore();
    }
  };

  return {
    total: scene.items.length,
    draw(from, to) {
      for (const item of scene.items.slice(from, to)) {
        if (scene.symmetry && item.kind !== 'disc') { mirrored(item); continue; }
        ctx.save();
        if (scene.symmetry) ctx.translate(w / 2, h / 2);
        else if (item.kind === 'photo-fill') ctx.translate(w / 2, h / 2);
        drawItem(ctx, item, scene, photo);
        ctx.restore();
      }
    },
    finish: () => grain(ctx, scene),
  };
}

function background(ctx: Ctx, { w, h, bg, bgAngle }: Scene) {
  const d = Math.hypot(w, h) / 2, dx = Math.cos(bgAngle) * d, dy = Math.sin(bgAngle) * d;
  const g = ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy);
  for (let i = 0; i <= 4; i++) g.addColorStop(i / 4, mix(bg[0], bg[1], i / 4));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Film-like grain. The tile covers a fixed number of units, so it looks the same at every size. */
function grain(ctx: Ctx, { w, h, texture, seed }: Scene) {
  if (!texture) return;
  const size = 512, r = rng(`${seed}:grain`);
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const tctx = tile.getContext('2d')!;
  const img = tctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = (r() + r()) * 127.5;
    img.data[i + 3] = 255;
  }
  tctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat')!;
  pattern.setTransform(new DOMMatrix().scale(230 / size));
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = texture * 0.5;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawItem(ctx: Ctx, item: Item, scene: Scene, photo: ImageBitmap | null) {
  const { x, y, size, paint: p } = item;
  switch (item.kind) {
    case 'wash': {
      const g = ctx.createRadialGradient(x, y, 0, x, y, size);
      g.addColorStop(0, alpha(p.a, item.strength));
      g.addColorStop(0.5, alpha(mix(p.a, p.b, 0.5), item.strength * 0.45));
      g.addColorStop(1, alpha(p.b, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - size, y - size, size * 2, size * 2);
      return;
    }
    case 'disc': {
      const g = ctx.createRadialGradient(0, 0, size * 0.3, 0, 0, size);
      g.addColorStop(0, mix(p.a, p.b, 0.7 * p.gradient));
      g.addColorStop(1, p.a);
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, TAU);
      ctx.fillStyle = g;
      ctx.fill();
      return;
    }
    case 'dot':
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fillStyle = p.a;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x - size * 0.28, y - size * 0.3, size * 0.32, 0, TAU);
      ctx.fillStyle = alpha(p.paper, 0.85);
      ctx.fill();
      return;
    case 'ribbon':
      ribbon(ctx, item);
      return;
    case 'motif':
      ctx.translate(x, y);
      if (item.shadow) shadow(ctx, size * (slim[item.motif] ?? 1), scene.line, item.motif in slim ? 0.28 : 0.42);
      ctx.rotate(item.rot);
      ctx.scale(item.flip ? -size : size, size);
      drawMotif(ctx, item.motif, p, item.seed);
      return;
    case 'photo-fill': {
      if (!photo) return;
      ctx.rotate(item.rot);
      ctx.globalAlpha = item.strength;
      if (!scene.symmetry) ctx.globalCompositeOperation = 'soft-light';
      const k = (size * 2) / Math.min(photo.width, photo.height);
      ctx.save();
      // Symmetry looks out from the detail, so it lands at the center of the pattern
      const [sx, sy] = scene.symmetry ? item.spot : [0.5, 0.5];
      const iw = photo.width * k, ih = photo.height * k;
      if (scene.symmetry) mirrorTile(ctx, photo, sx * iw, sy * ih, iw, ih, size);
      else ctx.drawImage(photo, -iw / 2, -ih / 2, iw, ih);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
    case 'photo':
      if (!photo) return;
      ctx.translate(x, y);
      shadow(ctx, size * 1.05, scene.line);
      photoWindow(ctx, item, photo);
  }
}

/** Repeat the photo mirrored at its edges, so a wedge never runs off the picture. */
function mirrorTile(ctx: Ctx, photo: ImageBitmap, ox: number, oy: number, iw: number, ih: number, reach: number) {
  for (let gx = Math.floor((ox - reach) / iw); gx * iw < ox + reach; gx++) {
    for (let gy = Math.floor((oy - reach) / ih); gy * ih < oy + reach; gy++) {
      ctx.save();
      ctx.translate((gx + 0.5) * iw - ox, (gy + 0.5) * ih - oy);
      ctx.scale(gx % 2 ? -1 : 1, gy % 2 ? -1 : 1);
      ctx.drawImage(photo, -iw / 2 - 0.3, -ih / 2 - 0.3, iw + 0.6, ih + 0.6);
      ctx.restore();
    }
  }
}

function photoWindow(ctx: Ctx, item: Extract<Item, { kind: 'photo' }>, photo: ImageBitmap) {
  const { size, paint: p, spot, zoom, petals, seed } = item;
  for (let i = 0; i < petals * 2; i++) {
    ctx.save();
    ctx.rotate((i / (petals * 2)) * TAU);
    const len = size * (i % 2 ? 1.36 : 1.55), w = (size * 4.4) / petals;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.5);
    ctx.quadraticCurveTo(w, -size * 1.15, 0, -len);
    ctx.quadraticCurveTo(-w, -size * 1.15, 0, -size * 0.5);
    const g = ctx.createLinearGradient(0, -size, 0, -len);
    g.addColorStop(0, i % 2 ? p.c : p.b);
    g.addColorStop(1, mix(i % 2 ? p.c : p.b, p.a, p.gradient));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }
  const pts = item.shape === 'blob' ? blobPoints(rng(seed), 0.3) : null;
  const outline = (k: number) => {
    if (pts) {
      ctx.save();
      ctx.scale(size * k, size * k);
      blobPath(ctx, pts);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, size * k, 0, TAU);
    }
  };
  outline(1.12);
  ctx.fillStyle = p.a;
  ctx.fill();
  outline(1.05);
  ctx.fillStyle = p.paper;
  ctx.fill();
  ctx.save();
  outline(1);
  ctx.clip();
  const crop = Math.min(photo.width, photo.height) * zoom;
  const clampTo = (v: number, max: number) => Math.min(max - crop / 2, Math.max(crop / 2, v)) - crop / 2;
  const edge = size * 1.06;
  ctx.drawImage(photo, clampTo(spot[0] * photo.width, photo.width), clampTo(spot[1] * photo.height, photo.height), crop, crop, -edge, -edge, edge * 2, edge * 2);
  // Tint so the photo belongs to the palette
  const g = ctx.createLinearGradient(-size, -size, size, size);
  g.addColorStop(0, p.a);
  g.addColorStop(1, p.b);
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = g;
  ctx.fillRect(-edge, -edge, edge * 2, edge * 2);
  ctx.restore();
}

/** Shapes that don't fill their circle get a smaller, lighter shadow, or it shows as a smudge beside them. */
const slim: Partial<Record<Motif, number>> = { fern: 0.4, paisley: 0.55, beads: 0.3, mushroom: 0.6, tentacle: 0.4, scales: 0.6, nest: 0.75, rays: 0.7, eye: 0.7 };

/** Soft contact shadow, so layers read as cut paper. */
function shadow(ctx: Ctx, size: number, color: string, strength = 0.42) {
  const r = size * 1.22, y = size * 0.1;
  const g = ctx.createRadialGradient(0, y, size * 0.45, 0, y, r);
  g.addColorStop(0, alpha(color, strength));
  g.addColorStop(1, alpha(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-r, y - r, r * 2, r * 2);
}

function ribbon(ctx: Ctx, { pts, size, stripes, paint: p }: Extract<Item, { kind: 'ribbon' }>) {
  const last = pts.length - 1;
  const normals = pts.map((_, i) => {
    const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(last, i + 1)];
    const d = Math.hypot(bx - ax, by - ay) || 1;
    return [-(by - ay) / d, (bx - ax) / d];
  });
  const colors = [p.a, p.paper, p.b, p.c, p.line];
  for (let s = 0; s < stripes; s++) {
    const half = (i: number) => (size / 2) * (1 - s / stripes) * (0.06 + 0.94 * (1 - i / last) ** 0.7);
    const side = (dir: number) => pts.map(([x, y], i) => [x + normals[i][0] * half(i) * dir, y + normals[i][1] * half(i) * dir]);
    const edge = [...side(1), ...side(-1).reverse()];
    ctx.beginPath();
    ctx.moveTo(edge[0][0], edge[0][1]);
    for (let i = 1; i < edge.length; i++) {
      const [x, y] = edge[i], [nx, ny] = edge[Math.min(edge.length - 1, i + 1)];
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(...(pts[0] as [number, number]), ...(pts[last] as [number, number]));
    g.addColorStop(0, colors[s]);
    g.addColorStop(1, mix(colors[s], p.b, 0.8 * p.gradient));
    ctx.fillStyle = g;
    ctx.fill();
  }
}

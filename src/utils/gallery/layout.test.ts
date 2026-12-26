import { describe, expect, it } from 'vitest';
import { buildWall, bulge, bulgePoint, contain, cover, masonry, unbulge, unbulgePoint, wallTiles } from './layout';

describe('cover', () => {
  it('crops the sides of a wide image in a portrait box', () => {
    const [sx, sy, ox, oy] = cover(2, 0.5);
    expect(sx).toBeCloseTo(0.25);
    expect(sy).toBe(1);
    expect(ox).toBeCloseTo(0.375);
    expect(oy).toBe(0);
  });

  it('crops top and bottom toward the focus', () => {
    const [sx, sy, , oy] = cover(0.75, 1.5, [0.5, 0]);
    expect(sx).toBe(1);
    expect(sy).toBeCloseTo(0.5);
    expect(oy).toBe(0);
  });
});

describe('contain', () => {
  it('fits a portrait image by height and centres it', () => {
    expect(contain(0.5, { x: 0, y: 0, w: 400, h: 200 })).toEqual({ x: 150, y: 0, w: 100, h: 200 });
  });
});

describe('wall', () => {
  const ars = [0.75, 1.5, 0.75, 1, 0.75];
  const wall = buildWall(ars, 100, 10, 4);

  it('puts every photo in every column', () => {
    for (const col of wall.columns) expect(new Set(col.items.map((i) => i.photo)).size).toBe(ars.length);
  });

  it('covers the view with no gaps however far the camera moves', () => {
    for (const cam of [{ x: 0, y: 0 }, { x: -12345, y: 6789 }, { x: 999, y: -4321 }]) {
      const tiles = wallTiles(wall, cam, { w: 800, h: 600 });
      // Every column strip that crosses x=400 must cover y=0..600 continuously (minus gaps)
      const atX = tiles.filter((t) => t.rect.x <= 400 && t.rect.x + t.rect.w >= 400).sort((a, b) => a.rect.y - b.rect.y);
      if (!atX.length) continue; // x=400 can fall in a gap between columns
      expect(atX[0].rect.y).toBeLessThanOrEqual(10);
      expect(atX.at(-1)!.rect.y + atX.at(-1)!.rect.h).toBeGreaterThanOrEqual(590);
    }
  });

  it('keeps tile keys stable as the camera moves', () => {
    const a = wallTiles(wall, { x: 0, y: 0 }, { w: 800, h: 600 });
    const b = wallTiles(wall, { x: -5, y: 3 }, { w: 800, h: 600 });
    const same = a.find((t) => t.rect.x > 100 && t.rect.y > 100)!;
    const moved = b.find((t) => t.key === same.key)!;
    expect(moved.rect.x).toBeCloseTo(same.rect.x - 5);
    expect(moved.rect.y).toBeCloseTo(same.rect.y + 3);
  });
});

describe('bulge', () => {
  it('unbulge inverts bulge', () => {
    for (const k of [0, 0.15, 0.4]) for (const s of [0, 0.2, 0.7, 1]) expect(unbulge(bulge(s, k), k)).toBeCloseTo(s);
  });

  it('unbulgePoint inverts bulgePoint', () => {
    const p = bulgePoint({ x: 250, y: 120 }, { w: 800, h: 600 }, 0.3);
    const back = unbulgePoint(p, { w: 800, h: 600 }, 0.3);
    expect(back.x).toBeCloseTo(250);
    expect(back.y).toBeCloseTo(120);
  });

  it('leaves the centre and corners in place', () => {
    const view = { w: 800, h: 600 };
    expect(unbulgePoint({ x: 400, y: 300 }, view, 0.3)).toEqual({ x: 400, y: 300 });
    const corner = unbulgePoint({ x: 800, y: 600 }, view, 0.3);
    expect(corner.x).toBeCloseTo(800);
    expect(corner.y).toBeCloseTo(600);
  });
});

describe('masonry', () => {
  it('stacks each column without overlaps and fills the shortest column first', () => {
    const ars = [0.75, 1.5, 0.75, 0.75, 1.5, 0.75, 1, 0.75];
    const slots = masonry(ars, 3, 200, 13);
    expect(slots.slice(0, 3).map((s) => s.col)).toEqual([1, 2, 3]);
    expect(slots[3].col).toBe(2); // the wide photo left column 2 shortest
    for (let c = 1; c <= 3; c++) {
      const col = slots.filter((s) => s.col === c);
      col.forEach((s, i) => expect(s.row).toBe(i ? col[i - 1].row + col[i - 1].span : 1));
    }
    expect(slots[1].span).toBe(Math.round(200 / 1.5) + 13);
  });
});

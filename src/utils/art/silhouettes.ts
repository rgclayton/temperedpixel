import { rng } from './rng';

type Box = [number, number, number, number];
interface Silhouette {
  label: string;
  /** Even-odd path, so inner outlines become holes */
  path: string;
  box: Box;
  /** Antlers over the head: size and vertical offset */
  antlers?: [number, number];
}

const circle = (x: number, y: number, r: number) => `M${x - r},${y} a${r},${r} 0 1 0 ${r * 2},0 a${r},${r} 0 1 0 ${-r * 2},0Z`;
const spokes = (n: number, radius: (i: number) => number) =>
  `M${Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return `${(100 + Math.cos(a) * radius(i)).toFixed(2)},${(100 + Math.sin(a) * radius(i)).toFixed(2)}`;
  }).join(' L')}Z`;

const skull = 'M100,8 C152,8 182,44 178,90 C176,110 164,116 160,128 C158,136 146,140 142,144 L138,184 C128,194 72,194 62,184 L58,144 C54,140 42,136 40,128 C36,116 24,110 22,90 C18,44 48,8 100,8Z'
  + 'M112,96 C116,76 154,72 158,94 C160,114 142,124 128,120 C116,118 108,112 112,96Z M88,96 C84,76 46,72 42,94 C40,114 58,124 72,120 C84,118 92,112 88,96Z'
  + 'M100,116 C108,126 113,138 107,143 L100,137 L93,143 C87,138 92,126 100,116Z M82,162 h3 v23 h-3Z M98.5,162 h3 v24 h-3Z M115,162 h3 v23 h-3Z';

const shapes = {
  circle: { label: 'Circle', path: circle(100, 100, 90), box: [10, 10, 190, 190] },
  ring: { label: 'Ring', path: circle(100, 100, 90) + circle(100, 100, 43), box: [10, 10, 190, 190] },
  triangle: { label: 'Triangle', path: 'M100,14 L188,168 L12,168Z', box: [12, 14, 188, 168] },
  square: { label: 'Square', path: 'M24,24 H176 V176 H24Z', box: [24, 24, 176, 176] },
  hexagon: { label: 'Hexagon', path: spokes(6, () => 90), box: [20, 10, 180, 190] },
  star: { label: 'Star', path: spokes(16, (i) => (i % 2 ? 50 : 92)), box: [8, 8, 192, 192] },
  moon: { label: 'Moon', path: 'M128,14 C78,14 34,52 34,100 C34,148 78,186 128,186 C140,186 150,184 160,179 C118,170 92,138 92,100 C92,62 118,30 160,21 C150,16 140,14 128,14Z', box: [34, 14, 160, 186] },
  skull: { label: 'Skull', path: skull, box: [21, 8, 179, 192] },
  stag: { label: 'Antlered skull', path: skull, box: [-16, -78, 216, 192], antlers: [1.17, -64] },
  deer: {
    label: 'Deer skull', antlers: [1, 0], box: [0, 2, 200, 197],
    path: 'M100,92 C118,90 132,98 131,112 C131,122 124,126 120,138 C116,152 118,170 112,190 C108,198 92,198 88,190 C82,170 84,152 80,138 C76,126 69,122 69,112 C68,98 82,90 100,92Z'
      + 'M108,118 C112,108 126,108 125,117 C123,126 112,128 108,118Z M92,118 C88,108 74,108 75,117 C77,126 88,128 92,118Z M100,160 C106,170 107,182 103,188 L100,182 L97,188 C93,182 94,170 100,160Z',
  },
  hand: {
    label: 'Psychic hand', box: [18, 12, 148, 196],
    path: 'M66,196 L68,168 C52,158 40,136 24,114 C16,102 28,92 38,102 C48,112 54,120 62,120 C60,100 56,76 54,48 C53,34 71,32 73,46 L79,92 L80,26 C80,10 98,10 99,26 L100,92 L107,34 C109,20 126,22 125,38 L121,96 L131,60 C134,48 148,52 146,64 C142,94 142,120 138,140 C136,154 132,160 132,170 L134,196Z'
      + 'M70,136 C84,116 116,116 128,134 C116,154 84,154 70,136Z' + circle(99, 135, 8),
  },
  eye: {
    label: 'Eye', box: [6, 40, 194, 160],
    path: `M6,100 C44,20 156,20 194,100 C156,180 44,180 6,100Z M26,100 C56,46 144,46 174,100 C144,154 56,154 26,100Z${circle(100, 100, 35)}${circle(100, 100, 14)}`,
  },
  dagger: {
    label: 'Dagger', box: [54, 4, 146, 198],
    path: 'M100,198 C90,176 68,140 82,86 L62,90 C52,91 51,74 61,73 L89,68 L91,28 C83,19 87,4 100,4 C113,4 117,19 109,28 L111,68 L139,73 C149,74 148,91 138,90 L118,86 C132,140 110,176 100,198Z M100,94 C106,122 104,146 100,164 C96,146 94,122 100,94Z',
  },
  sword: {
    label: 'Sword', box: [46, 2, 154, 199],
    path: 'M100,199 L87,182 L88,60 C76,60 68,64 62,72 C56,80 44,74 47,64 C52,50 70,44 90,45 L93,20 C86,13 90,2 100,2 C110,2 114,13 107,20 L110,45 C130,44 148,50 153,64 C156,74 144,80 138,72 C132,64 124,60 112,60 L113,182Z M98.6,70 h2.8 v104 h-2.8Z',
  },
  switchblade: {
    label: 'Switchblade', box: [71, 2, 129, 197],
    path: `M95,2 C111,22 115,44 115,92 L85,92 L85,30 C87,18 91,8 95,2Z M72,96 L128,96 C130,104 124,108 118,110 C123,136 122,166 115,190 C110,199 90,199 85,190 C78,166 77,136 82,110 C76,108 70,104 72,96Z${circle(100, 126, 5)}${circle(100, 180, 3.5)}`,
  },
  moth: {
    label: 'Moth', box: [4, 34, 196, 168],
    path: 'M100,62 C104,54 107,54 108,60 L110,74 C126,46 164,32 196,36 C196,66 180,100 150,108 C166,118 168,144 152,166 C134,162 118,146 110,126 L104,158 L100,166 L96,158 L90,126 C82,146 66,162 48,166 C32,144 34,118 50,108 C20,100 4,66 4,36 C36,32 74,46 90,74 L92,60 C93,54 96,54 100,62Z'
      + circle(150, 70, 10) + circle(50, 70, 10) + circle(138, 136, 7) + circle(62, 136, 7),
  },
  heart: {
    label: 'Flaming heart', box: [26, 4, 174, 194],
    path: 'M100,194 C60,166 26,134 26,102 C26,76 46,64 64,64 C80,64 94,74 100,88 C106,74 120,64 136,64 C154,64 174,76 174,102 C174,134 140,166 100,194Z M100,78 C84,62 78,48 88,32 C90,42 96,44 98,36 C100,24 98,14 104,4 C108,20 124,32 122,50 C126,48 128,42 128,38 C134,54 116,64 100,78Z',
  },
  mushroom: {
    label: 'Mushroom', box: [12, 12, 188, 192],
    path: `M12,104 C12,48 54,12 100,12 C146,12 188,48 188,104 C188,114 140,118 100,118 C60,118 12,114 12,104Z M80,123 C92,125 108,125 120,123 C118,150 122,168 134,184 C138,194 62,194 66,184 C78,168 82,150 80,123Z${circle(68, 62, 13)}${circle(120, 46, 10)}${circle(144, 82, 12)}${circle(98, 88, 8)}`,
  },
  key: { label: 'Skeleton key', box: [62, 6, 138, 194], path: `${circle(100, 44, 38)}${circle(100, 44, 19)}M91,84 H109 V148 H131 V161 H121 V169 H136 V184 H109 V194 H91Z` },
  bolt: { label: 'Lightning', box: [44, 4, 158, 196], path: 'M118,4 L44,112 L90,112 L72,196 L158,78 L108,78Z' },
  coffin: { label: 'Coffin', box: [38, 6, 162, 196], path: 'M70,6 H130 L162,66 L134,196 H66 L38,66Z M95,40 h10 v20 h18 v10 h-18 v52 h-10 v-52 h-18 v-10 h18Z' },
} satisfies Record<string, Silhouette>;

export type ShapeId = keyof typeof shapes | `own-${string}`;
/** Built-in shapes, plus uploaded ones added by `addOwn` */
export const silhouettes: Record<ShapeId, Silhouette> = { ...shapes };
/** Built-in shapes only */
export const shapeIds = Object.keys(shapes) as ShapeId[];
export const basicShapes: ShapeId[] = ['circle', 'ring', 'triangle', 'square', 'hexagon', 'star', 'moon'];
export const flashShapes = shapeIds.filter((id) => !basicShapes.includes(id));

/** An uploaded shape, as saved in a recipe */
export interface ShapeFile { label: string; path: string }
export const MAX_OWN = 24;
const MAX_PATH = 60_000;

/** Check an uploaded shape and make it usable. Its id comes from the outline, so it's the same in every recipe. */
export function addOwn(raw: any): ShapeId | null {
  const path = raw?.path;
  if (typeof path !== 'string' || path.length > MAX_PATH || !/^(M\d{1,5} \d{1,5}(L\d{1,5} \d{1,5}){2,}Z)+$/.test(path)) return null;
  const n = path.match(/\d+/g)!.map(Number), box: Silhouette['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  n.forEach((v, i) => { box[i % 2] = Math.min(box[i % 2], v); box[2 + (i % 2)] = Math.max(box[2 + (i % 2)], v); });
  if (box[2] - box[0] < 1 || box[3] - box[1] < 1) return null;
  const r = rng(path), id: ShapeId = `own-${[r(), r()].map((v) => Math.floor(v * 36 ** 6).toString(36)).join('')}`;
  silhouettes[id] ??= { label: String(raw.label ?? '').trim().slice(0, 30) || 'My shape', path, box };
  return id;
}

/** Left antler: start point, curves and base width; mirrored for the right. */
const branches: [number, number, number, number[][]][] = [
  [88, 98, 7, [[70, 84, 34, 88, 24, 54], [20, 34, 28, 18, 36, 4]]],
  [66, 85, 5, [[58, 70, 58, 52, 66, 36]]],
  [42, 76, 5, [[40, 60, 46, 42, 42, 24]]],
  [26, 62, 4.5, [[14, 56, 6, 44, 2, 30]]],
];

/** Fill the shape so half its longest side equals `size`, centered on the current origin. */
export function fillSilhouette(ctx: CanvasRenderingContext2D, id: ShapeId, size: number) {
  const { path, box, antlers } = silhouettes[id];
  const k = (size * 2) / Math.max(box[2] - box[0], box[3] - box[1]);
  ctx.save();
  ctx.scale(k, k);
  ctx.translate(-(box[0] + box[2]) / 2, -(box[1] + box[3]) / 2);
  ctx.fill(new Path2D(path), 'evenodd');
  if (antlers) {
    ctx.translate(100, 100 + antlers[1]);
    ctx.scale(antlers[0], antlers[0]);
    for (const side of [1, -1]) for (const [x, y, width, curves] of branches) {
      let from = [x, y], step = 0;
      for (const c of curves) {
        for (let t = 0; t < 1; t += 0.025) {
          const u = t, v = 1 - u;
          const at = (i: number) => v ** 3 * from[i] + 3 * v * v * u * c[i] + 3 * v * u * u * c[i + 2] + u ** 3 * c[i + 4];
          ctx.beginPath();
          ctx.arc((at(0) - 100) * side, at(1) - 100, (width / 2) * (1 - (0.75 * step++) / (curves.length * 40)), 0, Math.PI * 2);
          ctx.fill();
        }
        from = [c[4], c[5]];
      }
    }
  }
  ctx.restore();
}

const paths = new Map<ShapeId, [Path2D, Path2D | null]>();
/** `fillSilhouette` for drawing thousands of small copies: the outlines are kept, not rebuilt. */
export function stampSilhouette(ctx: CanvasRenderingContext2D, id: ShapeId, size: number) {
  const { path, box, antlers } = silhouettes[id], k = (size * 2) / Math.max(box[2] - box[0], box[3] - box[1]);
  let kept = paths.get(id);
  if (!kept) {
    const horns = antlers ? new Path2D() : null;
    if (horns) for (const [x, y, width, curves] of branches) for (const side of [1, -1]) {
      let from = [x, y], step = 0;
      for (const c of curves) {
        for (let t = 0; t < 1; t += 0.1) {
          const v = 1 - t, at = (i: number) => v ** 3 * from[i] + 3 * v * v * t * c[i] + 3 * v * t * t * c[i + 2] + t ** 3 * c[i + 4];
          const X = (at(0) - 100) * side, Y = at(1) - 100, reach = (width / 2) * (1 - (0.75 * step++) / (curves.length * 10));
          horns.moveTo(X + reach, Y);
          horns.arc(X, Y, reach, 0, Math.PI * 2);
        }
        from = [c[4], c[5]];
      }
    }
    paths.set(id, (kept = [new Path2D(path), horns]));
  }
  ctx.save();
  ctx.scale(k, k);
  ctx.translate(-(box[0] + box[2]) / 2, -(box[1] + box[3]) / 2);
  ctx.fill(kept[0], 'evenodd');
  if (antlers) {
    ctx.translate(100, 100 + antlers[1]);
    ctx.scale(antlers[0], antlers[0]);
    ctx.fill(kept[1]!);
  }
  ctx.restore();
}

export function halfExtent(id: ShapeId, size: number): [number, number] {
  const [x0, y0, x1, y1] = silhouettes[id].box, k = size / Math.max(x1 - x0, y1 - y0);
  return [(x1 - x0) * k, (y1 - y0) * k];
}

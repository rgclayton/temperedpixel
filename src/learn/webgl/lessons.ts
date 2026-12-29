export interface Lesson {
  num: string;
  title: string;
  summary: string;
  /** Set once the lesson is live */
  slug?: string;
}

export const webglLessons: Lesson[] = [
  { num: '01', title: 'Choosing a setup', summary: 'One effect four ways: CSS, canvas 2D, three.js, raw WebGL2', slug: '01-choosing-a-setup' },
  { num: '02', title: 'The pipeline', summary: 'Context, a full-screen triangle, your first fragment shader', slug: '02-the-pipeline' },
  { num: '03', title: 'Coordinates and uniforms', summary: 'uv, aspect ratio, time, mouse', slug: '03-coordinates-and-uniforms' },
  { num: '04', title: 'Shaping functions', summary: 'step, smoothstep, mix, and why sq() beats pow()', slug: '04-shaping-functions' },
  { num: '05', title: 'Textures', summary: 'Loading photos, cover() and focus, flip-Y' },
  { num: '06', title: 'Noise and distortion', summary: 'Heat shimmer' },
  { num: '07', title: 'Ping-pong framebuffers', summary: 'The heat field behind Forge' },
  { num: '08', title: 'Pixel blocks and textureLod', summary: 'Why the seams happened' },
  { num: '09', title: 'Performance', summary: 'DPR caps, pausing offscreen, context loss, reduced motion' },
  { num: '10', title: 'Capstone', summary: 'The WebGL gallery effect for TemperedPixel' },
];

export const lessonHref = (l: Lesson) => `/learn/webgl/${l.slug}/`;

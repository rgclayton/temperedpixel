// Hero photos: resized copies in src/assets/hero/ (originals stay in public/photos/).
// Astro builds WebP sizes of each at build time (see Hero.astro).
// Each photo should be: dark tones, interesting texture, negative space left side
import type { ImageMetadata } from 'astro';
import claytonkoaSunset from '../assets/hero/claytonkoa-sunset2.jpg';
import deer from '../assets/hero/deer.jpg';
import nycBw from '../assets/hero/nyc-bw.jpg';
import illustration from '../assets/hero/rgc-graphic-illustartion.jpg';
import coolBeck from '../assets/hero/cool-beck.jpg';
import firepit from '../assets/hero/firepit-artsy.jpg';

export interface HeroPhoto {
  image: ImageMetadata;
  alt: string;
}

export const heroPhotos: HeroPhoto[] = [
  { image: claytonkoaSunset, alt: 'Claytonkoa sunset' },
  { image: deer, alt: 'Deer on hill' },
  { image: nycBw, alt: 'NYC black and white' },
  { image: illustration, alt: 'Artist illustration' },
  { image: coolBeck, alt: 'Abstract image' },
  { image: firepit, alt: 'Fancy fire' },
];

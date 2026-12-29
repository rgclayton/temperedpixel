// All site photos: resized copies in src/assets/photos/ (originals are archived outside the repo).
// Astro builds WebP sizes at build time. `use` decides where each photo appears:
// 'hero' = homepage background (dark tones, texture, negative space left side),
// 'gallery' = Studio photo gallery, shown uncropped.
import type { ImageMetadata } from 'astro';
import claytonkoaSunset from '../assets/photos/claytonkoa-sunset2.jpg';
import deer from '../assets/photos/deer.jpg';
import nycBw from '../assets/photos/nyc-bw.jpg';
import illustration from '../assets/photos/rgc-graphic-illustartion.jpg';
import coolBeck from '../assets/photos/cool-beck.jpg';
import firepitArtsy from '../assets/photos/firepit-artsy.jpg';
import butlerDays from '../assets/photos/cwh-butler-days-2.jpg';
import butlerDaysBg from '../assets/photos/cwh-butler-days-2-bg.jpg';
import fireworks from '../assets/photos/fireworks.jpg';
import fireworksBg from '../assets/photos/fireworks-bg.jpg';
import diamonds from '../assets/photos/nyc-diamonds.jpg';
import nycFunnel from '../assets/photos/nyc-funnel.jpg';
import qRace from '../assets/photos/q-race.jpg';
import skyDome1 from '../assets/photos/sky-dome-1.jpg';
import skyDome2 from '../assets/photos/sky-dome-2.jpg';
import skyDome2Bg from '../assets/photos/sky-dome-2-bg.jpg';
import skyDome3 from '../assets/photos/sky-dome-3.jpg';
import skyDome3Bg from '../assets/photos/sky-dome-3-bg.jpg';
import wetLeg from '../assets/photos/wetleg.jpg';
import wetLegBg from '../assets/photos/wetleg-bg.jpg';
import claytonkoaSunsetAlt from '../assets/photos/claytonkoa-sunset.jpg';
import firepit from '../assets/photos/firepit.jpg';
import illustration2 from '../assets/photos/rgc-graphic-illustartion2.jpg';

export type PhotoUse = 'hero' | 'gallery';

export interface Photo {
  image: ImageMetadata;
  alt: string;
  use: PhotoUse[];
  /** Hero only: crop focus as [x%, y%] from top-left, like background-position. Default centre. */
  focus?: [number, number];
  location?: string;
  year?: string;
}

/** What the hero needs from a photo */
export type HeroPhoto = Pick<Photo, 'image' | 'alt' | 'focus'>;

export const photos: Photo[] = [
  { image: claytonkoaSunset, alt: 'Claytonkoa sunset', use: ['hero', 'gallery'] },
  { image: deer, alt: 'Deer on hill', use: ['hero', 'gallery'], location: 'Mount Hood', year: '2023' },
  { image: nycBw, alt: 'NYC black and white', use: ['hero', 'gallery'] },
  { image: illustration, alt: 'Artist illustration', use: ['hero'] },
  { image: coolBeck, alt: 'Abstract image', use: ['hero'] },
  { image: firepitArtsy, alt: 'Fancy fire', use: ['hero', 'gallery'] },
  { image: butlerDaysBg, alt: 'Ferris wheel lit up at dusk over a fair crowd', use: ['hero'] },
  { image: butlerDays, alt: 'Ferris wheel lit up at dusk over a fair crowd', use: ['gallery'] },
  { image: fireworksBg, alt: 'Streaks of red, white and blue firework light in a night sky', use: ['hero'] },
  { image: fireworks, alt: 'Streaks of firework light over a dark hillside', use: ['gallery'] },
  { image: diamonds, alt: 'Glowing diamond lanterns reflected in a mirrored room', use: ['hero', 'gallery'] },
  { image: nycFunnel, alt: 'Purple mist funnel falling from a ceiling light', use: ['hero', 'gallery'], focus: [50, 20] },
  { image: qRace, alt: 'Cyclist racing toward the camera in black and white', use: ['hero'], focus: [50, 28] },
  { image: skyDome1, alt: 'Inside a glass geodesic dome at dusk', use: ['gallery'] },
  { image: skyDome2Bg, alt: 'Dome and mountain silhouetted under a crescent moon', use: ['hero'] },
  { image: skyDome2, alt: 'Dome and mountain silhouetted under a crescent moon', use: ['gallery'] },
  { image: skyDome3Bg, alt: 'Glass geodesic domes under a purple sunset', use: ['hero'] },
  { image: skyDome3, alt: 'Glass geodesic domes under a purple sunset', use: ['gallery'] },
  { image: wetLegBg, alt: 'Band on a hazy stage under purple spotlights', use: ['hero'] },
  { image: wetLeg, alt: 'Band on a hazy stage under purple spotlights', use: ['gallery'] },
  { image: claytonkoaSunsetAlt, alt: 'Claytonkoa sunset', use: ['gallery'], location: 'Portland, Oregon', year: '2024' },
  { image: firepit, alt: 'Campfire at night', use: ['gallery'], location: 'Mount Hood', year: '2023' },
  { image: illustration2, alt: 'Artist illustration', use: ['gallery'], location: 'Mount Hood', year: '2023' },
];

export const heroPhotos: HeroPhoto[] = photos.filter((p) => p.use.includes('hero'));
export const galleryPhotos: Photo[] = photos.filter((p) => p.use.includes('gallery'));

// Server-side only: builds the WebP sizes each gallery photo needs.
import { getImage } from 'astro:assets';
import type { Photo } from '../../data/photos';
import type { GalleryItem } from './render';

// The viewer's full size gets a higher quality: dark night scenes and saturated lights block up at 80
const webp = async (image: Photo['image'], width: number, quality = 80) =>
  (await getImage({ src: image, width: Math.min(width, image.width), format: 'webp', quality })).src;

const THUMB_W = 400;

export interface GalleryImage extends GalleryItem {
  /** For the DOM <img> fallbacks */
  srcset: string;
}

// File name without folders, Astro's build hash or extension: /_astro/nyc-bw.Ab12.jpg -> nyc-bw
export const photoId = (src: string) => src.split('?')[0].split('/').pop()!.split('.')[0];

export async function buildGalleryItems(photos: Photo[]): Promise<GalleryImage[]> {
  const ids = photos.map(({ image }) => photoId(image.src));
  const dupe = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dupe) throw new Error(`Two gallery photos share the link id "${dupe}"`);
  return Promise.all(photos.map(async ({ image, alt, focus }, i) => {
    const ar = image.width / image.height;
    const gridW = ar > 1.2 ? 1200 : 800;
    // grid.ts and wall.ts only use the thumb for tiles up to 360 device px
    const [thumb, grid, full] = await Promise.all([webp(image, THUMB_W), webp(image, gridW), webp(image, 2048, 90)]);
    return {
      id: ids[i], alt, ar, thumb, grid, full, focus,
      srcset: `${thumb} ${Math.min(THUMB_W, image.width)}w, ${grid} ${Math.min(gridW, image.width)}w`,
    };
  }));
}

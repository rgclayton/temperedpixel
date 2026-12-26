// Server-side only: builds the WebP sizes each gallery photo needs.
import { getImage } from 'astro:assets';
import type { Photo } from '../../data/photos';
import type { GalleryItem } from './render';

const webp = async (image: Photo['image'], width: number) =>
  (await getImage({ src: image, width: Math.min(width, image.width), format: 'webp', quality: 80 })).src;

export interface GalleryImage extends GalleryItem {
  /** For the DOM <img> fallbacks */
  srcset: string;
}

export async function buildGalleryItems(photos: Photo[]): Promise<GalleryImage[]> {
  return Promise.all(photos.map(async ({ image, alt, focus }) => {
    const ar = image.width / image.height;
    const gridW = ar > 1.2 ? 1200 : 800;
    const [thumb, grid, full] = await Promise.all([webp(image, 480), webp(image, gridW), webp(image, 2048)]);
    return {
      alt, ar, thumb, grid, full, focus,
      srcset: `${thumb} ${Math.min(480, image.width)}w, ${grid} ${Math.min(gridW, image.width)}w`,
    };
  }));
}

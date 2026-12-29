import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

// One WebP per cover, shared by the card, header glow and next tile so it's cached once
export async function coverUrl(src: ImageMetadata | undefined) {
  return src ? (await getImage({ src, format: 'webp', quality: 80 })).src : undefined;
}

// Social cards need a widely supported format
export async function coverShareUrl(src: ImageMetadata | undefined) {
  return src ? (await getImage({ src, format: 'jpg', quality: 85 })).src : undefined;
}

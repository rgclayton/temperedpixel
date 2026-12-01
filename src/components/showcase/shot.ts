// Screenshot showcase data shape, shared by project galleries and the lab pages.
import type { ImageMetadata } from 'astro';

export type Rect = [number, number, number, number];

export interface Callout {
  /** Marker centre, % of the full image (for scroll shots, y is the chapter point) */
  x: number;
  y: number;
  label: string;
  note: string;
  /** Spotlight box [left, top, width, height] in % of the full image */
  box?: Rect;
  /** false = note/chapter only, no in-image marker */
  marker?: boolean;
  /** Marker centre for the phone crop, % of the full image (when x/y falls outside it) */
  mobileAt?: [number, number];
}

export interface Shot {
  src: ImageMetadata;
  /** Art-directed phone crop (≤640px) */
  mobile?: ImageMetadata;
  /** Where the crop sits in the full image, % [left, top, width, height] */
  mobileRect?: Rect;
  alt: string;
  title: string;
  caption: string;
  layout: 'lead' | 'pair' | 'wide' | 'scroll';
  align?: 'start' | 'end';
  chrome?: 'none' | 'browser';
  url?: string;
  callouts: Callout[];
}

/** Map a full-image % point into a crop's % space; null when it falls outside */
export function toCrop(x: number, y: number, r?: Rect) {
  if (!r) return { x, y };
  const cx = ((x - r[0]) / r[2]) * 100;
  const cy = ((y - r[1]) / r[3]) * 100;
  return cx < 4 || cx > 96 || cy < 4 || cy > 96 ? null : { x: cx, y: cy };
}

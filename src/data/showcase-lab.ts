// Shared fixtures for the /studio/showcase-* lab pages. Shape mirrors the
// planned `gallery` frontmatter so the winner can move into content later.
import type { ImageMetadata } from 'astro';
import ottoToday from '../assets/projects/otto/otto-today.png';
import ottoTodayM from '../assets/projects/otto/otto-today-mobile.png';
import ottoWeek from '../assets/projects/otto/otto-thisweek.png';
import ottoWeekM from '../assets/projects/otto/otto-thisweek-mobile.png';
import ottoReview from '../assets/projects/otto/otto-weekly-review.png';
import ottoReviewM from '../assets/projects/otto/otto-weekly-review-mobile.png';
import ottoAbout from '../assets/projects/otto/otto-about.png';
import ottoAboutM from '../assets/projects/otto/otto-about-mobile.png';
import adobeHome from '../assets/projects/adobe-site-redesign/adobe-homepage.webp';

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

// Crops were cut in CSS px from the 1360×960 capture
const rect = (x: number, y: number, w: number, h: number): Rect =>
  [(x / 1360) * 100, (y / 960) * 100, (w / 1360) * 100, (h / 960) * 100];

export const otto: Shot[] = [
  {
    src: ottoToday, mobile: ottoTodayM, mobileRect: rect(40, 40, 640, 640),
    alt: "Otto's Today view: a capacity bar, view tabs and a list of task cards",
    title: 'Today',
    caption: 'The one question Otto answers each morning: what needs me now.',
    layout: 'lead',
    callouts: [
      { x: 30, y: 9.3, label: 'Capacity', note: 'Meeting and task hours against a daily ceiling, in real hours.', box: [2.5, 6.4, 26, 5.8] },
      { x: 53, y: 15.7, mobileAt: [5.8, 20.8], label: 'Views', note: 'Tasks, follow-ups and review kept as separate views on purpose.', box: [2.5, 13.4, 49, 4.6] },
      { x: 10.5, y: 49, label: 'Source line', note: 'Each item keeps a trace of where it was captured.', box: [12, 47.2, 22, 5] },
    ],
  },
  {
    src: ottoWeek, mobile: ottoWeekM, mobileRect: rect(120, 280, 680, 600),
    alt: "Otto's This week view: five day columns, each with a load bar and task cards",
    title: 'This week',
    caption: "The week split by day, with each day's load visible at a glance.",
    layout: 'pair',
    callouts: [
      { x: 8.5, y: 33.5, mobileAt: [18.8, 39.8], label: 'Day load', note: 'A per-day bar, so an overloaded Tuesday is obvious before it happens.', box: [9.5, 31.6, 81, 4.4] },
    ],
  },
  {
    src: ottoReview, mobile: ottoReviewM, mobileRect: rect(800, 0, 560, 720),
    alt: 'The Weekly review panel: closed items, items needing attention, follow-ups owed and meeting load',
    title: 'Weekly review',
    caption: "A step back: what closed, what's aging, and who's still waiting.",
    layout: 'pair',
    callouts: [
      { x: 59, y: 14, mobileAt: [93.8, 14.2], label: 'Closed', note: 'Finished work stays visible for the review.', box: [60, 12.8, 39, 20.6] },
      { x: 59, y: 37, mobileAt: [93.8, 37.1], label: 'Aging', note: 'Items open five or more days are flagged by age.', box: [60, 35.6, 39, 16] },
      { x: 59, y: 55.5, mobileAt: [93.8, 55.5], label: 'Still owed', note: 'Follow-ups stay listed until the person waiting has an answer.', box: [60, 54, 39, 19] },
    ],
  },
  {
    src: ottoAbout, mobile: ottoAboutM, mobileRect: rect(800, 0, 560, 620),
    alt: 'The About Otto panel: what Otto is, getting-started steps and a troubleshooting note',
    title: 'About',
    caption: 'How Otto works, written into the app itself.',
    layout: 'lead',
    align: 'end',
    callouts: [
      { x: 59, y: 25.5, mobileAt: [93.8, 25.5], label: 'Getting started', note: 'Onboarding lives in the app as four short steps.', box: [60, 24, 39, 16.5] },
      { x: 59, y: 43, mobileAt: [93.8, 43.6], label: 'Looks broken?', note: "Explains the two behaviours that look like bugs but aren't.", box: [60, 41.6, 39, 12] },
    ],
  },
];

export const adobe: Shot = {
  src: adobeHome,
  alt: 'Full-length screenshot of the redesigned Adobe.com homepage',
  title: 'Adobe.com homepage',
  caption: "The redesign's first surface: new type, colour and tokens across shared components.",
  layout: 'scroll',
  chrome: 'browser',
  url: 'adobe.com',
  callouts: [
    { x: 50, y: 6, label: 'Hero', note: 'A redesigned hero on the new type scale and colour tokens.', box: [0, 0, 100, 12], marker: false },
    { x: 50, y: 17, label: 'Card rail', note: 'Shared card components with consistent responsive behaviour.', box: [0, 12.2, 100, 10.3], marker: false },
    { x: 50, y: 33, label: 'Feature media', note: 'Large media blocks, where performance and text alternatives both matter.', box: [0, 22.7, 100, 21.6], marker: false },
    { x: 50, y: 50.5, label: 'Carousel', note: 'Motion that respects reduced-motion preferences.', box: [0, 45, 100, 11.2], marker: false },
    { x: 50, y: 58.5, label: 'News', note: 'Editorial story cards built on the same shared card styles.', box: [0, 57, 100, 3.5], marker: false },
    { x: 50, y: 67, label: 'Tools', note: 'A media-led section introducing the product tiles below it.', box: [0, 61.6, 100, 11], marker: false },
    { x: 50, y: 77.5, label: 'Product grid', note: 'One grid pattern reused across many product tiles.', box: [0, 73.2, 100, 8.6], marker: false },
  ],
};

/** Map a full-image % point into a crop's % space; null when it falls outside */
export function toCrop(x: number, y: number, r?: Rect) {
  if (!r) return { x, y };
  const cx = ((x - r[0]) / r[2]) * 100;
  const cy = ((y - r[1]) / r[3]) * 100;
  return cx < 4 || cx > 96 || cy < 4 || cy > 96 ? null : { x: cx, y: cy };
}

export const labPages = [
  { id: 'a', path: '/studio/showcase-a', name: 'A. Broadsheet' },
  { id: 'b', path: '/studio/showcase-b', name: 'B. Annealed' },
  { id: 'c', path: '/studio/showcase-c', name: 'C. Inspector' },
  { id: 'd', path: '/studio/showcase-d', name: 'D. Hybrid' },
] as const;

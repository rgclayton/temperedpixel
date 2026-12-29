import { defineCollection } from 'astro:content';
import { z } from 'zod';
import { glob } from 'astro/loaders';

const rect = z.tuple([z.number(), z.number(), z.number(), z.number()]);

const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: ({ image }) => z.object({
    title:       z.string(),
    type:        z.enum(['engineering', 'design']),
    featured:    z.boolean().default(false),
    placeholder: z.boolean().default(false),
    summary:     z.string(),
    year:        z.string(),
    role:        z.string().optional(),
    tags:        z.array(z.string()),
    github:      z.string().url().optional(),
    live:        z.string().url().optional(),
    // Cover in src/assets/covers; optimized at build (see utils/cover.ts)
    image:       image().optional(),
    order:       z.number().default(99),
    // Homepage bento grid span. See ProjectCard.astro.
    size:        z.enum(['normal', 'wide', 'tall', 'large']).default('normal'),
    // Optional per-breakpoint overrides — omit to fall back to the fields above.
    tabletSize:   z.enum(['normal', 'wide', 'tall', 'large']).optional(),
    desktopOrder: z.number().optional(),
    tabletOrder:  z.number().optional(),
    // Screenshot showcase under the prose. See components/showcase/Showcase.astro.
    gallery: z.array(z.object({
      src:     image(),
      alt:     z.string(),
      title:   z.string(),
      caption: z.string(),
      // Art-directed phone crop, and where it was cut from `src` in source px [x, y, w, h]
      mobile:     image().optional(),
      mobileCrop: rect.optional(),
      // Tall full-page capture: pans inside a browser frame as the page scrolls
      scroll: z.boolean().default(false),
      url:    z.string().optional(),
      // Positions are % of the full image; box is [left, top, width, height]
      callouts: z.array(z.object({
        x: z.number(), y: z.number(),
        label: z.string(),
        note:  z.string(),
        box:      rect.optional(),
        marker:   z.boolean().optional(),
        mobileAt: z.tuple([z.number(), z.number()]).optional(),
      })).default([]),
    }).refine((g) => !g.scroll || g.url, { message: 'Scroll items need a url for the browser bar', path: ['url'] })).optional(),
  }),
});

const experiments = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/experiments' }),
  schema: z.object({
    title:       z.string(),
    description: z.string(),
    url:         z.string().url().optional(),
    // Internal experiment page, e.g. /studio/diff-slider (url is for external links).
    page:        z.string().startsWith('/').optional(),
    date:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD format'),
    type:        z.enum(['experiment', 'talk']).default('experiment'),
  }),
});

export const collections = { projects, experiments };

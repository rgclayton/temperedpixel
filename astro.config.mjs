// astro.config.mjs
import { defineConfig } from 'astro/config';

import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://temperedpixel.com',
  output: 'static',

  // Fetch a page's HTML on hover/focus so navigation starts instantly
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },

  // Keep noindex pages (the lab, 404) out of the sitemap
  integrations: [sitemap({ filter: (page) => !/\/(404|studio\/(glass-lab|showcase-[a-z]))\/?$/.test(page) })],
});
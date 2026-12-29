// astro.config.mjs
import { defineConfig } from 'astro/config';

import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://temperedpixel.com',
  output: 'static',

  // Sharp plus rights metadata on photos (see src/utils/image-service.ts)
  image: { service: { entrypoint: './src/utils/image-service.ts' } },

  // Inline the small site CSS so first paint doesn't wait on stylesheet requests
  build: { inlineStylesheets: 'always' },

  // Fetch a page's HTML on hover/focus so navigation starts instantly
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },

  // Keep noindex pages (the lab, 404) out of the sitemap
  integrations: [sitemap({ filter: (page) => !/\/(404|studio\/(glass-lab|gallery-lab|showcase-[a-z]))\/?$/.test(page) })],
});
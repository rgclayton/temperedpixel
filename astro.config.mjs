// astro.config.mjs
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://temperedpixel.com',
  output: 'static',
  // Fetch a page's HTML on hover/focus so navigation starts instantly
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
});

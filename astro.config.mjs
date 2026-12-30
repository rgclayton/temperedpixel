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

  // Astro 7 defaults to JSX whitespace rules, which join inline words ("2026Senior"); keep HTML rules
  compressHTML: true,

  // Keep vendor prefixes (e.g. -webkit-backdrop-filter) for Safari 16.4+ in minified CSS
  // three.js and CodeMirror (~520 KB each) are lazy chunks on /learn pages only
  vite: { build: { cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'], chunkSizeWarningLimit: 600 } },

  // Fetch a page's HTML on hover/focus so navigation starts instantly
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },

  // Keep noindex pages (labs, drafts in /learn, 404) out of the sitemap
  integrations: [sitemap({ filter: (page) => !/\/(404|studio\/(glass-lab|gallery-lab|art-lab|showcase-[a-z]))\/?$/.test(page) && !page.includes('/learn/') })],
});
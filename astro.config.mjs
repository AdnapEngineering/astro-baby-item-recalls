import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import preloadIslands from './integrations/preload-islands.ts';

export default defineConfig({
  site: 'https://adnapengineering.github.io/astro-baby-item-recalls',
  base: '/astro-baby-item-recalls/',
  vite: {
    plugins: [tailwindcss()],
  },
  // Writes sitemap-index.xml for every built page. Crawlers find it only when it is submitted
  // (Google Search Console, Bing Webmaster Tools): a robots.txt pointing at it would be ignored,
  // since they read one only at the domain root, and this site lives under a path.
  integrations: [react(), sitemap(), preloadIslands()],
  // Fetches a same-site page when its link is hovered or focused, so the click that follows
  // loads from cache and the cross-document view transition runs without a wait. On Save-Data
  // and slow connections Astro waits for the tap or mouse-down instead. Astro also watches the
  // page for links added later, so the rows the search island renders are covered too.
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
});

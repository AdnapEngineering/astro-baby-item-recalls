import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://adnapengineering.github.io/astro-baby-item-recalls',
  base: '/astro-baby-item-recalls/',
  vite: {
    plugins: [tailwindcss()],
  },
  // Writes sitemap-index.xml for every built page. A robots.txt pointing at it would be
  // ignored: crawlers only read one at the domain root, and this site lives under a path.
  // The layout links it instead, and it can be submitted to search consoles directly.
  integrations: [react(), sitemap()],
});

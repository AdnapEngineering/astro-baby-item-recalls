import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';

/** The scripts a `client:load` island downloads: its component and its framework's renderer. */
export function islandScripts(html: string): string[] {
  const urls = new Set<string>();
  for (const [tag] of html.matchAll(/<astro-island\b[^>]*>/g)) {
    if (!/\bclient="load"/.test(tag)) continue;
    for (const [, url] of tag.matchAll(/\b(?:component|renderer)-url="([^"]+)"/g)) urls.add(url!);
  }
  return [...urls];
}

/** Relative specifiers a built chunk imports statically. Dynamic import() is left out. */
export function staticImports(code: string): string[] {
  return [...code.matchAll(/\b(?:from|import)\s*["'](\.{1,2}\/[^"']+)["']/g)].map(
    match => match[1]!
  );
}

export function addModulePreloads(html: string, urls: string[]): string {
  const links = urls.map(url => `<link rel="modulepreload" href="${url}">`).join('');
  return html.replace('</head>', () => `${links}</head>`);
}

/**
 * Adds a modulepreload link for every script a `client:load` island needs, including the chunks
 * those scripts import. Astro only starts fetching them when the island's element is parsed,
 * and finds an imported chunk only once its importer has arrived: one more round trip each. On
 * the search page that left the scripts queued behind the preloaded search index.
 *
 * Runs on the finished build because the chunks' hashed names are not known any earlier.
 */
export default function preloadIslands(): AstroIntegration {
  let base = '/';
  return {
    name: 'preload-islands',
    hooks: {
      'astro:config:done': ({ config }) => {
        base = config.base.replace(/\/*$/, '/');
      },
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        let pages = 0;
        for (const file of await readdir(root, { recursive: true })) {
          if (!file.endsWith('.html')) continue;
          const html = await readFile(join(root, file), 'utf8');
          const queue = islandScripts(html);
          if (!queue.length) continue;

          const urls = new Set<string>();
          for (let url = queue.shift(); url; url = queue.shift()) {
            // Only this build's own files can be read for their imports.
            if (urls.has(url) || !url.startsWith(base)) continue;
            urls.add(url);
            const code = await readFile(join(root, url.slice(base.length)), 'utf8');
            for (const spec of staticImports(code)) queue.push(join(dirname(url), spec));
          }
          await writeFile(join(root, file), addModulePreloads(html, [...urls]));
          pages++;
        }
        logger.info(`added script preloads to ${pages} page(s)`);
      },
    },
  };
}

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import preloadIslands, { islandScripts, staticImports } from './preload-islands';

const island = (client: string) =>
  `<astro-island component-url="/base/_astro/Search.js" renderer-url="/base/_astro/client.js" client="${client}"></astro-island>`;

it('finds the scripts of client:load islands only', () => {
  expect(islandScripts(island('load'))).toEqual([
    '/base/_astro/Search.js',
    '/base/_astro/client.js',
  ]);
  expect(islandScripts(island('visible'))).toEqual([]);
});

it('reads static imports, minified or not, and skips dynamic ones', () => {
  expect(
    staticImports(`import{a}from"./a.js";import"./b.js";import c from './c.js';import("./d.js")`)
  ).toEqual(['./a.js', './b.js', './c.js']);
});

it('preloads each script once, with the chunks it imports, on pages with an island', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'preload-islands-'));
  try {
    mkdirSync(join(dir, '_astro'));
    writeFileSync(join(dir, '_astro/Search.js'), 'import{r}from"./react.js";');
    writeFileSync(join(dir, '_astro/client.js'), 'import{r}from"./react.js";');
    writeFileSync(join(dir, '_astro/react.js'), 'export const r=1;');
    writeFileSync(join(dir, 'index.html'), `<head></head><body>${island('load')}</body>`);
    const plain = '<head></head><body>No island</body>';
    writeFileSync(join(dir, 'about.html'), plain);

    const hooks = preloadIslands().hooks as Record<string, (options: unknown) => unknown>;
    hooks['astro:config:done']!({ config: { base: '/base' } });
    await hooks['astro:build:done']!({ dir: pathToFileURL(`${dir}/`), logger: { info: vi.fn() } });

    const html = readFileSync(join(dir, 'index.html'), 'utf8');
    expect(
      [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(match => match[1])
    ).toEqual(['/base/_astro/Search.js', '/base/_astro/client.js', '/base/_astro/react.js']);
    expect(html.indexOf('modulepreload')).toBeLessThan(html.indexOf('</head>'));
    expect(readFileSync(join(dir, 'about.html'), 'utf8')).toBe(plain);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

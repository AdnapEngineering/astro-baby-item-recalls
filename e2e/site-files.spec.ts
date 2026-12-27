import { expect, searchBox, test } from './helpers';

test('the search page preloads its index and downloads it once', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => {
    if (/\/recalls\/search-index\.[0-9a-f]{12}\.json$/.test(request.url())) {
      requests.push(request.url());
    }
  });
  await page.goto('recalls/?q=AC-123');
  await expect(page.locator('link[rel="preload"][as="fetch"]')).toHaveAttribute(
    'href',
    /^\/astro-baby-item-recalls\/recalls\/search-index\.[0-9a-f]{12}\.json$/
  );
  await expect(page.getByRole('status')).toHaveText('1 result for AC-123.');
  // A preload whose credentials mode differs from the fetch() is discarded, and the index
  // is downloaded a second time.
  expect(requests).toHaveLength(1);
});

test('the search page preloads every script its island uses', async ({ page }) => {
  await page.goto('recalls/');
  await expect(searchBox(page)).toBeVisible();
  const { preloaded, loaded } = await page.evaluate(() => ({
    preloaded: [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map(
      link => link.href
    ),
    loaded: performance
      .getEntriesByType('resource')
      .map(entry => entry.name)
      .filter(name => name.endsWith('.js')),
  }));
  const pageScripts = await page
    .locator('script[src]')
    .evaluateAll(scripts => scripts.map(script => (script as HTMLScriptElement).src));
  expect(preloaded.length).toBeGreaterThan(2);
  // Everything that loaded was either in the page as a script tag or preloaded.
  expect(loaded.filter(url => !preloaded.includes(url) && !pageScripts.includes(url))).toEqual([]);
});

for (const route of ['recalls/', 'my-gear/']) {
  test(`the script of ${route} carries no zod or keyword tables`, async ({ page, request }) => {
    // Walks the island's chunk and every chunk it imports. Any value import that reaches
    // recalls.ts, from any module the island uses, brings zod with it.
    await page.goto(route);
    const entry = await page.locator('astro-island').getAttribute('component-url');
    const seen = new Set<string>();
    const queue = [new URL(entry!, page.url()).href];
    let code = '';
    while (queue.length) {
      const url = queue.pop()!;
      if (seen.has(url)) continue;
      seen.add(url);
      const text = await (await request.get(url)).text();
      code += text;
      // Static (from "./x"), side-effect (import "./x") and dynamic (import("./x")) imports.
      for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
        queue.push(new URL(spec, url).href);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
    // Minified names change, so match zod internals and a keyword from the tables, one that search has
    // no other name for.
    expect(code).not.toMatch(/_zod|ZodError|positioning/);
  });
}

test('hovering a recall prefetches its page, on static lists and in search results', async ({
  page,
}) => {
  await page.goto('');
  let prefetched = page.waitForRequest(request => request.url().endsWith('/recalls/2/'));
  await page.getByRole('link', { name: /Bobo recalls stroller/ }).hover();
  await prefetched;

  // Rows rendered after a search are links added after load, which Astro's prefetch picks up
  // by watching the page. The first page holds only recall 1 (the fixture's page size is 1),
  // so recall 2's row is new.
  await page.goto('recalls/');
  await searchBox(page).fill('Bobo');
  await expect(page.getByRole('status')).toHaveText('1 result for Bobo.');
  prefetched = page.waitForRequest(request => request.url().endsWith('/recalls/2/'));
  await page.getByRole('link', { name: /^Bobo recalls/ }).hover();
  await prefetched;
});

test('a recall with a blank description gets the fallback meta description', async ({ page }) => {
  await page.goto('recalls/2/');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    'Recall details for Bobo recalls stroller and bassinet sets due to fall hazard.'
  );
});

test('the sitemap lists the pages, without the 404 page or the search index', async ({
  request,
}) => {
  const index = await request.get('sitemap-index.xml');
  expect(index.ok()).toBe(true);
  const sitemap = await (await request.get('sitemap-0.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  for (const route of ['', 'recalls/1/', 'recalls/nhtsa-24c001000/', 'products/cribs/2/']) {
    expect(urls).toContain(`https://adnapengineering.github.io/astro-baby-item-recalls/${route}`);
  }
  expect(urls.filter(url => /\/404\/?$|\.json$/.test(url))).toEqual([]);
});

test('RSS feeds are linked from their pages and hold the matching recalls', async ({
  page,
  request,
}) => {
  await page.goto('products/stroller/');
  const hrefs = await page
    .locator('link[rel="alternate"][type="application/rss+xml"]')
    .evaluateAll(links => links.map(link => (link as HTMLLinkElement).href));
  expect(hrefs).toHaveLength(2);
  const counts = [];
  for (const href of hrefs) {
    const response = await request.get(href);
    expect(response.ok()).toBe(true);
    counts.push((await response.text()).match(/<item>/g)?.length);
  }
  expect(counts).toEqual([1, 4]);
});

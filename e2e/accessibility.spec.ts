import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const routes = [
  '',
  'about/',
  'recalls/',
  'recalls/1/',
  'recalls/2/',
  'recalls/nhtsa-24c001000/',
  'hazards/',
  'hazards/entrapment/',
  'hazards/fall/2/',
  'products/',
  'products/sleep/',
  'products/sleep/2/',
  'products/stroller/',
  'products/car-seat/',
  // No page here, so the preview server answers with the 404 page.
  'no-such-page/',
];
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * Runs axe once the page's CSS animations have finished. Headings, tiles and rows fade in on
 * load, and a scan taken mid-fade measures half-transparent text against a half-transparent
 * card, so slower CI machines reported contrast failures in colours the page never settles
 * on. Infinite animations (a loading spinner) are skipped so the wait always ends.
 */
async function scan(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(a => a.effect?.getComputedTiming().iterations !== Infinity)
        .map(a => a.finished.catch(() => undefined))
    )
  );
  return new AxeBuilder({ page }).withTags(tags).analyze();
}

for (const route of routes) {
  test(`accessible landmarks, contrast and reflow: /${route}`, async ({ page }) => {
    await page.goto(route);
    if (route === 'recalls/') await expect(page.getByRole('searchbox')).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect((await scan(page)).violations).toEqual([]);

    for (const target of await page
      .locator('nav a, .btn:not([href="#main"]), a.badge, input, select')
      .all()) {
      if (!(await target.isVisible())) continue;
      const box = await target.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(24);
      expect(box?.height).toBeGreaterThanOrEqual(24);
    }

    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    const skipBox = await skip.boundingBox();
    expect(skipBox?.width).toBeGreaterThanOrEqual(24);
    expect(skipBox?.height).toBeGreaterThanOrEqual(24);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();

    // 320 CSS pixels is the WCAG reflow width (equivalent to 400% at 1280px).
    await page.setViewportSize({ width: 320, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    expect((await scan(page)).violations).toEqual([]);

    await page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }',
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
  });
}

test('search is keyboard operable and announces results without moving focus', async ({ page }) => {
  await page.goto('recalls/?q=AC-123');
  const search = page.getByRole('searchbox');
  await expect(search).toHaveValue('AC-123');
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  await search.focus();
  await search.fill('no-such-product');
  await expect(page.getByRole('status')).toHaveText('0 of 3 recalls match.');
  await expect(search).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
  await search.fill('');
  const type = page.getByRole('combobox', { name: 'Product type' });
  const hazard = page.getByRole('combobox', { name: 'Hazard' });
  await page.keyboard.press('Tab');
  await expect(type).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(hazard).toBeFocused();
  await page.keyboard.press('e');
  await expect(hazard).toHaveValue('entrapment');
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  await expect(hazard).toBeFocused();
});

test('search shows the first page and reveals more on request, moving focus to the new rows', async ({
  page,
}) => {
  await page.goto('recalls/');
  const rows = page.locator('#recall-results li');
  await expect(rows).toHaveCount(1);
  const more = page.getByRole('button', { name: 'Show 1 more' });
  await more.click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).getByRole('link')).toBeFocused();
  await more.click();
  await expect(rows).toHaveCount(3);
  await expect(more).toHaveCount(0);
  await expect(rows.nth(2).getByRole('link')).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
});

test('product type filter reads from and writes to the URL', async ({ page }) => {
  await page.goto('recalls/?type=stroller');
  const type = page.getByRole('combobox', { name: 'Product type' });
  await expect(type).toHaveValue('stroller');
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  await type.selectOption('sleep');
  await expect(page.getByRole('status')).toHaveText('2 of 3 recalls match.');
  await expect(page).toHaveURL(/[?&]type=sleep\b/);
  await type.selectOption('');
  await expect(page.getByRole('status')).toHaveText('3 recalls, newest first.');
  await expect(page).not.toHaveURL(/type=/);
});

test('remedy filter is shareable, combinable, and removable', async ({ page }) => {
  await page.goto('recalls/?remedy=refund&q=AC123');
  const remedy = page.getByRole('combobox', { name: 'Remedy' });
  await expect(remedy).toHaveValue('Refund');
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  await remedy.selectOption('Repair');
  await expect(page.getByRole('status')).toHaveText('0 of 3 recalls match.');
  await expect(page).toHaveURL(/[?&]remedy=repair\b/);
  await page.getByRole('button', { name: 'Remove filter Remedy: Repair' }).click();
  await expect(page).not.toHaveURL(/remedy=/);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  await remedy.selectOption('Refund');
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page.getByRole('status')).toHaveText('3 recalls, newest first.');
  await expect(page).not.toHaveURL(/remedy=/);
});

test('active filters show as chips that can be removed one at a time or all at once', async ({
  page,
}) => {
  await page.goto('recalls/?q=acme&hazard=entrapment');
  const chips = page.getByRole('group', { name: 'Active filters' });
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  await chips.getByRole('button', { name: 'Remove filter Hazard: Entrapment' }).click();
  await expect(page).not.toHaveURL(/hazard=/);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(chips.getByRole('button', { name: 'Clear all filters' })).toHaveCount(0);

  await page.getByRole('searchbox').fill('no-such-product');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByRole('status')).toHaveText('3 recalls, newest first.');
  await expect(chips).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
});

for (const section of ['products/sleep', 'hazards/fall']) {
  test(`${section} pages link to each other in order`, async ({ page }) => {
    await page.goto(`${section}/`);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages.getByRole('link', { name: 'Page 1' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await pages.getByRole('link', { name: 'Next →' }).click();
    await expect(page).toHaveURL(new RegExp(`${section}/2/$`));
    await expect(page.getByText('showing 2–2')).toBeVisible();
    await expect(pages.getByRole('link', { name: 'Next →' })).toHaveCount(0);
    await pages.getByRole('link', { name: '← Previous' }).click();
    await expect(page).toHaveURL(new RegExp(`${section}/$`));
  });
}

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
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  // A preload whose credentials mode differs from the fetch() is discarded, and the index
  // is downloaded a second time.
  expect(requests).toHaveLength(1);
});

test('the search island script carries no zod or keyword tables', async ({ page, request }) => {
  // Walks the island's chunk and every chunk it imports. Any value import that reaches
  // recalls.ts, from any module the island uses, brings zod with it.
  await page.goto('recalls/');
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
  // Minified names change, so match zod internals and a keyword from the tables.
  expect(code).not.toMatch(/_zod|ZodError|bassinet/);
});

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
  await page.getByRole('searchbox').fill('Bobo');
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
  prefetched = page.waitForRequest(request => request.url().endsWith('/recalls/2/'));
  await page.locator('#recall-results a[href$="/recalls/2/"]').hover();
  await prefetched;
});

test('a recall with a blank description gets the fallback meta description', async ({ page }) => {
  await page.goto('recalls/2/');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    'Recall details for Bobo recalls stroller and bassinet sets due to fall hazard.'
  );
});

test('a missing page answers 404 and hands its search off to the search page', async ({ page }) => {
  const response = await page.goto('recalls/99999/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await page.getByRole('searchbox').fill('AC-123');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/recalls\/\?q=AC-123$/);
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
});

test('the sitemap lists the pages, without the 404 page or the search index', async ({
  request,
}) => {
  const index = await request.get('sitemap-index.xml');
  expect(index.ok()).toBe(true);
  const sitemap = await (await request.get('sitemap-0.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  for (const route of ['', 'recalls/1/', 'recalls/nhtsa-24c001000/', 'products/sleep/2/']) {
    expect(urls).toContain(`https://adnapengineering.github.io/astro-baby-item-recalls/${route}`);
  }
  expect(urls.filter(url => /\/404\/?$|\.json$/.test(url))).toEqual([]);
});

test('hazard pages link into search filtered to that hazard', async ({ page }) => {
  await page.goto('hazards/entrapment/');
  await page.getByRole('link', { name: 'search within these recalls' }).click();
  await expect(page.getByRole('combobox', { name: 'Hazard' })).toHaveValue('entrapment');
  await expect(page.getByRole('status')).toHaveText('1 of 3 recalls match.');
});

test('recall pages lead with what to do and jump to the company contact', async ({ page }) => {
  await page.goto('recalls/1/');
  const headings = await page
    .getByRole('main')
    .getByRole('heading', { level: 2 })
    .allTextContents();
  expect(headings.slice(0, 2)).toEqual(['What to do', 'Products and model numbers']);
  await page.getByRole('link', { name: 'Company contact details' }).click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.locator('#contact')).toBeInViewport();
});

test('photo slider moves between photos by button and keeps focus at the ends', async ({
  page,
}) => {
  await page.goto('recalls/1/');
  const slider = page.getByRole('region', { name: 'Product photos' });
  const counter = slider.locator('[data-counter]');
  const next = slider.getByRole('button', { name: 'Next photo' });
  const previous = slider.getByRole('button', { name: 'Previous photo' });
  await expect(counter).toHaveText('Photo 1 of 3');
  await expect(previous).toHaveAttribute('aria-disabled', 'true');

  await next.focus();
  await page.keyboard.press('Enter');
  await expect(counter).toHaveText('Photo 2 of 3');
  await expect(slider.getByRole('img').nth(1)).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(counter).toHaveText('Photo 3 of 3');
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toBeFocused();

  await previous.click();
  await expect(counter).toHaveText('Photo 2 of 3');
  expect((await scan(page)).violations).toEqual([]);
});

test('without JavaScript every photo is still in the page and no dead buttons appear', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:4322/astro-baby-item-recalls/recalls/1/');
    const slider = page.getByRole('region', { name: 'Product photos' });
    await expect(slider.getByRole('img')).toHaveCount(3);
    await expect(slider.getByRole('button')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('without JavaScript the newest recalls remain readable and no nonfunctional filters appear', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:4322/astro-baby-item-recalls/recalls/');
    await expect(page.getByRole('searchbox')).toBeHidden();
    await expect(page.locator('.search-skeleton')).toBeHidden();
    await expect(page.locator('noscript p')).toBeVisible();
    await expect(page.locator('noscript p')).toContainText('Filtering requires JavaScript.');
    // The fixture build pages at one recall, so only the newest is in the page.
    await expect(page.locator('noscript p')).toContainText('The newest 1 of 3 recalls');
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveCount(1);
  } finally {
    await context.close();
  }
});

test('focus remains visible with forced colors and reduced motion', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.goto('');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const input = page.getByRole('searchbox');
  await expect(input).toBeFocused();
  const focus = await input.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      width: style.outlineWidth,
      style: style.outlineStyle,
      transition: style.transitionDuration,
    };
  });
  expect(focus).toEqual({ width: '3px', style: 'solid', transition: '0s' });
});

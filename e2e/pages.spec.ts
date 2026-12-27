import type { Locator, Page } from '@playwright/test';
import {
  contrast,
  COVERAGE,
  expect,
  focusRing,
  mainMenu,
  open,
  scan,
  searchBox,
  setTheme,
  test,
  themes,
  warningsLink,
} from './helpers';

const routes = [
  '',
  'about/',
  'recalls/',
  'recalls/1/',
  'recalls/2/',
  'recalls/3/',
  'recalls/nhtsa-24c001000/',
  'hazards/',
  'hazards/entrapment/',
  'hazards/fall/2/',
  'products/',
  // A family split into types, then one of its types.
  'products/sleep/',
  'products/cribs/',
  'products/cribs/2/',
  'products/stroller/',
  'products/car-seat/',
  'products/feeding/',
  'my-gear/',
  // No page here, so the preview server answers with the 404 page.
  'no-such-page/',
];

test('pages that check for recalls say how far back they go', async ({ page }) => {
  for (const route of ['recalls/', 'my-gear/', 'about/']) {
    await page.goto(route);
    await expect(page.getByRole('main').getByText(COVERAGE)).toBeVisible();
  }
  // About, last of them, also dates each agency's data where it describes it.
  const sources = page.getByRole('main').getByRole('listitem');
  await expect(sources.filter({ hasText: 'Most products' })).toContainText(
    'It covers recalls since September 2026.'
  );
  await expect(sources.filter({ hasText: 'Car seats and boosters' })).toContainText('since 2021.');
  await expect(warningsLink(page)).toBeVisible();
});

test('on a phone the menu is one line, and Home and About are still a tap away', async ({
  page,
}) => {
  await page.goto('');
  await expect(mainMenu(page).getByRole('link')).toHaveText([
    'Home',
    'Search',
    'Products',
    'Hazards',
    'My gear',
    'About',
  ]);
  for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 664 });
    const links = mainMenu(page).getByRole('link');
    await expect(links).toHaveText(['Search', 'Products', 'Hazards', 'My gear']);
    const tops = await links.evaluateAll(all => all.map(a => a.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
  }

  const home = page.getByRole('link', { name: 'Baby Safety Site' });
  await expect(home).toHaveAttribute('aria-current', 'page');
  await page.getByRole('contentinfo').getByRole('link', { name: 'About this site' }).click();
  await expect(page.getByRole('heading', { name: 'About this site', level: 1 })).toBeVisible();
  await expect(home).not.toHaveAttribute('aria-current');
  await home.click();
  await expect(home).toHaveAttribute('aria-current', 'page');
});

test('on a phone the home page fits its photo and search on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('');
  // Decoration, which is what an empty alt text makes it.
  const photo = page.getByRole('main').getByRole('presentation').first();
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(300);
  await expect(photo).toBeInViewport({ ratio: 1 });
  await expect(searchBox(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Search' })).toBeInViewport({ ratio: 1 });

  const top = async (item: Locator) => (await item.boundingBox())!.y;
  const steps = await top(page.getByRole('heading', { name: 'How to check a product' }));
  const latest = await top(page.getByRole('heading', { name: 'Latest recalls' }));
  expect(steps).toBeGreaterThan(await top(searchBox(page)));
  expect(latest).toBeGreaterThan(steps);
});

test('the home page photo sits beside the search on wide screens, and is not downloaded where there is no room', async ({
  page,
}) => {
  const photos: string[] = [];
  page.on('request', request => {
    if (request.url().includes('home-family')) photos.push(request.url());
  });
  // Not by role, which would find the next picture on the page while this one is hidden.
  const photo = page.locator('main img').first();
  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('');
  await expect(photo).toBeHidden();
  await page.setViewportSize({ width: 1023, height: 900 });
  await expect(photo).toBeHidden();
  expect(photos).toEqual([]);
  // The same check on a phone, or it would pass with the photo gone from the page.
  await page.setViewportSize({ width: 639, height: 900 });
  await expect(photo).toBeVisible();
  await expect.poll(() => photos.length).toBe(1);

  for (const width of [1024, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(photo).toBeVisible();
    const picture = (await photo.boundingBox())!;
    const button = (await page.getByRole('button', { name: 'Search' }).boundingBox())!;
    expect(picture.x + picture.width).toBe(width);
    expect(picture.x).toBeGreaterThan(button.x + button.width);
    expect(picture.y).toBeLessThan(button.y);
  }
  // Its own files, not the phone's stretched to fit.
  await expect.poll(() => new Set(photos).size).toBeGreaterThan(1);
});

/** Badges whose text runs outside their outline, as a wrapped one does at a fixed height. */
const spilledBadges = (page: Page) =>
  page
    .locator('.badge')
    .filter({ visible: true })
    .evaluateAll(badges =>
      badges.filter(b => b.scrollHeight > b.clientHeight).map(b => b.textContent)
    );

for (const route of routes) {
  test(`accessible landmarks, contrast and reflow: /${route}`, async ({ page }) => {
    await open(page, route);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect((await scan(page)).violations).toEqual([]);

    // By address and role, not by name, to see which names lack the words.
    const newTab = page.getByRole('link').and(page.locator('[target="_blank"]'));
    await expect(newTab).not.toHaveCount(0); // The footer has some on every page.
    for (const link of await newTab.all())
      await expect(link).toHaveAccessibleName(/ \(opens in a new tab\)$/);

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
    expect(await spilledBadges(page)).toEqual([]);
    expect((await scan(page)).violations).toEqual([]);

    await page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }',
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    expect(await spilledBadges(page)).toEqual([]);
  });
}

for (const route of routes) {
  test(`every control shows when it has the keyboard focus: /${route}`, async ({ page }) => {
    await open(page, route);
    const missing = [];
    let stops = 0;
    // Until Tab leaves the page, which also shows that nothing holds on to the focus.
    for (; stops < 100; stops++) {
      await page.keyboard.press('Tab');
      const focus = page.locator(':focus');
      if ((await focus.count()) === 0) break;
      for (const theme of themes) {
        await setTheme(page, theme);
        const ring = await focusRing(focus);
        if (ring.width < 2 || ring.contrast < 3) missing.push({ theme, ...ring });
      }
      await setTheme(page, null);
    }
    expect(missing).toEqual([]);
    // The skip link, the logo, the theme menu, six links in the menu and one in the footer.
    expect(stops).toBeGreaterThanOrEqual(10);
    expect(stops).toBeLessThan(100);
  });
}

test('on a phone nothing runs off the page with text at twice its size', async ({ page }) => {
  for (const route of [
    '',
    'about/',
    'recalls/',
    'recalls/1/',
    'products/',
    'hazards/',
    'my-gear/#gear=Acme',
  ]) {
    await page.goto('no-such-page/'); // So that an address with a # loads anew.
    await page.goto(route);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        `/${route} at ${width}px`
      ).toBeLessThanOrEqual(0);
    }
  }
});

// What axe does not check: placeholders, inactive buttons, and colours that show only on hover.
for (const theme of themes) {
  test(`placeholders, inactive buttons and hovered links are readable: ${theme}`, async ({
    page,
  }) => {
    for (const [route, count] of [
      ['', 1],
      ['recalls/', 1],
      ['my-gear/', 3],
    ] as const) {
      await page.goto(route);
      await setTheme(page, theme);
      const fields = page.getByPlaceholder('e.g.');
      await expect(fields).toHaveCount(count);
      await expect(fields.first()).toBeVisible();
      for (const field of await fields.all())
        expect(await contrast(field, '::placeholder')).toBeGreaterThanOrEqual(4.5);
    }

    // Exempt from WCAG's 4.5:1, but it takes keyboard focus, so it has to be seen.
    await page.goto('recalls/1/');
    await setTheme(page, theme);
    const inactive = page.getByRole('button', { name: 'Previous photo' });
    await expect(inactive).toHaveAttribute('aria-disabled', 'true');
    expect(await contrast(inactive)).toBeGreaterThanOrEqual(3);

    await page.goto('products/');
    await setTheme(page, theme);
    // On the page itself, and on the footer, the surface nearest a link's colour in both themes.
    for (const name of ['searching', /^National Highway/]) {
      const link = page.getByRole('link', { name });
      const color = () => link.evaluate(element => getComputedStyle(element).color);
      const before = await color();
      await link.hover();
      await expect.poll(color).not.toBe(before);
      expect(await contrast(link)).toBeGreaterThanOrEqual(4.5);
    }
  });
}

for (const section of ['products/cribs', 'hazards/fall']) {
  test(`${section} pages link to each other in order`, async ({ page }) => {
    await page.goto(`${section}/`);
    const pages = page.getByRole('navigation', { name: 'Pages' });
    await expect(pages.getByRole('link', { name: 'Page 1' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    await pages.getByRole('link', { name: 'Next', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${section}/2/$`));
    await expect(page.getByText('showing 2–2')).toBeVisible();
    await expect(pages.getByRole('link', { name: 'Next', exact: true })).toHaveCount(0);
    await pages.getByRole('link', { name: 'Previous', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${section}/$`));
  });
}

test('a missing page answers 404 and hands its search off to the search page', async ({ page }) => {
  const response = await page.goto('recalls/99999/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await searchBox(page).fill('AC-123');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/recalls\/\?q=AC-123$/);
  await expect(page.getByRole('status')).toHaveText('1 result for AC-123.');
});

test('a row says who recalled what once, and leaves the hazard to its label', async ({ page }) => {
  // The same row drawn at build time, by the search island and on My gear.
  for (const route of ['products/cribs/', 'recalls/?q=Acme+crib', 'my-gear/#gear=Acme|crib|']) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(route);
    const row = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: 'Acme Convertible Crib' }) })
      .last();
    await expect(row.getByText('Acme recalls infant cribs', { exact: true })).toBeVisible();
    await expect(row).not.toContainText('due to');
    await expect(row.getByText('Hazard: Entrapment')).toBeVisible();
    const type = row.getByText('Product type: Cribs, bassinets & play yards');
    await expect(type).toBeVisible();
    // The heading says as much, and on a phone it takes a line of its own.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(type).toBeHidden();
  }
});

test('hazard pages link into search filtered to that hazard', async ({ page }) => {
  await page.goto('hazards/entrapment/');
  await page.getByRole('link', { name: 'search within these recalls' }).click();
  await expect(page.getByRole('combobox', { name: 'Hazard' })).toHaveValue('entrapment');
  await expect(page.getByRole('status')).toHaveText('1 result.');
});

test('links that open a new tab show it, in forced colors too', async ({ page }) => {
  await page.goto('recalls/1/');
  for (const forcedColors of ['none', 'active'] as const) {
    await page.emulateMedia({ forcedColors });
    for (const name of [
      'Read the official CPSC notice (opens in a new tab)',
      'U.S. Consumer Product Safety Commission (opens in a new tab)',
      'National Highway Traffic Safety Administration (opens in a new tab)',
    ]) {
      const icon = await page.getByRole('link', { name, exact: true }).evaluate(link => {
        const { width, backgroundColor } = getComputedStyle(link, '::after');
        // What is behind it: the link's own colour if it is a button, or else the page's.
        let behind: Element | null = link;
        while (behind && getComputedStyle(behind).backgroundColor === 'rgba(0, 0, 0, 0)')
          behind = behind.parentElement;
        return {
          width: parseFloat(width),
          seen: backgroundColor !== getComputedStyle(behind!).backgroundColor,
        };
      });
      expect(icon.width).toBeGreaterThan(8);
      expect(icon.seen).toBe(true);
    }
  }
});

test('the home page dates each source when one is behind', async ({ page }) => {
  await page.goto('');
  await expect(
    page.getByText(
      'CPSC recalls last updated Oct 2, 2026. Car seat recalls last updated Sep 30, 2026.'
    )
  ).toBeVisible();
  // The older of the two, up where it speaks for both.
  await expect(page.getByText('CPSC and NHTSA, as of Sep 30, 2026.')).toBeVisible();
});

const staleNotice = (page: Page) =>
  page.getByRole('complementary', { name: 'Age of the recall data' });

test('every page says so once its data is days old, by the date of each agency', async ({
  page,
}) => {
  await page.goto('');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(staleNotice(page)).toBeHidden();

  // Four days after the car seats' last update, but not after CPSC's.
  await page.clock.setFixedTime('2026-10-05T12:00:00Z');
  await page.goto('recalls/?q=crib');
  await expect(staleNotice(page).getByRole('paragraph')).toHaveCount(1);
  await expect(staleNotice(page)).toContainText('Car seat recalls here are from Sep 30, 2026.');
  await expect(staleNotice(page).getByRole('link', { name: 'nhtsa.gov' })).toBeVisible();

  await page.clock.setFixedTime('2026-10-10T12:00:00Z');
  for (const route of ['', 'my-gear/', 'recalls/1/', 'about/']) {
    await page.goto(route);
    await expect(staleNotice(page).getByRole('paragraph')).toHaveCount(2);
    await expect(staleNotice(page)).toContainText('CPSC recalls here are from Oct 2, 2026.');
  }

  // A clock that is years behind says nothing about the data.
  await page.clock.setFixedTime('2020-01-01T12:00:00Z');
  await page.goto('');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(staleNotice(page)).toBeHidden();
});

test('the notice of old data is accessible and moves nothing as the page loads', async ({
  page,
}) => {
  await page.clock.setFixedTime('2026-10-10T12:00:00Z');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('recalls/1/');
    await expect(staleNotice(page)).toBeVisible();
    const moved = await page.evaluate(
      () =>
        new Promise<number>(resolve => {
          let total = 0;
          new PerformanceObserver(list => {
            for (const entry of list.getEntries())
              total += (entry as PerformanceEntry & { value: number }).value;
          }).observe({ type: 'layout-shift', buffered: true });
          setTimeout(() => resolve(total), 300);
        })
    );
    expect(moved).toBe(0);
    expect((await scan(page)).violations).toEqual([]);
  }
});

test('focus remains visible with forced colors and reduced motion', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.goto('');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const input = searchBox(page);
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

test('the Feeding page says food and formula recalls are elsewhere, and other types do not', async ({
  page,
}) => {
  const notice = page.getByText('Baby food and formula recalls are not on this site.');
  await page.goto('products/feeding/');
  await expect(notice).toBeVisible();
  await page.goto('products/stroller/');
  await expect(notice).toHaveCount(0);
});

test('a type of a split family shows its products, and is named by its text alone', async ({
  page,
}) => {
  await page.goto('products/sleep/');
  const tile = page.getByRole('link', { name: /^Cribs, bassinets & play yards \d+$/ });
  // The fixture's recalls share one picture, so it is shown once rather than repeated.
  const photo = tile.getByRole('presentation');
  await expect(photo).toHaveCount(1);
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(160);
  // The page of families keeps its icons.
  await page.goto('products/');
  await expect(page.getByRole('main').getByRole('listitem').getByRole('presentation')).toHaveCount(
    0
  );
});

test('a split product family leads to its types and back', async ({ page, request }) => {
  await page.goto('products/');
  await page.getByRole('main').getByRole('link', { name: 'Cribs & sleep' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cribs & sleep');
  // Its feed covers every type in it.
  const feed = await page
    .getByRole('link', { name: 'follow them by RSS' })
    .evaluate(link => (link as HTMLAnchorElement).href);
  expect((await (await request.get(feed)).text()).match(/<item>/g)).toHaveLength(2);
  await page.getByRole('link', { name: 'Cribs, bassinets & play yards' }).click();
  await expect(page).toHaveURL(/\/products\/cribs\/$/);
  await page.getByRole('link', { name: 'Cribs & sleep', exact: true }).click();
  await page.getByRole('link', { name: 'Search all of them' }).click();
  await expect(page.getByRole('combobox', { name: 'Product type' })).toHaveValue('sleep');
  await expect(page.getByRole('status')).toHaveText('2 results.');
});

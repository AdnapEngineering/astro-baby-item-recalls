import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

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
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const themes = ['autumn', 'autumn-dark'] as const;

/** Shows the page in a theme, or the visitor's own if null. Skips the fades, so colours can be read
 * at once. */
const setTheme = (page: Page, theme: (typeof themes)[number] | null) =>
  page.evaluate(name => {
    if (name) document.documentElement.dataset.theme = name;
    else (window as unknown as { applyTheme(): void }).applyTheme();
    void document.body.offsetHeight; // Works out the new styles, which starts the fades.
    for (const fade of document.getAnimations()) if (fade instanceof CSSTransition) fade.finish();
  }, theme);

/**
 * Runs axe once the page's CSS animations have finished, then checks contrast again in the dark
 * theme. Headings, tiles and rows fade in on load, and a scan taken mid-fade measures
 * half-transparent text against a half-transparent card, so slower CI machines reported contrast
 * failures in colours the page never settles on. Animations that never finish are skipped so the
 * wait always ends: infinite ones (a loading spinner), and those tied to scrolling, which daisyUI
 * runs while a dialog is open.
 */
async function scan(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          a =>
            a.timeline === document.timeline &&
            a.effect?.getComputedTiming().iterations !== Infinity
        )
        .map(a => a.finished.catch(() => undefined))
    )
  );
  // axe does not judge contrast over a background image, or where something it cannot see through
  // overlaps: it lists the text as "incomplete" and passes the page. daisyUI gives every badge,
  // button and alert a texture (unseen in these themes), so each went unchecked. All that is taken
  // away here is invisible.
  const plain = await page.addStyleTag({
    content: `
      .badge, .btn, .alert, .select { background-image: none !important }
      .tile::before { content: none !important }
      .modal-backdrop { display: none !important }`,
  });
  const light = await new AxeBuilder({ page }).withTags(tags).analyze();
  // Only colours change with the theme, so the other rules need no second run.
  await setTheme(page, 'autumn-dark');
  const dark = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  await setTheme(page, null);
  await plain.evaluate(style => (style as unknown as HTMLStyleElement).remove());

  // Whatever else it could not judge fails, except lone symbols such as the arrows on buttons, and
  // text partly scrolled out of sight, which is judged where it is in full view.
  const unjudged = [light, dark]
    .flatMap(({ incomplete }) => incomplete)
    .filter(rule => rule.id === 'color-contrast')
    .flatMap(rule => rule.nodes)
    .filter(
      node =>
        !node.any.every(check =>
          ['nonBmp', 'elmPartiallyObscured'].includes(check.data?.messageKey)
        )
    )
    .map(node => ({ unjudged: node.any[0]?.data?.messageKey, html: node.html }));
  return {
    violations: [
      ...light.violations,
      ...dark.violations.map(violation => ({ theme: 'dark', ...violation })),
      ...unjudged,
    ],
  };
}

/** The contrast of an element's text, or its placeholder's, with what is behind it. */
const contrast = (locator: Locator, pseudo?: string) =>
  locator.evaluate((element, pseudo) => {
    // Painted on a canvas, to get any colour format as RGB and see-through ones over what is behind.
    const paint = document.createElement('canvas').getContext('2d')!;
    const luminance = (...layers: string[]) => {
      for (const layer of layers) {
        paint.fillStyle = layer;
        paint.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map(value =>
        value <= 10 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4
      );
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const surfaces: string[] = [];
    for (let box: Element | null = element; box; box = box.parentElement)
      surfaces.unshift(getComputedStyle(box).backgroundColor);
    const behind = luminance(...surfaces);
    const text = luminance(...surfaces, getComputedStyle(element, pseudo).color);
    return (Math.max(behind, text) + 0.05) / (Math.min(behind, text) + 0.05);
  }, pseudo);

// The fixture's other CPSC recall is of January 2024, too long before to count as covered.
const COVERAGE =
  'CPSC recalls since September 2026 and car seat recalls since 2021, as of Sep 30, 2026';

// The day of the fixture's last update. By a later one every page says that its data is old. Only the
// date stands still: timers run as they do for visitors.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime('2026-10-02T18:00:00Z');
});

/** The way to CPSC's safety warnings, which this site does not have. */
const warningsLink = (page: Page) =>
  page.getByRole('main').getByRole('link', { name: "CPSC's safety warnings" });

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

/** The header's links, apart from the logo. */
const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'Main' });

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
  // Decoration, so it has no role to find it by.
  const photo = page.locator('main img').first();
  await expect(photo).toHaveAttribute('alt', '');
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(300);
  const top = async (item: Locator) => (await item.boundingBox())!.y;
  const search = await top(page.getByRole('searchbox'));
  const steps = await top(page.getByRole('heading', { name: 'How to check a product' }));
  const latest = await top(page.getByRole('heading', { name: 'Latest recalls' }));
  expect(search).toBeLessThan(500);
  expect(steps).toBeGreaterThan(search);
  expect(latest).toBeGreaterThan(steps);
  expect(latest).toBeLessThan(941);
});

test('the home page photo sits beside the search on wide screens, and is not downloaded where there is no room', async ({
  page,
}) => {
  const photos: string[] = [];
  page.on('request', request => {
    if (request.url().includes('home-family')) photos.push(request.url());
  });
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
    await page.goto(route);
    if (route === 'recalls/') await expect(page.getByRole('searchbox')).toBeVisible();
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    expect((await scan(page)).violations).toEqual([]);

    // By class, not role: links within a sentence are exempt from the target size rule.
    const targets = page
      .locator('nav a, .btn:not([href="#main"]), a.badge, input, select')
      .filter({ visible: true });
    await expect(targets).not.toHaveCount(0);
    for (const target of await targets.all()) {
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

test.describe('theme menu', () => {
  const menu = (page: Page) => page.getByRole('combobox', { name: 'Theme' });
  const isDark = (page: Page) =>
    page.evaluate(() => getComputedStyle(document.documentElement).colorScheme === 'dark');

  test('follows the device until a theme is picked, and again after Auto', async ({ page }) => {
    await page.goto('');
    await expect(menu(page)).toHaveValue('auto');
    expect(await isDark(page)).toBe(false);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await isDark(page)).toBe(true);
    // The two ways into the dark theme, the device and the menu, are the same theme.
    const main = page.getByRole('main');
    const colors = () =>
      main.evaluate(element => {
        const style = getComputedStyle(element);
        return ['base-100', 'base-200', 'primary', 'neutral'].map(name =>
          style.getPropertyValue(`--color-${name}`)
        );
      });
    const fromDevice = await colors();
    await menu(page).selectOption('Dark');
    expect(await colors()).toEqual(fromDevice);

    // The visitor's pick wins over the device, on every page and after a reload.
    await menu(page).selectOption('Light');
    expect(await isDark(page)).toBe(false);
    await page.reload();
    await expect(menu(page)).toHaveValue('light');
    expect(await isDark(page)).toBe(false);
    await mainMenu(page).getByRole('link', { name: 'About' }).click();
    await expect(page.getByRole('heading', { name: 'About this site' })).toBeVisible();
    await expect(menu(page)).toHaveValue('light');
    expect(await isDark(page)).toBe(false);

    await menu(page).selectOption('Auto');
    expect(await isDark(page)).toBe(true);
    await page.reload();
    await expect(menu(page)).toHaveValue('auto');
    expect(await isDark(page)).toBe(true);
  });

  test('works from the keyboard, between the logo and the links', async ({ page }) => {
    await page.goto('about/');
    await page.getByRole('link', { name: 'Baby Safety Site' }).focus();
    await page.keyboard.press('Tab');
    await expect(menu(page)).toBeFocused();
    await page.keyboard.press('d');
    await expect(menu(page)).toHaveValue('dark');
    expect(await isDark(page)).toBe(true);
    await expect(menu(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Home', exact: true })).toBeFocused();
  });

  test('a picked theme is set before anything is drawn', async ({ page }) => {
    await page.goto('');
    await menu(page).selectOption('Dark');
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        if (!document.body) return;
        observer.disconnect();
        Object.assign(window, { themeAtBody: document.documentElement.dataset.theme });
      }).observe(document, { childList: true, subtree: true });
    });
    for (const route of ['', 'recalls/', 'recalls/1/', 'no-such-page/']) {
      await page.goto(route);
      expect(
        await page.evaluate(() => (window as unknown as { themeAtBody: string }).themeAtBody)
      ).toBe('autumn-dark');
      await expect(menu(page)).toHaveValue('dark');
    }
  });

  test('a change shows in other open tabs', async ({ page, context }) => {
    await page.goto('');
    const other = await context.newPage();
    await other.goto('about/');
    await menu(page).selectOption('Dark');
    await expect(menu(other)).toHaveValue('dark');
    await expect.poll(() => isDark(other)).toBe(true);
    await menu(page).selectOption('Auto');
    await expect(menu(other)).toHaveValue('auto');
    await expect.poll(() => isDark(other)).toBe(false);
  });

  test('still changes the page when the browser blocks storage', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Blocked', 'SecurityError');
        },
      });
    });
    await page.goto('about/');
    await expect(menu(page)).toHaveValue('auto');
    await menu(page).selectOption('Dark');
    expect(await isDark(page)).toBe(true);
    await expect(menu(page)).toHaveValue('dark');
    expect(errors).toEqual([]);
  });

  test("the browser's own bar matches the header", async ({ page }) => {
    await page.goto('');
    const colors = () =>
      page.getByRole('banner').evaluate(header => {
        const tag = [
          ...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
        ].find(({ media }) => matchMedia(media).matches)!;
        const paint = document.createElement('canvas').getContext('2d')!;
        return [tag.content, getComputedStyle(header).backgroundColor].map(color => {
          paint.fillStyle = color;
          paint.fillRect(0, 0, 1, 1);
          return [...paint.getImageData(0, 0, 1, 1).data].join();
        });
      });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      for (const theme of ['Auto', 'Light', 'Dark']) {
        await menu(page).selectOption(theme);
        const [bar, header] = await colors();
        expect(bar, `${theme} on a ${colorScheme} device`).toBe(header);
      }
    }
  });

  test('without JavaScript the page follows the device and has no menu', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: 'dark' });
    const page = await context.newPage();
    try {
      await page.goto('http://127.0.0.1:4322/astro-baby-item-recalls/');
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
      await expect(page.getByRole('combobox')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test('a page in the dark theme prints in the light one', async ({ page }) => {
  await page.goto('recalls/1/');
  const link = page.getByRole('link', { name: 'All recalls' });
  const colors = () =>
    link.evaluate(element => [
      getComputedStyle(element).color,
      getComputedStyle(document.body).color,
      getComputedStyle(document.documentElement).colorScheme,
    ]);
  const light = await colors();
  await setTheme(page, 'autumn-dark');
  const dark = await colors();
  dark.forEach((color, i) => expect(color).not.toBe(light[i]));
  await page.emulateMedia({ media: 'print' });
  expect(await colors()).toEqual(light);
});

test('photos stay on white in the dark theme, see-through ones too', async ({ page }) => {
  await smallOriginals(page);
  await page.goto('recalls/');
  await setTheme(page, 'autumn-dark');
  const white = 'rgb(255, 255, 255)';
  const row = page.getByRole('main').getByRole('listitem').first();
  await expect(row.getByRole('img')).toHaveCSS('background-color', white);

  await page.goto('recalls/2/');
  await setTheme(page, 'autumn-dark');
  await expect(page.getByRole('button', { name: 'Show photo 1 of 2' })).toHaveCSS(
    'background-color',
    white
  );
  await page.getByRole('button', { name: 'View full size' }).click();
  const enlarged = page.getByRole('dialog').getByRole('img');
  await expect(enlarged).toHaveAttribute('src', ORIGINAL(1));
  await expect(enlarged).toHaveCSS('background-color', white);
  // Behind the photo and no more: its box is the photo's shape, not the whole viewer.
  await expect
    .poll(() => enlarged.evaluate(img => img.clientWidth / img.clientHeight))
    .toBeCloseTo(390 / 260, 1);
});

test('search is keyboard operable and announces results without moving focus', async ({ page }) => {
  await page.goto('recalls/?q=AC-123');
  const search = page.getByRole('searchbox');
  await expect(search).toHaveValue('AC-123');
  await expect(page.getByRole('status')).toHaveText('1 result for AC-123.');
  await search.focus();
  await search.fill('no-such-product');
  await expect(page.getByRole('status')).toHaveText('0 results for no-such-product.');
  // Finding nothing says how far back the recalls go.
  await expect(page.getByText('This site covers')).toContainText(COVERAGE);
  await expect(page.getByText('does not mean a product is safe')).toBeVisible();
  // Warnings are not collected yet, so finding nothing must not pass for "no known danger".
  await expect(warningsLink(page)).toBeVisible();
  await expect(search).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
  await search.fill('');
  const type = page.getByRole('combobox', { name: 'Product type' });
  const hazard = page.getByRole('combobox', { name: 'Hazard' });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(type).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(hazard).toBeFocused();
  await page.keyboard.press('e');
  await expect(hazard).toHaveValue('entrapment');
  await expect(page.getByRole('status')).toHaveText('1 result.');
  await expect(hazard).toBeFocused();
});

test('typing shows each count at once but announces only the last', async ({ page }) => {
  await page.goto('recalls/');
  const status = page.getByRole('status');
  await expect(page.getByRole('searchbox')).toBeEnabled();
  await status.evaluate(region => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => heard.push(region.textContent!)).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await page.getByRole('searchbox').pressSequentially('no-such-product', { delay: 80 });
  // On screen before it is announced.
  await expect(
    page.getByRole('heading', { name: '0 results for “no-such-product”' })
  ).toBeVisible();
  await expect(status).toHaveText('0 results for no-such-product.');
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual([
    '0 results for no-such-product.',
  ]);
});

test('slow typing is not talked over, and the finished search is always announced', async ({
  page,
}) => {
  await page.goto('recalls/');
  const search = page.getByRole('searchbox');
  const status = page.getByRole('status');
  await expect(search).toBeEnabled();
  await expect(status).toHaveText('4 recalls, newest first.');
  await page.clock.install();
  // The count is the same after every one of these letters, and each wait is a slow typist's.
  for (const letter of 'zzzz') {
    await search.press(letter);
    await expect(page.getByRole('heading', { name: /^0 results for “z+”$/ })).toBeVisible();
    await page.clock.runFor(700);
    await expect(status).toHaveText('4 recalls, newest first.');
  }
  await page.clock.runFor(400);
  await expect(status).toHaveText('0 results for zzzz.');
  // Same count, longer search: still a new message, or a live region would stay silent.
  await search.press('z');
  await page.clock.runFor(1100);
  await expect(status).toHaveText('0 results for zzzzz.');
});

test('search shows the first page and reveals more on request, moving focus to the new rows', async ({
  page,
}) => {
  await page.goto('recalls/');
  const rows = page.getByRole('main').getByRole('listitem');
  await expect(rows).toHaveCount(1);
  const more = page.getByRole('button', { name: 'Show 1 more' });
  await more.click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1).getByRole('link')).toBeFocused();
  await more.click();
  await expect(rows).toHaveCount(3);
  await more.click();
  await expect(rows).toHaveCount(4);
  await expect(more).toHaveCount(0);
  await expect(rows.nth(3).getByRole('link')).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
});

/** The search form's three dropdowns; the header's Theme menu is one as well. */
const filterFields = (page: Page) =>
  page.getByRole('search', { name: 'Search recalls' }).getByRole('combobox');

test('on a phone the filters fold away, so results start on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('recalls/?q=AC-123');
  await expect(page.getByRole('status')).toHaveText('1 result for AC-123.');
  const result = page.getByRole('link', { name: 'Acme Convertible Crib' });
  expect((await result.boundingBox())!.y).toBeLessThan(600);
  await expect(filterFields(page)).toHaveCount(0);

  // At the reflow width, from the keyboard.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByRole('searchbox').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const filters = page.getByRole('button', { name: /^Filters/ });
  await expect(filters).toBeFocused();
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(filters).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  const type = page.getByRole('combobox', { name: 'Product type' });
  await expect(type).toBeFocused();
  await type.selectOption('sleep');
  await expect(filters).toHaveAccessibleName('Filters (1)');
  expect((await scan(page)).violations).toEqual([]);
  await filters.click();
  await expect(filterFields(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove filter Product:' })).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);

  // Wider screens always show them, with no button.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(filterFields(page)).toHaveCount(3);
  await expect(filters).toHaveCount(0);
});

test('a recall links back to the search or list it was opened from', async ({ page }) => {
  // Exact: the arrow is decoration, and a screen reader should not read it out.
  const back = page.getByRole('link', { name: 'Back to results', exact: true });
  await page.goto('recalls/');
  await page.getByRole('searchbox').fill('acme');
  await page.getByRole('combobox', { name: 'Hazard' }).selectOption('entrapment');
  await page.getByRole('link', { name: 'Acme Convertible Crib' }).click();
  await back.click();
  await expect(page).toHaveURL(/\/recalls\/\?q=acme&hazard=entrapment$/);
  await expect(page.getByRole('status')).toHaveText('1 result for acme.');

  await page.goto('products/cribs/2/');
  await page.getByRole('link', { name: /^Bobo recalls/ }).click();
  await back.click();
  await expect(page).toHaveURL(/\/products\/cribs\/2\/$/);

  // From anywhere else, or straight from a link, it goes to every recall.
  for (const from of ['', 'recalls/']) {
    await page.goto(from);
    await page.getByRole('link', { name: 'Acme Convertible Crib' }).click();
    await expect(page.getByRole('link', { name: 'All recalls' })).toHaveAttribute(
      'href',
      '/astro-baby-item-recalls/recalls/'
    );
    await expect(back).toHaveCount(0);
  }
});

test('product type filter reads from and writes to the URL', async ({ page }) => {
  await page.goto('recalls/?type=stroller');
  const type = page.getByRole('combobox', { name: 'Product type' });
  await expect(type).toHaveValue('stroller');
  await expect(page.getByRole('status')).toHaveText('1 result.');
  await type.selectOption('sleep');
  await expect(page.getByRole('status')).toHaveText('2 results.');
  await expect(page).toHaveURL(/[?&]type=sleep\b/);
  // One type of that family, which here holds both.
  await type.selectOption({ label: 'Cribs, bassinets & play yards' });
  await expect(page.getByRole('status')).toHaveText('2 results.');
  await expect(page).toHaveURL(/[?&]type=cribs\b/);
  await type.selectOption('');
  await expect(page.getByRole('status')).toHaveText('4 recalls, newest first.');
  await expect(page).not.toHaveURL(/type=/);
});

test('remedy filter is shareable, combinable, and removable', async ({ page }) => {
  await page.goto('recalls/?remedy=refund&q=AC123');
  const remedy = page.getByRole('combobox', { name: 'Remedy' });
  await expect(remedy).toHaveValue('Refund');
  await expect(page.getByRole('status')).toHaveText('1 result for AC123.');
  await remedy.selectOption('Repair');
  await expect(page.getByRole('status')).toHaveText('0 results for AC123.');
  await expect(page).toHaveURL(/[?&]remedy=repair\b/);
  await page.getByRole('button', { name: 'Remove filter Remedy: Repair' }).click();
  await expect(page).not.toHaveURL(/remedy=/);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('1 result for AC123.');
  await remedy.selectOption('Refund');
  await page.getByRole('combobox', { name: 'Hazard' }).selectOption('fall');
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page).toHaveURL(/\/recalls\/\?q=AC123$/);
  await expect(page.getByRole('status')).toHaveText('1 result for AC123.');
});

test('a remedy in the address matches whatever its case', async ({ page }) => {
  await page.goto('recalls/?remedy=Refund');
  await expect(page.getByRole('combobox', { name: 'Remedy' })).toHaveValue('Refund');
  await expect(page.getByRole('status')).toHaveText('1 result.');
});

/** Fails the search index until the returned function is called. */
async function blockIndex(page: Page) {
  let blocked = true;
  await page.route('**/search-index.*.json', route => (blocked ? route.abort() : route.continue()));
  return () => (blocked = false);
}

test('a filtered search that cannot load says so, shows no rows, and can be retried', async ({
  page,
}) => {
  const unblock = await blockIndex(page);
  await page.goto('recalls/?q=Bobo&remedy=refund');
  const alert = page.getByRole('alert');
  const status = page.getByRole('status');
  await expect(alert).toContainText('Search is unavailable');
  await expect(status).toHaveText('Search is unavailable.');
  await expect(alert.getByRole('link', { name: 'by product' })).toHaveAttribute(
    'href',
    '/astro-baby-item-recalls/products/'
  );
  await expect(alert.getByRole('link', { name: 'by hazard' })).toHaveAttribute(
    'href',
    '/astro-baby-item-recalls/hazards/'
  );
  await expect(page.getByRole('searchbox')).toBeDisabled();
  const filters = filterFields(page);
  await expect(filters).toHaveCount(3);
  for (const filter of await filters.all()) await expect(filter).toBeDisabled();
  await expect(page.getByRole('group', { name: 'Active filters' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(0);
  await expect(page.getByText('This site covers')).toHaveCount(0);
  expect((await scan(page)).violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  expect((await scan(page)).violations).toEqual([]);

  // Failing again keeps the button and its focus.
  const retry = alert.getByRole('button', { name: 'Try again' });
  await retry.focus();
  const failedAgain = page.waitForEvent('requestfailed');
  await page.keyboard.press('Enter');
  await failedAgain;
  await expect(retry).toBeFocused();

  unblock();
  await page.keyboard.press('Enter');
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(status).toHaveText('0 results for Bobo.');
  await page.getByRole('button', { name: 'Remove filter Remedy: Refund' }).click();
  await expect(status).toHaveText('1 result for Bobo.');
  await expect(page.getByRole('link', { name: /Bobo recalls/ })).toBeVisible();
});

test('a recall list that never arrives can be asked for again', async ({ page }) => {
  // Only the first request goes unanswered, as when a phone loses its connection for a moment.
  let requests = 0;
  await page.route('**/search-index.*.json', route => {
    if (++requests > 1) return route.continue();
  });
  await page.clock.install();
  await page.goto('recalls/?q=Bobo');
  const alert = page.getByRole('alert');
  await expect(page.getByRole('heading', { name: 'Searching for “Bobo”…' })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await page.clock.fastForward(10_000);
  await expect(alert).toContainText('The recall list is taking a long time to load.');
  await expect(alert.getByRole('link', { name: 'by product' })).toBeVisible();
  // It may still arrive, so what is being searched for can be changed meanwhile.
  await expect(page.getByRole('searchbox')).toBeEnabled();
  expect((await scan(page)).violations).toEqual([]);

  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: '1 result for “Bobo”' })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toBeFocused();
  expect(requests).toBe(2);
  // Nothing is left waiting that could offer it again.
  await page.clock.fastForward(20_000);
  await expect(page.getByRole('heading', { name: '1 result for “Bobo”' })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('a recall list that is only slow still arrives, even after asking again', async ({ page }) => {
  let answer = () => {};
  const held = new Promise<void>(resolve => (answer = resolve));
  let requests = 0;
  await page.route('**/search-index.*.json', async route => {
    if (++requests > 1) return;
    await held;
    await route.continue();
  });
  await page.clock.install();
  await page.goto('recalls/?q=Bobo');
  await expect(page.getByRole('heading', { name: 'Searching for “Bobo”…' })).toBeVisible();
  await page.clock.fastForward(10_000);
  const alert = page.getByRole('alert');
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(alert.getByRole('button', { name: 'Trying again…' })).toBeFocused();
  answer();
  await expect(page.getByRole('heading', { name: '1 result for “Bobo”' })).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test('an unfiltered list that cannot load the rest says how much it shows', async ({ page }) => {
  await blockIndex(page);
  await page.goto('recalls/');
  await expect(page.getByRole('status')).toHaveText(
    'Showing the newest 1 of 4 recalls; search is unavailable.'
  );
  await expect(page.getByRole('searchbox')).toBeDisabled();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('listitem')).toBeVisible();
});

test('active filters show as chips that can be removed one at a time or all at once', async ({
  page,
}) => {
  await page.goto('recalls/?q=acme&hazard=entrapment');
  const chips = page.getByRole('group', { name: 'Active filters' });
  await expect(page.getByRole('status')).toHaveText('1 result for acme.');
  await chips.getByRole('button', { name: 'Remove filter Hazard: Entrapment' }).click();
  await expect(page).not.toHaveURL(/hazard=/);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(chips.getByRole('button', { name: 'Clear all filters' })).toHaveCount(0);

  // The words searched for are not one of them.
  await expect(chips).toHaveCount(0);

  await page.getByRole('searchbox').fill('no-such-product');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('status')).toHaveText('4 recalls, newest first.');
  await expect(page.getByRole('searchbox')).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
});

test('clearing the filters keeps the search', async ({ page }) => {
  await page.goto('recalls/?q=Bobo&hazard=entrapment&remedy=refund');
  await expect(page.getByRole('heading', { name: '0 results for “Bobo”' })).toBeVisible();
  // The one in the empty results; the other, above them, does the same.
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByRole('heading', { name: '1 result for “Bobo”' })).toBeVisible();
  await expect(page).toHaveURL(/\/recalls\/\?q=Bobo$/);
});

test('a search no recall matches in full lists the closest ones, and says what they match', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('recalls/?q=acme+stroller&type=cribs');
  const status = page.getByRole('status');
  const heading = (level: number, name: string | RegExp) =>
    page.getByRole('main').getByRole('heading', { level, name });
  await expect(status).toHaveText('0 results for acme stroller. 1 recall matches acme.');
  await page.getByRole('button', { name: 'Remove filter Product:' }).click();
  await expect(status).toHaveText('0 results for acme stroller. 2 recalls match acme.');
  await expect(heading(2, '0 results for “acme stroller”')).toBeVisible();
  await expect(page.getByText('No recall here has all of these words.')).toBeVisible();
  await expect(page.getByText('That does not mean a product is safe.')).toBeVisible();
  await expect(heading(3, '2 recalls match “acme”')).toBeVisible();
  await expect(heading(4, 'Acme Convertible Crib')).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.getByRole('button', { name: 'Show 1 more' }).click();
  await expect(heading(4, /ride safe/i).getByRole('link')).toBeFocused();

  // Filters that hide them all are not the reason to look elsewhere.
  await page.goto('recalls/?q=acme+stroller&type=feeding');
  await expect(status).toHaveText('0 results for acme stroller.');
  await expect(page.getByText('Without the filters, 2 recalls match “acme”.')).toBeVisible();

  // The word left out searches for itself, without filters that could hide what it promised.
  await page.getByRole('button', { name: '1 recall for “stroller”' }).click();
  await expect(page).toHaveURL(/\/recalls\/\?q=stroller$/);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expect(status).toHaveText('1 result for stroller.');
});

test('a search says how many results only have the words in their category', async ({ page }) => {
  await page.goto('recalls/?q=bassinet');
  const first = page.getByRole('main').getByRole('listitem').first();
  await expect(first).toContainText('Bobo recalls stroller and bassinet sets');
  await expect(page.getByRole('heading', { name: '2 results for “bassinet”' })).toBeVisible();
  await expect(
    page.getByText('Closest matches first. 1 is only in a category with that name.')
  ).toBeVisible();
  // The crib alone: its category is "Cribs, bassinets & play yards".
  await page.getByRole('searchbox').fill('acme bassinet');
  await expect(page.getByRole('heading', { name: '1 result for “acme bassinet”' })).toBeVisible();
  await expect(page.getByText('It is only in a category with that name.')).toBeVisible();
});

test('a typo is searched as the nearest spelling, and a word no recall has is named', async ({
  page,
}) => {
  await page.goto('recalls/?q=Bobbo');
  const status = page.getByRole('status');
  await expect(status).toHaveText('No recall mentions Bobbo. 1 result for bobo.');
  await expect(page.getByRole('heading', { name: '1 result for “bobo”' })).toBeVisible();
  await expect(
    page.getByText('No recall mentions “Bobbo”, so this is the nearest spelling.')
  ).toBeVisible();
  // What was typed stays in the search box and the address.
  await expect(page.getByRole('searchbox')).toHaveValue('Bobbo');
  await expect(page).toHaveURL(/\?q=Bobbo$/);

  await page.getByRole('searchbox').fill('acme xyz-9000');
  await expect(status).toHaveText('0 results for acme xyz-9000. 2 recalls match acme.');
  await expect(
    page.getByText(
      'No recall here mentions “xyz” or “9000”. Notices do not list every model number.'
    )
  ).toBeVisible();
});

test('a search that finds nothing at all says where else to look', async ({ page }) => {
  await page.goto('recalls/?q=xyz9000');
  await expect(page.getByText('does not mean a product is safe')).toBeVisible();
  await expect(page.getByText('Notices do not list every model number.')).toBeVisible();
  const places = page.getByRole('main').getByRole('listitem');
  await expect(places).toHaveCount(4);
  for (const [name, href] of [
    ['cpsc.gov', 'https://www.cpsc.gov/Recalls'],
    ["CPSC's safety warnings", 'https://www.cpsc.gov/Recalls?view=psw'],
    ['nhtsa.gov', 'https://www.nhtsa.gov/recalls'],
    ['fda.gov', 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts'],
  ] as const)
    await expect(
      places.getByRole('link', { name: `${name} (opens in a new tab)`, exact: true })
    ).toHaveAttribute('href', href);
});

test('Search leads to the results, by button or by key', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('recalls/');
  const box = page.getByRole('searchbox');
  const search = page.getByRole('button', { name: 'Search', exact: true });
  await expect(page.getByRole('heading', { name: 'Latest recalls' })).toBeVisible();
  // Nothing to look for yet, so it asks for something.
  await search.click();
  await expect(box).toBeFocused();

  await box.fill('acme');
  await box.press('Enter');
  const results = page.getByRole('heading', { name: '2 results for “acme”' });
  await expect(results).toBeFocused();
  // At the top of the screen, or as near as the page can scroll.
  await expect.poll(async () => (await results.boundingBox())!.y).toBeLessThan(120);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Acme Convertible Crib' })).toBeFocused();

  await box.fill('Bobo');
  await search.click();
  await expect(page.getByRole('heading', { name: '1 result for “Bobo”' })).toBeFocused();
  expect((await scan(page)).violations).toEqual([]);
});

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
  await expect(page.getByRole('searchbox')).toBeVisible();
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

test('a search opened from a link shows no unfiltered rows and does not shift', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const seen = { shift: 0, newestShown: false };
    Object.assign(window, { seen });
    // Checked after every change to the page, so even rows shown for a single frame are caught.
    new MutationObserver(() => {
      const row = document.querySelector('#recall-results a[href$="/recalls/1/"]');
      if (row && getComputedStyle(row).visibility === 'visible') seen.newestShown = true;
    }).observe(document, { subtree: true, childList: true, attributes: true });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries())
        seen.shift += (entry as unknown as { value: number }).value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  // Hold the index back, so the page is seen both before and after hydration without results.
  let release = () => {};
  const held = new Promise<void>(resolve => (release = resolve));
  await page.route('**/search-index.*.json', async route => {
    await held;
    await route.continue();
  });
  // Hold the island's script back too: what the server rendered must already be hidden.
  let hydrate = () => {};
  const unhydrated = new Promise<void>(resolve => (hydrate = resolve));
  await page.route('**/RecallSearch.*.js', async route => {
    await unhydrated;
    await route.continue();
  });

  await page.goto('recalls/?q=Bobo', { waitUntil: 'commit' });
  const newest = page.getByText('Acme Convertible Crib');
  await expect(newest).toBeAttached();
  await expect(newest).toBeHidden();
  // The status is a live region, so it has to be there before the result count is.
  await expect(page.getByRole('status')).toBeVisible();
  hydrate();
  await expect(page.getByRole('status')).toHaveText('Loading recalls…');
  release();
  await expect(page.getByRole('status')).toHaveText('1 result for Bobo.');
  await expect(page.getByRole('link', { name: /Bobo recalls/ })).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { seen: Record<string, unknown> }).seen)
  ).toEqual({ shift: 0, newestShown: false });

  // Without a filter the newest recalls show straight away.
  await page.goto('recalls/');
  await expect(newest).toBeVisible();
});

test('a filtered page shows its rows after a while if the search script never loads', async ({
  page,
}) => {
  await page.clock.install();
  await page.route('**/RecallSearch.*.js', route => route.abort());
  await page.goto('recalls/?q=Bobo', { waitUntil: 'domcontentloaded' });
  const newest = page.getByText('Acme Convertible Crib');
  await expect(newest).toBeHidden();
  await page.clock.fastForward(8000);
  await expect(newest).toBeVisible();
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
  // Minified names change, so match zod internals and a keyword from the tables, one that search has
  // no other name for.
  expect(code).not.toMatch(/_zod|ZodError|positioning/);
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

test('a missing page answers 404 and hands its search off to the search page', async ({ page }) => {
  const response = await page.goto('recalls/99999/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await page.getByRole('searchbox').fill('AC-123');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/\/recalls\/\?q=AC-123$/);
  await expect(page.getByRole('status')).toHaveText('1 result for AC-123.');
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

test('hazard pages link into search filtered to that hazard', async ({ page }) => {
  await page.goto('hazards/entrapment/');
  await page.getByRole('link', { name: 'search within these recalls' }).click();
  await expect(page.getByRole('combobox', { name: 'Hazard' })).toHaveValue('entrapment');
  await expect(page.getByRole('status')).toHaveText('1 result.');
});

test('recall pages lead with how to tell, then what to do, and jump to the company contact', async ({
  page,
}) => {
  await page.goto('recalls/1/');
  const headings = await page
    .getByRole('main')
    .getByRole('heading', { level: 2 })
    .allTextContents();
  expect(headings.slice(0, 2)).toEqual(['Is yours included?', 'What to do']);
  await page.getByRole('link', { name: 'Company contact details' }).click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.getByRole('heading', { name: 'Contact the company' })).toBeInViewport();
});

test('the heading of a recall is what was recalled, and only the page title goes on to why', async ({
  page,
}) => {
  const title = 'Acme recalls infant cribs due to entrapment hazard';
  await page.goto('recalls/1/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Acme recalls infant cribs');
  await expect(page.getByText('due to entrapment hazard', { exact: true })).toBeVisible();
  await expect(page).toHaveTitle(`${title} — Baby Safety Site`);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    new RegExp(`^${title}`)
  );
});

const unitCheck = (page: Page) => page.getByRole('region', { name: 'Is yours included?' });

test('on a phone the number to compare and the way to what to do are on the first screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('recalls/1/');
  await expect(unitCheck(page).getByText('AC-123', { exact: true })).toBeInViewport({ ratio: 1 });
  const link = page.getByRole('link', { name: 'What to do' });
  await expect(link).toBeInViewport({ ratio: 1 });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole('main').getByText('Remedy: Refund')).toHaveCount(2);
  await link.click();
  await expect(page.getByRole('heading', { name: 'What to do' })).toBeInViewport();
});

test('a recall page puts what there is to compare first, and leaves no word of the notice out', async ({
  browser,
}) => {
  // Without JavaScript, as it is all in the page.
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto('http://127.0.0.1:4322/astro-baby-item-recalls/recalls/1/');
    const card = unitCheck(page);
    await expect(card.getByRole('listitem')).toHaveText([
      'Compare the model number on the crib label with AC-123 before use.',
      'Only cribs without a QC2026 sticker are included in this recall.',
      'Sold: Acme stores nationwide from May 2025 to June 2026 for about $200.',
    ]);
    // Bold is for the number to look for, so not for one that the recalled cribs do not have.
    await expect(card.getByText('AC-123', { exact: true })).toHaveCSS('font-weight', '700');
    await expect(card.getByText('QC2026')).toHaveCSS('font-weight', '400');

    await expect(card.getByRole('heading', { name: 'The rest of the description' })).toBeVisible();
    await expect(card.getByText('The crib is white and folds flat.')).toBeVisible();
    await expect(card.getByText('Not sure? Ask the company:')).toBeVisible();
    // Said once: neither the shops nor the description come again further down.
    const text = await page.getByRole('main').innerText();
    for (const words of ['Acme stores nationwide', 'white and folds flat', 'QC2026', 'L1001 L1002'])
      expect(text.split(words)).toHaveLength(2);

    await card.getByRole('link', { name: 'Go to the list' }).click();
    await expect(page.getByRole('heading', { name: 'The list in the notice' })).toBeInViewport();
    await card.getByRole('link', { name: 'See all 3 photos' }).click();
    const slider = page.getByRole('region', { name: 'Product photos' });
    await expect(slider).toBeInViewport();
    await card.getByRole('link', { name: 'See the photo of the label' }).click();
    await expect(slider.getByRole('img', { name: 'Label on the crib headboard' })).toBeInViewport({
      ratio: 0.9,
    });
  } finally {
    await context.close();
  }
});

test('the card leads to the photo of the label, and the slider agrees which one it is', async ({
  page,
}) => {
  await page.goto('recalls/1/');
  const slider = page.getByRole('region', { name: 'Product photos' });
  await unitCheck(page).getByRole('link', { name: 'See the photo of the label' }).click();
  await expect(slider.getByRole('img', { name: 'Label on the crib headboard' })).toBeInViewport({
    ratio: 0.9,
  });
  await expect(slider.getByText('Photo 2 of 3')).toBeVisible();
  // Next goes on from there.
  await slider.getByRole('button', { name: 'Next photo' }).click();
  await expect(slider.getByText('Photo 3 of 3')).toBeVisible();
  // The same link again, once the visitor has moved on.
  await unitCheck(page).getByRole('link', { name: 'See the photo of the label' }).click();
  await expect(slider.getByText('Photo 2 of 3')).toBeVisible();
});

test('a recall page says where the numbers are when the notice leaves them out', async ({
  page,
}) => {
  await page.goto('recalls/3/');
  await expect(unitCheck(page)).toContainText('the copy CPSC sends us leaves it out');
  // Once for the list, and once more as the company has closed, so it is not the one to ask.
  await expect(unitCheck(page)).toContainText('Not sure? Treat it as recalled, or check the');
  await expect(unitCheck(page)).not.toContainText('Ask the company');
  const official = unitCheck(page).getByRole('link', {
    name: 'official CPSC notice (opens in a new tab)',
  });
  await expect(official).toHaveCount(2);

  await page.goto('recalls/nhtsa-24c001000/');
  await expect(unitCheck(page).getByText('Acme Ride Safe', { exact: true })).toBeVisible();
  await expect(unitCheck(page)).toContainText('names this product but not its model numbers');
  await expect(unitCheck(page).getByRole('link', { name: "NHTSA's page" })).toBeVisible();
  await expect(unitCheck(page).getByRole('link', { name: '1-800-555-0142' })).toBeVisible();
});

test('a link that cannot be copied says so on the button', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('Not allowed'));
  });
  await page.goto('recalls/1/');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Could not copy' })).toBeVisible();
  await expect(page.getByText('Copy it from the address bar instead.')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

  /** Stands in for the phone's share sheet, which ends in the error named, if there is one. */
  const shareSheet = (page: Page, ends?: string) =>
    page.addInitScript(name => {
      const calls = { shared: [] as ShareData[], copied: [] as string[] };
      Object.assign(window, { calls });
      navigator.share = async data => {
        calls.shared.push(data!);
        if (name) throw new DOMException('', name);
      };
      navigator.clipboard.writeText = async text => void calls.copied.push(text);
    }, ends);
  const calls = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { calls: { shared: ShareData[]; copied: string[] } }).calls
    );

  test('a recall is shared with the share sheet, without a place on the page', async ({ page }) => {
    await shareSheet(page);
    await page.goto('recalls/1/');
    await page.getByRole('link', { name: 'Company contact details' }).click();
    await expect(page).toHaveURL(/#contact$/);
    await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Share' }).click();
    const { shared, copied } = await calls(page);
    expect(shared).toEqual([
      {
        title: expect.stringContaining('Acme recalls infant cribs'),
        url: expect.stringMatching(/\/recalls\/1\/$/),
      },
    ]);
    expect(copied).toEqual([]);
  });

  test('closing the share sheet is not a failure', async ({ page }) => {
    await shareSheet(page, 'AbortError');
    await page.goto('recalls/1/');
    const share = page.getByRole('button', { name: 'Share' });
    await share.click();
    await expect.poll(async () => (await calls(page)).shared.length).toBe(1);
    await expect(share).toHaveText('Share');
    expect((await calls(page)).copied).toEqual([]);
  });

  test('a share sheet that fails copies the link instead', async ({ page }) => {
    await shareSheet(page, 'NotAllowedError');
    await page.goto('recalls/1/');
    await page.getByRole('button', { name: 'Share' }).click();
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
    expect((await calls(page)).copied).toEqual([expect.stringMatching(/\/recalls\/1\/$/)]);
    await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  });

  /** Drags a finger across the middle of something, by a share of its width: -0.6 is to the left. */
  async function swipe(page: Page, target: Locator, across: number, fingers = 1) {
    const box = (await target.boundingBox())!;
    const y = box.y + box.height / 2;
    const start = box.x + box.width * (0.5 - across / 2);
    const at = (part: number) =>
      Array.from({ length: fingers }, (_, id) => ({
        id,
        x: start + box.width * across * part,
        y: y + id * 60,
      }));
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let step = 1; step <= 8; step++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: at(step / 8),
      });
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
  }

  test('a swipe steps through the full size photos, unless zoomed in', async ({ page }) => {
    await smallOriginals(page);
    await page.goto('recalls/1/');
    await page.getByRole('button', { name: 'View full size' }).click();
    const dialog = page.getByRole('dialog');
    const photo = dialog.getByRole('img');
    const shows = (n: number) => expect(photoCount(dialog, `Photo ${n} of 3`)).toBeVisible();
    await shows(1);
    // Nothing before the first.
    await swipe(page, photo, 0.6);
    await shows(1);
    await swipe(page, photo, -0.6);
    await shows(2);
    // The swipe is not also taken for a tap, which zooms in.
    await expect(dialog.getByRole('button', { name: 'Zoom in' })).toBeVisible();
    await swipe(page, photo, -0.6);
    await shows(3);
    await swipe(page, photo, 0.6);
    await shows(2);

    // Two fingers pinch, and a short slip is not a swipe.
    await swipe(page, photo, -0.6, 2);
    await swipe(page, photo, -0.05);
    await shows(2);

    // Zoomed in, a drag moves around the photo.
    await dialog.getByRole('button', { name: 'Zoom in' }).click();
    const zoomed = dialog.getByRole('group', { name: 'Zoomed photo' });
    const before = await zoomed.evaluate(box => box.scrollLeft);
    await swipe(page, zoomed, -0.6);
    await expect.poll(() => zoomed.evaluate(box => box.scrollLeft)).toBeGreaterThan(before);
    await shows(2);
  });

  test('the photo buttons share one line, and details sit beside their labels', async ({
    page,
  }) => {
    await page.goto('recalls/1/');
    const slider = page.getByRole('region', { name: 'Product photos' });
    const middle = async (item: Locator) => {
      const box = (await item.boundingBox())!;
      return box.y + box.height / 2;
    };
    for (const width of [320, 375, 390]) {
      await page.setViewportSize({ width, height: 664 });
      const line = await middle(slider.getByText('Photo 1 of 3'));
      for (const name of ['Previous photo', 'Next photo'])
        expect(await middle(slider.getByRole('button', { name }))).toBeCloseTo(line, 0);

      const label = (await page.getByRole('term').first().boundingBox())!;
      const answer = (await page.getByRole('definition').first().boundingBox())!;
      // At 320px, which is also 400% zoom on a computer, there is no room for both.
      if (width === 320) expect(answer.y).toBeGreaterThan(label.y);
      else expect(answer.y).toBe(label.y);
    }
  });
});

test('links that open a new tab say so and show it, in forced colors too', async ({ page }) => {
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

test('car seat recalls link the phone number in what to do', async ({ page }) => {
  await page.goto('recalls/nhtsa-24c001000/');
  const whatToDo = page.getByRole('region', { name: 'What to do' });
  await expect(whatToDo.getByRole('link', { name: '1-800-555-0142' })).toHaveAttribute(
    'href',
    'tel:18005550142'
  );
  // No stray spaces around the link.
  await expect(whatToDo.getByRole('paragraph')).toHaveText([
    'Remedy: Repair',
    /Owners may call Acme at 1-800-555-0142\.$/,
  ]);
  expect((await scan(page)).violations).toEqual([]);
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

test('a recall whose refund has ended says so on its page and wherever it is listed', async ({
  page,
}) => {
  await page.goto('recalls/2/');
  const whatToDo = page.getByRole('region', { name: 'What to do' });
  await expect(whatToDo.getByRole('paragraph').first()).toContainText('cannot give refunds.');
  await expect(
    whatToDo.getByRole('link', { name: 'CPSC warning 26-586, Jul 2, 2026' })
  ).toBeVisible();
  await expect(whatToDo.getByText('Remedy: Refund no longer available')).toBeVisible();
  // The old instructions stay, marked as old, but nothing sends anyone to a company that has closed.
  await expect(
    whatToDo.getByRole('heading', { name: 'What the recall notice said before that' })
  ).toBeVisible();
  await expect(whatToDo.getByText('contact Bobo for a full refund')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Company contact details' })).toHaveCount(0);
  await expect(unitCheck(page)).toContainText('Not sure? Treat it as recalled, or check the');
  await expect(unitCheck(page)).not.toContainText('Ask the company');
  // At the top as well, and bold, since what to do about it is further down.
  await expect(page.getByText('Refund no longer available', { exact: true })).toHaveCSS(
    'font-weight',
    '700'
  );

  for (const route of ['recalls/?q=Bobo', 'products/stroller/', 'my-gear/#gear=Bobo']) {
    await page.goto(route);
    await expect(
      page.getByRole('listitem').filter({ hasText: 'Remedy: Refund no longer available' }).first()
    ).toBeVisible();
  }
  // It is not among the recalls that still offer one.
  await page.goto('recalls/?remedy=refund');
  await expect(page.getByRole('status')).toHaveText('1 result.');
});

test("a recall shows what CPSC's own list says now, not what the API still does", async ({
  page,
}) => {
  await page.goto('recalls/3/');
  const whatToDo = page.getByRole('region', { name: 'What to do' });
  await expect(whatToDo.getByText('Remedy: None available · Dispose of it')).toBeVisible();
  await expect(whatToDo.getByText('The firm is no longer in business.')).toBeVisible();
  await expect(page.getByText('full refund')).toHaveCount(0);
  await expect(page.getByText('Target stores nationwide for about $70.')).toBeVisible();
  await expect(page.getByText('FidgetThings')).toHaveCount(0);
  // Nothing sends anyone to a company that has closed, though its details stay further down.
  await expect(page.getByRole('link', { name: 'Company contact details' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Contact the company' })).toBeVisible();

  await page.goto('recalls/?q=Cozy');
  const row = page.getByRole('listitem').filter({ hasText: 'Remedy: None available' });
  await expect(row).toHaveCount(1);
  await page.goto('recalls/?q=Cozy&remedy=refund');
  await expect(page.getByRole('status')).toHaveText('0 results for Cozy.');
});

test('photo slider moves between photos by button and keeps focus at the ends', async ({
  page,
}) => {
  await page.goto('recalls/1/');
  const slider = page.getByRole('region', { name: 'Product photos' });
  const counter = slider.getByText(/^Photo \d of 3$/);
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

const ORIGINAL = (n: number) => `https://www.cpsc.gov/fixture-${n}.jpg`;

test('recall pages draw the smaller copies, and full size opens the original', async ({ page }) => {
  const requested: string[] = [];
  let releaseFirst = () => {};
  const firstHeld = new Promise<void>(resolve => (releaseFirst = resolve));
  await page.route('https://www.cpsc.gov/**', async route => {
    requested.push(route.request().url());
    if (route.request().url() === ORIGINAL(1)) await firstHeld;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
    });
  });
  await page.goto('recalls/2/');
  const slides = page.getByRole('region', { name: 'Product photos' }).getByRole('img');
  await expect(slides).toHaveCount(2);
  for (const slide of await slides.all()) {
    await expect(slide).toHaveAttribute('src', /^\/astro-baby-item-recalls\/photos\/\w+\.webp$/);
  }
  // The strip's pictures are decoration inside named buttons, so they have no role of their own.
  const thumbs = page.getByRole('group', { name: 'Choose a photo' }).locator('img');
  await expect(thumbs).toHaveCount(2);
  for (const thumb of await thumbs.all()) {
    await expect(thumb).toHaveAttribute('src', /^\/astro-baby-item-recalls\/thumbs\/\w+\.webp$/);
  }
  expect(requested).toEqual([]);

  // The first original is slow: its copy shows meanwhile, and once the second photo has been
  // opened the first must not replace it.
  const dialog = page.getByRole('dialog');
  const enlarged = dialog.getByRole('img');
  const close = dialog.getByRole('button', { name: 'Close' });
  await page.getByRole('button', { name: 'View full size' }).click();
  await expect(enlarged).toHaveAttribute('src', /\/photos\/\w+\.webp$/);
  await close.click();
  // The viewer has a Next button of its own, there until it has finished closing.
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Next photo' }).click();
  await expect(page.getByText('Photo 2 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'View full size' }).click();
  await expect(enlarged).toHaveAttribute('src', ORIGINAL(2));
  const firstLoaded = page.waitForResponse(ORIGINAL(1));
  releaseFirst();
  await (await firstLoaded).finished();
  await page.waitForTimeout(200);
  await expect(enlarged).toHaveAttribute('src', ORIGINAL(2));
});

/** Answers for CPSC's originals with a small picture, as many of them are: 390 by 260. */
async function smallOriginals(page: Page) {
  await page.route('https://www.cpsc.gov/**', route =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="260"><rect width="390" height="260" fill="teal"/></svg>',
    })
  );
}

/**
 * The count under the photo in the viewer. The last of two when the photo has no caption: it is then
 * also announced in just these words, a moment later.
 */
const photoCount = (dialog: Locator, text: string) =>
  dialog.getByText(text, { exact: true }).last();

/** The width a photo is drawn at, without the empty space object-fit leaves around it. */
const drawnWidth = (photo: Locator) =>
  photo.evaluate((img: HTMLImageElement) => {
    const { clientWidth, clientHeight, naturalWidth, naturalHeight } = img;
    return naturalWidth * Math.min(clientWidth / naturalWidth, clientHeight / naturalHeight);
  });

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`full size is larger than the page draws it, and zooms further: ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await smallOriginals(page);
    await page.goto('recalls/2/');
    const onPage = await drawnWidth(
      page.getByRole('region', { name: 'Product photos' }).getByRole('img').first()
    );
    await page.getByRole('button', { name: 'View full size' }).click();
    const dialog = page.getByRole('dialog', { name: 'Full size product photo' });
    const enlarged = dialog.getByRole('img');
    await expect(enlarged).toHaveAttribute('src', ORIGINAL(1));
    await expect.poll(() => drawnWidth(enlarged)).toBeGreaterThan(onPage);
    const fitted = await drawnWidth(enlarged);
    expect((await scan(page)).violations).toEqual([]);

    // All from the keyboard: zoom, scroll the photo, and zoom back out.
    const zoomed = dialog.getByRole('group', { name: 'Zoomed photo' });
    await expect(zoomed).toHaveCount(0);
    await page.getByRole('button', { name: 'Zoom in' }).focus();
    await page.keyboard.press('Enter');
    const zoomOut = page.getByRole('button', { name: 'Zoom out' });
    await expect(zoomOut).toBeFocused();
    expect(await drawnWidth(enlarged)).toBeGreaterThanOrEqual(fitted * 1.9);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(zoomed).toBeFocused();
    const before = await zoomed.evaluate(box => box.scrollLeft);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => zoomed.evaluate(box => box.scrollLeft)).toBeGreaterThan(before);
    expect((await scan(page)).violations).toEqual([]);
    await zoomOut.press('Enter');
    expect(await drawnWidth(enlarged)).toBeCloseTo(fitted, 0);
    await expect(zoomed).toHaveCount(0);

    // At 400% zoom everything still fits across, and the controls can be reached.
    await page.setViewportSize({ width: 320, height: 256 });
    expect(
      await page.locator('.modal-box').evaluate(box => box.scrollWidth <= box.clientWidth)
    ).toBe(true);
    await dialog.getByRole('button', { name: 'Next photo' }).click();
    await expect(photoCount(dialog, 'Photo 2 of 2')).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);
  });
}

test('pressing a spot on the full size photo zooms in on it', async ({ page }) => {
  await smallOriginals(page);
  await page.goto('recalls/2/');
  await page.getByRole('button', { name: 'View full size' }).click();
  const enlarged = page.getByRole('dialog').getByRole('img');
  await expect(enlarged).toHaveAttribute('src', ORIGINAL(1));
  const box = (await enlarged.boundingBox())!;
  await enlarged.click({ position: { x: box.width - 2, y: box.height - 2 } });
  await expect(page.getByRole('button', { name: 'Zoom out' })).toBeVisible();
  // The bottom right corner was pressed, so the photo is scrolled all the way there.
  const left = await page
    .getByRole('group', { name: 'Zoomed photo' })
    .evaluate(stage => [
      stage.scrollWidth - stage.clientWidth - stage.scrollLeft,
      stage.scrollHeight - stage.clientHeight - stage.scrollTop,
      stage.scrollLeft,
    ]);
  expect(left[0]).toBeLessThanOrEqual(1);
  expect(left[1]).toBeLessThanOrEqual(1);
  expect(left[2]).toBeGreaterThan(100);
  await enlarged.click();
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
});

test('full size steps through the photos and closes on the one last viewed', async ({ page }) => {
  await smallOriginals(page);
  await page.goto('recalls/1/');
  const open = page.getByRole('button', { name: 'View full size' });
  await open.click();
  const dialog = page.getByRole('dialog');
  const next = dialog.getByRole('button', { name: 'Next photo' });
  await expect(photoCount(dialog, 'Photo 1 of 3')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Previous photo' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(photoCount(dialog, 'Photo 2 of 3')).toBeVisible();
  await expect(dialog.getByText(/^Label on the crib headboard/)).toBeVisible();
  // Each photo starts whole, so nobody lands in the corner of one they have not seen.
  await expect(dialog.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(photoCount(dialog, 'Photo 3 of 3')).toBeVisible();
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(photoCount(dialog, 'Photo 3 of 3')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Photo 3 of 3').filter({ visible: true })).toHaveCount(1);
  await expect(open).toBeFocused();
});

test('the photo viewer has one Close button and reads each caption once', async ({ page }) => {
  await smallOriginals(page);
  await page.goto('recalls/1/');
  await page.getByRole('button', { name: 'View full size' }).click();
  const dialog = page.getByRole('dialog');
  const caption = 'Front view of the recalled crib';
  await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(1);
  await expect(dialog.getByText(caption)).toBeVisible();
  await expect(dialog.getByRole('img')).toHaveAccessibleName('Full size photo');
  expect((await scan(page)).violations).toEqual([]);

  // A photo CPSC gave no caption has only its alt text to say what it is.
  const next = dialog.getByRole('button', { name: 'Next photo' });
  await next.click();
  await next.click();
  await expect(dialog.getByRole('img')).toHaveAccessibleName(/photo 3$/);

  // Next is the last stop: Tab must not go on to the backdrop's hidden button.
  await expect(next).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.locator('.modal-backdrop button')).not.toBeFocused();

  // A click beside the viewer still closes it.
  await page.mouse.click(2, 2);
  await expect(dialog).toBeHidden();
});

test('the photo viewer announces a new photo in one message, and nothing on opening', async ({
  page,
}) => {
  await smallOriginals(page);
  await page.goto('recalls/1/');
  const dialog = page.locator('dialog');
  type Change = { live: boolean; text: string; at: number };
  // When each text changed. Orca drops a change within 0.1 s of another one.
  await dialog.evaluate(viewer => {
    const changes: Change[] = [];
    Object.assign(window, { changes });
    new MutationObserver(records => {
      for (const { target } of records) {
        const live = (target as Element).closest('[aria-live]') !== null;
        // Not Date.now(), which stands still here. An event is stamped with the browser's own clock.
        const at = new Event('now').timeStamp;
        if (target.textContent) changes.push({ live, text: target.textContent, at });
      }
    }).observe(viewer, { childList: true, subtree: true });
  });
  const changes = () => page.evaluate(() => (window as unknown as { changes: Change[] }).changes);
  await page.getByRole('button', { name: 'View full size' }).click();
  // Longer than an announcement waits.
  await page.waitForTimeout(500);
  expect((await changes()).filter(({ live }) => live)).toEqual([]);

  await dialog.getByRole('button', { name: 'Next photo' }).click();
  await expect.poll(async () => (await changes()).filter(({ live }) => live).length).toBe(1);
  const all = await changes();
  const heard = all.find(({ live }) => live)!;
  expect(heard.text).toBe('Photo 2 of 3. Label on the crib headboard showing the model number');
  const shown = all.filter(({ live }) => !live).at(-1)!;
  expect(heard.at - shown.at).toBeGreaterThan(100);
  // Gone again, so reading through the viewer finds the caption once.
  await expect(dialog.locator('[aria-live]')).toBeEmpty();
});

test('quick presses on Next each move one photo', async ({ page }) => {
  await page.goto('recalls/1/');
  await page.getByRole('button', { name: 'Next photo' }).evaluate((next: HTMLButtonElement) => {
    next.click();
    next.click();
  });
  await expect(page.getByText('Photo 3 of 3').filter({ visible: true })).toHaveCount(1);
});

test('full size keeps the copy when the original cannot be loaded', async ({ page }) => {
  await page.route('https://www.cpsc.gov/**', route => route.abort());
  await page.goto('recalls/2/');
  const failed = page.waitForEvent('requestfailed');
  await page.getByRole('button', { name: 'View full size' }).click();
  await failed;
  await expect(page.getByRole('dialog').getByRole('img')).toHaveAttribute(
    'src',
    /\/photos\/\w+\.webp$/
  );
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
    // The page draws smaller copies, so the originals need links of their own.
    await page.goto('http://127.0.0.1:4322/astro-baby-item-recalls/recalls/2/');
    for (const n of [1, 2]) {
      await expect(page.getByRole('link', { name: `photo ${n}` })).toHaveAttribute(
        'href',
        ORIGINAL(n)
      );
    }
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
    // Hidden from assistive technology, so it has no role; counted because "hidden" is also true
    // of something that is not there.
    const skeleton = page.locator('.search-skeleton');
    await expect(skeleton).toHaveCount(1);
    await expect(skeleton).toBeHidden();
    // By role, as getByText does not look inside <noscript>.
    const notice = page
      .getByRole('paragraph')
      .filter({ hasText: 'Searching requires JavaScript.' });
    await expect(notice).toBeVisible();
    // The fixture build pages at one recall, so only the newest is in the page.
    await expect(notice).toContainText('The newest 1 of 4 recalls');
    await expect(page.getByRole('heading', { name: 'Latest recalls' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('heading', { level: 3 })).toHaveCount(1);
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

test('a search for food or formula says the FDA handles those recalls', async ({ page }) => {
  await page.goto('recalls/?q=formula');
  const notice = page.getByText('Baby food and formula recalls are not on this site.');
  await expect(notice).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
  await page.getByRole('searchbox').fill('crib');
  await expect(notice).toHaveCount(0);

  await page.getByRole('searchbox').fill('breast pump');
  await expect(
    page.getByText('Most recalls of medicine, skin products and breast pumps are not on this site.')
  ).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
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

test.describe('my gear', () => {
  const CRIB = '#gear=Acme%7Ccrib%7CAC-123';

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime('2026-10-05T12:00:00');
  });

  test('adding an item checks it, and a colour or year does not hide the match', async ({
    page,
  }) => {
    await page.goto('my-gear/');
    await page.getByLabel('Brand').fill('Acme');
    await page.getByLabel('Product').fill('white crib');
    await page.getByLabel('Model').fill('AC123 2024');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('1 of 1 item may match a recall.');
    await expect(page.getByText('Brand and model match')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Acme Convertible Crib' })).toBeVisible();
    await expect(page.getByText('New', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Brand')).toBeFocused();
    expect((await scan(page)).violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    expect((await scan(page)).violations).toEqual([]);

    await page.getByRole('button', { name: 'Remove Acme' }).click();
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(page).toHaveURL(/my-gear\/$/);
    await expect(page.getByLabel('Brand')).toBeFocused();
  });

  test('an added item is announced clear of the address changing', async ({ page }) => {
    await page.goto('my-gear/');
    const status = page.getByRole('status');
    const add = async (brand: string) => {
      await page.getByLabel('Brand').fill(brand);
      await page.keyboard.press('Enter');
    };
    await add('Acme');
    await expect(status).toContainText('Added Acme. 1 of 1 item');
    // Orca drops a change that comes within 0.1 s of the address bar's.
    await status.evaluate(region => {
      const times = { address: 0, heard: [] as { text: string; at: number }[] };
      Object.assign(window, { times });
      const replace = history.replaceState.bind(history);
      history.replaceState = (...args) => {
        times.address = performance.now();
        replace(...args);
      };
      new MutationObserver(() =>
        times.heard.push({ text: region.textContent!, at: performance.now() })
      ).observe(region, { childList: true, characterData: true, subtree: true });
    });
    await add('Bobo');
    await expect(status).toHaveText(/^Added Bobo\. 2 of 2 items may match a recall\./);
    const { address, heard } = await page.evaluate(
      () =>
        (
          window as unknown as {
            times: { address: number; heard: { text: string; at: number }[] };
          }
        ).times
    );
    expect(heard).toHaveLength(1);
    expect(address).toBeGreaterThan(0);
    expect(heard[0].at - address).toBeGreaterThan(200);
  });

  test('a list opens from its link alone, and the skip link does not lose it', async ({ page }) => {
    await page.goto('my-gear/');
    await page.evaluate(() => localStorage.clear());
    await page.goto(`my-gear/${CRIB}`);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Acme AC-123 crib' })).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(/#gear=Acme/);
  });

  test('marks new only what is dated since the last visit', async ({ page }) => {
    await page.goto(`my-gear/${CRIB}&gear=Bobo`);
    await expect(page.getByText('New', { exact: true })).toHaveCount(2);
    await page.evaluate(() =>
      localStorage.setItem('my-gear:visits', '{"current":"2026-09-20","previous":null}')
    );
    // The crib is dated 1 October and the stroller 1 September. Twice, as a reload is no new visit.
    for (let i = 0; i < 2; i++) {
      await page.reload();
      await expect(page.getByRole('status')).toContainText('1 recall marked new.');
      await expect(page.getByText('New', { exact: true })).toHaveCount(1);
    }
  });

  test("someone else's link does not overwrite the saved list", async ({ page }) => {
    await page.goto(`my-gear/${CRIB}`);
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Acme AC-123 crib');
    await page.goto('about/');
    await page.goto('my-gear/#gear=Bobo');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Bobo');
    await expect(page.getByRole('region', { name: 'Shared list' })).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);
    await page.getByRole('button', { name: 'Open my saved list' }).click();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Acme AC-123 crib');
    await page.goto('about/');
    await page.goto('my-gear/');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Acme AC-123 crib');
  });

  test('a list that could not be checked can be tried again', async ({ page }) => {
    const unblock = await blockIndex(page);
    await page.goto(`my-gear/${CRIB}`);
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Your items could not be checked');
    expect((await scan(page)).violations).toEqual([]);

    // Failing again keeps the button and its focus.
    const retry = alert.getByRole('button', { name: 'Try again' });
    await retry.focus();
    const failedAgain = page.waitForEvent('requestfailed');
    await page.keyboard.press('Enter');
    await failedAgain;
    await expect(retry).toBeFocused();

    unblock();
    await page.keyboard.press('Enter');
    await expect(alert).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your list (1)' })).toBeFocused();
    await expect(page.getByRole('status')).toContainText('1 of 1 item may match a recall.');
  });

  test('finding nothing is never worded as safe', async ({ page }) => {
    await page.goto('my-gear/#gear=Acme%7Cstroller%7C&gear=Nobody');
    await expect(page.getByRole('status')).toContainText('No matches found for these searches.');
    await expect(page.getByRole('link', { name: '2 other recalls mentioning Acme' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'what this site covers' })).toHaveCount(2);
    await expect(page.getByText(`No matches in ${COVERAGE}.`)).toHaveCount(2);
    await expect(warningsLink(page)).toHaveCount(2);
  });
});

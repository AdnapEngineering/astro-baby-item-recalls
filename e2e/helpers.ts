import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Locator, type Page } from '@playwright/test';

export { expect };

/**
 * Playwright's test, on the day of the fixture's last update. By a later one every page says that its
 * data is old. Only the date stands still: timers run as they do for visitors.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime('2026-10-02T18:00:00Z');
    await use(page);
  },
});

const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

export const themes = ['autumn', 'autumn-dark'] as const;

/** Shows the page in a theme, or the visitor's own if null. Skips the fades, so colours can be read
 * at once. */
export const setTheme = (page: Page, theme: (typeof themes)[number] | null) =>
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
export async function scan(page: Page) {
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

/** The contrast of one of an element's colours with what is behind that: the element's own background, or
 * for something drawn outside it, the background around it. */
const contrastOf = (
  locator: Locator,
  {
    property = 'color',
    pseudo,
    outside = false,
  }: { property?: string; pseudo?: string; outside?: boolean }
) =>
  locator.evaluate(
    (element, { property, pseudo, outside }) => {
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
      for (let box = outside ? element.parentElement : element; box; box = box.parentElement)
        surfaces.unshift(getComputedStyle(box).backgroundColor);
      const behind = luminance(...surfaces);
      const front = luminance(
        ...surfaces,
        getComputedStyle(element, pseudo).getPropertyValue(property)
      );
      return (Math.max(behind, front) + 0.05) / (Math.min(behind, front) + 0.05);
    },
    { property, pseudo, outside }
  );

/** The contrast of an element's text, or its placeholder's, with what is behind it. */
export const contrast = (locator: Locator, pseudo?: string) => contrastOf(locator, { pseudo });

/** The outline of the element with the focus: its width, 0 if there is none, and its contrast with
 * the page around the element. */
export const focusRing = async (locator: Locator) => ({
  ...(await locator.evaluate(element => {
    const { outlineStyle, outlineWidth } = getComputedStyle(element);
    return {
      control: element.outerHTML.slice(0, 120),
      width: outlineStyle === 'none' ? 0 : parseFloat(outlineWidth),
    };
  })),
  contrast: await contrastOf(locator, { property: 'outline-color', outside: true }),
});

// The fixture's other CPSC recall is of January 2024, too long before to count as covered.
export const COVERAGE =
  'CPSC recalls since September 2026 and car seat recalls since 2021, as of Sep 30, 2026';

/** The way to CPSC's safety warnings, which this site does not have. */
export const warningsLink = (page: Page) =>
  page.getByRole('main').getByRole('link', { name: "CPSC's safety warnings" });

/** The header's links, apart from the logo. */
export const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'Main' });

/** Fails the search index until the returned function is called. */
export async function blockIndex(page: Page) {
  let blocked = true;
  await page.route('**/search-index.*.json', route => (blocked ? route.abort() : route.continue()));
  return () => (blocked = false);
}

export const ORIGINAL = (n: number) => `https://www.cpsc.gov/fixture-${n}.jpg`;

/** Answers for CPSC's originals with a small picture, as many of them are: 390 by 260. */
export async function smallOriginals(page: Page) {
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
export const photoCount = (dialog: Locator, text: string) =>
  dialog.getByText(text, { exact: true }).last();

/** The search field, by the label that screen readers read out. The same on every page that has one. */
export const searchBox = (page: Page) =>
  page.getByRole('searchbox', { name: 'Search by product, brand, or store', exact: true });

/** Opens a page and waits for its form, where that appears only once its script has run. */
export async function open(page: Page, route: string) {
  await page.goto(route);
  if (route === 'recalls/') await expect(searchBox(page)).toBeVisible();
  if (route === 'my-gear/')
    await expect(page.getByRole('textbox', { name: 'Brand' })).toBeVisible();
}

/** Makes the browser refuse localStorage, as some do in private windows or by a setting. */
export const blockStorage = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });

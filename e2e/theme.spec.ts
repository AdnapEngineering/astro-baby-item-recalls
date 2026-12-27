import type { Page } from '@playwright/test';
import { expect, mainMenu, ORIGINAL, setTheme, smallOriginals, test } from './helpers';

test.describe('theme menu', () => {
  const menu = (page: Page) => page.getByRole('combobox', { name: 'Theme' });
  const isDark = (page: Page) =>
    page.evaluate(() => getComputedStyle(document.documentElement).colorScheme === 'dark');

  test('follows the device until a theme is picked, and again after Auto @webkit', async ({
    page,
  }) => {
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

  test.describe(() => {
    test.use({ javaScriptEnabled: false, colorScheme: 'dark' });

    test('without JavaScript the page follows the device and has no menu', async ({ page }) => {
      await page.goto('');
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
      await expect(page.getByRole('combobox')).toHaveCount(0);
    });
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

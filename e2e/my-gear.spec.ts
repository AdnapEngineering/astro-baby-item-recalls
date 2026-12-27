import { blockIndex, blockStorage, COVERAGE, expect, scan, test, warningsLink } from './helpers';

test.describe('my gear', () => {
  const CRIB = '#gear=Acme%7Ccrib%7CAC-123';

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime('2026-10-05T12:00:00');
  });

  test('adding an item checks it, and a colour or year does not hide the match', async ({
    page,
  }) => {
    await page.goto('my-gear/');
    await page.getByRole('textbox', { name: 'Brand' }).fill('Acme');
    await page.getByRole('textbox', { name: 'Product' }).fill('white crib');
    await page.getByRole('textbox', { name: 'Model' }).fill('AC123 2024');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('1 of 1 item may match a recall.');
    // Under the item's own heading, so that a screen reader can go from one kind of match to the next.
    await expect(
      page.getByRole('heading', { name: 'Brand and model match', level: 4 })
    ).toBeVisible();
    await expect(
      page
        .getByRole('list', { name: 'Brand and model match' })
        .getByRole('heading', { level: 5 })
        .getByRole('link', { name: 'Acme Convertible Crib' })
    ).toBeVisible();
    await expect(page.getByText('New', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Brand' })).toBeFocused();
    expect((await scan(page)).violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    expect((await scan(page)).violations).toEqual([]);

    await page.getByRole('button', { name: 'Remove Acme' }).click();
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(page).toHaveURL(/my-gear\/$/);
    await expect(page.getByRole('textbox', { name: 'Brand' })).toBeFocused();
  });

  test('an added item is announced clear of the address changing @webkit', async ({ page }) => {
    await page.goto('my-gear/');
    const status = page.getByRole('status');
    const add = async (brand: string) => {
      await page.getByRole('textbox', { name: 'Brand' }).fill(brand);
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

  test("a shared list can be kept instead of one's own", async ({ page }) => {
    await page.goto(`my-gear/${CRIB}`);
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Acme AC-123 crib');
    await page.goto('about/');
    await page.goto('my-gear/#gear=Bobo');
    await page.getByRole('button', { name: 'Save this list here' }).click();
    await expect(page.getByRole('region', { name: 'Shared list' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your list (1)' })).toBeFocused();
    await expect(page.getByRole('status')).toContainText('now the one saved on this device');
    await page.goto('about/');
    await page.goto('my-gear/');
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Bobo');
  });

  test('the link to the list can be copied, and says so when it cannot', async ({ page }) => {
    await page.addInitScript(() => {
      const copied: string[] = [];
      Object.assign(window, { copied });
      navigator.clipboard.writeText = async text => {
        if (copied.push(text) > 1) throw new Error('Not allowed');
      };
    });
    await page.goto(`my-gear/${CRIB}`);
    const copy = page.getByRole('button', { name: 'Copy link to this list' });
    await copy.click();
    await expect(page.getByRole('status')).toContainText('Link copied.');
    expect(
      (await page.evaluate(() => (window as unknown as { copied: string[] }).copied))[0]
    ).toMatch(/\/my-gear\/#gear=Acme%7Ccrib%7CAC-123$/);
    await copy.click();
    await expect(page.getByRole('status')).toContainText('Could not copy the link.');
  });

  test('an item is not added twice, nor to a full list, and what was typed stays', async ({
    page,
  }) => {
    const brand = page.getByRole('textbox', { name: 'Brand' });
    await page.goto('my-gear/#gear=Bobo');
    await expect(page.getByRole('heading', { name: 'Your list (1)' })).toBeVisible();
    await brand.fill('bobo');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('bobo is already on your list.');
    await expect(page.getByRole('heading', { name: 'Your list (1)' })).toBeVisible();
    await expect(brand).toHaveValue('bobo');

    const full = Array.from({ length: 50 }, (_, i) => `gear=Brand${i}`).join('&');
    await page.goto('about/');
    await page.goto(`my-gear/#${full}`);
    await expect(page.getByRole('heading', { name: 'Your list (50)' })).toBeVisible();
    await brand.fill('Acme');
    await page.getByRole('button', { name: 'Add item' }).click();
    await expect(page.getByRole('status')).toContainText('A list holds up to 50 items.');
    await expect(page.getByRole('heading', { name: 'Your list (50)' })).toBeVisible();
    await expect(brand).toHaveValue('Acme');
    await expect(brand).toBeFocused();
  });

  test('removing one of several items moves the focus to the list and says what went', async ({
    page,
  }) => {
    await page.goto(`my-gear/${CRIB}&gear=Bobo`);
    await page.getByRole('button', { name: 'Remove Acme AC-123 crib' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Your list (1)' })).toBeFocused();
    await expect(page.getByRole('status')).toContainText('Removed Acme AC-123 crib. 1 of 1 item');
    await expect(page).toHaveURL(/#gear=Bobo%7C%7C$/);
  });

  test('many matches show three first, and Show all moves the focus to the fourth', async ({
    page,
  }) => {
    // The fixture has one crib, so the index is answered with four more like it.
    await page.route('**/search-index.*.json', async route => {
      const response = await route.fetch();
      const entries = await response.json();
      const crib = entries.find((entry: { slug: string }) => entry.slug === '1');
      const more = [101, 102, 103, 104].map(id => ({
        ...crib,
        recallId: id,
        slug: String(id),
        heading: { text: `Acme Crib ${id}`, more: 0 },
      }));
      await route.fulfill({ response, json: [...entries, ...more] });
    });
    await page.goto('my-gear/#gear=Acme%7Ccrib%7C');
    const recalls = page.getByRole('list', { name: 'Possible match' }).getByRole('listitem');
    await expect(recalls).toHaveCount(3);
    const all = page.getByRole('button', { name: 'Show all 5 under possible match' });
    await all.focus();
    await page.keyboard.press('Enter');
    await expect(recalls).toHaveCount(5);
    await expect(all).toHaveCount(0);
    await expect(recalls.nth(3).getByRole('link')).toBeFocused();
  });

  test('works when the browser blocks storage', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    await blockStorage(page);
    await page.goto('my-gear/');
    await page.getByRole('textbox', { name: 'Brand' }).fill('Bobo');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText('Added Bobo. 1 of 1 item may match');
    // The address holds the list, so it is still there after a reload.
    await page.reload();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText('Bobo');
    expect(errors).toEqual([]);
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

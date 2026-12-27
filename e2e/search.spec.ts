import type { Page } from '@playwright/test';
import { blockIndex, COVERAGE, expect, scan, searchBox, test, warningsLink } from './helpers';

test('search is keyboard operable and announces results without moving focus @webkit', async ({
  page,
}) => {
  await page.goto('recalls/?q=AC-123');
  const search = searchBox(page);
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
  await expect(searchBox(page)).toBeEnabled();
  await status.evaluate(region => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    new MutationObserver(() => heard.push(region.textContent!)).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await searchBox(page).pressSequentially('no-such-product', { delay: 80 });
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
  const search = searchBox(page);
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

test('search shows the first page and reveals more on request, moving focus to the new rows @webkit', async ({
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

test('on a phone the filters fold away, so results start on the first screen @webkit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('recalls/?q=AC-123');
  await expect(page.getByRole('status')).toHaveText('1 result for AC-123.');
  const result = page.getByRole('link', { name: 'Acme Convertible Crib' });
  expect((await result.boundingBox())!.y).toBeLessThan(600);
  await expect(filterFields(page)).toHaveCount(0);

  // At the reflow width, from the keyboard.
  await page.setViewportSize({ width: 320, height: 800 });
  await searchBox(page).focus();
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
  await searchBox(page).fill('acme');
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
  await expect(searchBox(page)).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('1 result for AC123.');
  await remedy.selectOption('Refund');
  await page.getByRole('combobox', { name: 'Hazard' }).selectOption('fall');
  await page.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(page).toHaveURL(/\/recalls\/\?q=AC123$/);
  await expect(page.getByRole('status')).toHaveText('1 result for AC123.');
});

test('filters in the address that do not exist are left out', async ({ page }) => {
  await page.goto('recalls/?hazard=zzz&type=zzz&remedy=zzz');
  // There once the search has run, and only if it found more than one: what the page says before then
  // is the same.
  await expect(page.getByRole('button', { name: 'Show 1 more' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('4 recalls, newest first.');
  for (const name of ['Product type', 'Hazard', 'Remedy'])
    await expect(page.getByRole('combobox', { name })).toHaveValue('');
  await expect(page.getByRole('group', { name: 'Active filters' })).toHaveCount(0);
});

test('a remedy in the address matches whatever its case', async ({ page }) => {
  await page.goto('recalls/?remedy=Refund');
  await expect(page.getByRole('combobox', { name: 'Remedy' })).toHaveValue('Refund');
  await expect(page.getByRole('status')).toHaveText('1 result.');
});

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
  await expect(searchBox(page)).toBeDisabled();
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
  await expect(searchBox(page)).toBeFocused();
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
  await expect(searchBox(page)).toBeEnabled();
  expect((await scan(page)).violations).toEqual([]);

  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: '1 result for “Bobo”' })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(searchBox(page)).toBeFocused();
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
  await expect(searchBox(page)).toBeDisabled();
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
  await expect(searchBox(page)).toBeFocused();
  await expect(chips.getByRole('button', { name: 'Clear all filters' })).toHaveCount(0);

  // The words searched for are not one of them.
  await expect(chips).toHaveCount(0);

  await searchBox(page).fill('no-such-product');
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('status')).toHaveText('4 recalls, newest first.');
  await expect(searchBox(page)).toBeFocused();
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
  await expect(searchBox(page)).toBeFocused();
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
  await searchBox(page).fill('acme bassinet');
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
  await expect(searchBox(page)).toHaveValue('Bobbo');
  await expect(page).toHaveURL(/\?q=Bobbo$/);

  await searchBox(page).fill('acme xyz-9000');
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
  const box = searchBox(page);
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

  // Without a filter the newest recalls show straight away. The observer sees them too, so it would
  // have seen them above.
  await page.goto('recalls/');
  await expect(newest).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { seen: Record<string, unknown> }).seen)
  ).toMatchObject({ newestShown: true });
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

test.describe(() => {
  test.use({ javaScriptEnabled: false });

  test('without JavaScript the newest recalls remain readable and no nonfunctional filters appear', async ({
    page,
  }) => {
    await page.goto('recalls/');
    await expect(searchBox(page)).toBeHidden();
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
  });
});

test('a search for food or formula says the FDA handles those recalls', async ({ page }) => {
  await page.goto('recalls/?q=formula');
  const notice = page.getByText('Baby food and formula recalls are not on this site.');
  await expect(notice).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
  await searchBox(page).fill('crib');
  await expect(notice).toHaveCount(0);

  await searchBox(page).fill('breast pump');
  await expect(
    page.getByText('Most recalls of medicine, skin products and breast pumps are not on this site.')
  ).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);
});

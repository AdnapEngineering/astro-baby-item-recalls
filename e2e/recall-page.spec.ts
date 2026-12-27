import type { Locator, Page } from '@playwright/test';
import { expect, scan, test } from './helpers';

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

test.describe(() => {
  // On a phone, where the photos are further down than the card.
  test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

  test('a recall page puts what there is to compare first, and leaves no word of the notice out', async ({
    page,
  }) => {
    // Without JavaScript, as it is all in the page.
    await page.goto('recalls/1/');
    const card = unitCheck(page);
    // The picked sentences run on as one paragraph, spaced as in the notice.
    for (const words of [
      'Compare the model number on the crib label with AC-123 before use. Only cribs without a QC2026 sticker are included in this recall.',
      'Sold: Acme stores nationwide from May 2025 to June 2026 for about $200.',
    ])
      await expect(card.getByRole('paragraph').getByText(words, { exact: true })).toBeVisible();
    await expect(card.getByRole('list')).toHaveCount(0);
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
  });
});

test('the card leads to the photo of the label, and the slider agrees which one it is @webkit', async ({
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

test('on a wide screen the photos stand beside the card, and the label shows without a jump', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('recalls/1/');
  const slider = page.getByRole('region', { name: 'Product photos' });
  const card = unitCheck(page);
  // All of it is on the first screen, down to the small photos, so the card needs none of its own.
  await expect(slider).toBeInViewport({ ratio: 1 });
  await expect(card.getByRole('link', { name: 'See all 3 photos' })).toBeHidden();
  const [photos, text] = [(await slider.boundingBox())!, (await card.boundingBox())!];
  expect(photos.x).toBeGreaterThan(text.x + text.width);

  const label = card.getByRole('link', { name: 'See the photo of the label' });
  await label.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  await label.click();
  await expect(slider.getByText('Photo 2 of 3')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);

  // They stay beside the text, and the hazard is read before them on a phone.
  await page.getByRole('heading', { name: 'Hazard' }).scrollIntoViewIfNeeded();
  await expect(slider).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  const top = async (box: Locator) => (await box.boundingBox())!.y;
  expect(await top(page.getByRole('heading', { name: 'Hazard' }))).toBeLessThan(await top(slider));
  expect(await top(page.getByRole('heading', { name: 'Details' }))).toBeGreaterThan(
    await top(slider)
  );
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

test('on a computer Copy link copies the address and says so', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async copied => void Object.assign(window, { copied });
  });
  await page.goto('recalls/1/');
  await page.getByRole('link', { name: 'Company contact details' }).click();
  await expect(page).toHaveURL(/#contact$/);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  await expect(page.getByText('Recall link copied to clipboard.')).toBeAttached();
  // Without the place on the page.
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toMatch(
    /\/recalls\/1\/$/
  );
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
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

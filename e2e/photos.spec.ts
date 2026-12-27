import type { Locator, Page } from '@playwright/test';
import { expect, ORIGINAL, photoCount, scan, smallOriginals, test } from './helpers';

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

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

test('photo slider moves between photos by button and keeps focus at the ends @webkit', async ({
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

test('a small photo in the strip leads to that photo, and is marked as the current one', async ({
  page,
}) => {
  await page.goto('recalls/1/');
  const slider = page.getByRole('region', { name: 'Product photos' });
  const strip = slider.getByRole('group', { name: 'Choose a photo' });
  const current = strip.getByRole('button').and(page.locator('[aria-current="true"]'));
  await expect(current).toHaveAccessibleName('Show photo 1 of 3');
  const third = strip.getByRole('button', { name: 'Show photo 3 of 3' });
  await third.focus();
  await page.keyboard.press('Enter');
  await expect(slider.getByText('Photo 3 of 3')).toBeVisible();
  await expect(current).toHaveAccessibleName('Show photo 3 of 3');
  await expect(slider.getByRole('img', { name: /photo 3$/ })).toBeInViewport();
  await expect(third).toBeFocused();
  // Previous counts from there.
  await slider.getByRole('button', { name: 'Previous photo' }).click();
  await expect(current).toHaveAccessibleName('Show photo 2 of 3');
});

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

test('full size steps through the photos and closes on the one last viewed @webkit', async ({
  page,
}) => {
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
  // Closed at first, when it is hidden from everyone.
  const dialog = page.getByRole('dialog', { includeHidden: true });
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

test('Next, Next and Previous in quick succession end on the second photo', async ({ page }) => {
  await page.goto('recalls/1/');
  const slider = page.getByRole('region', { name: 'Product photos' });
  await expect(slider.getByRole('button', { name: 'Next photo' })).toBeVisible();
  // The second press comes as the first photo arrives, which may be before or after the browser says
  // that its scrolling has ended, so it is tried a few times. The third comes halfway to the last.
  const ends = await slider.evaluate(async region => {
    const find = (part: string) => region.querySelector<HTMLElement>(`[data-${part}]`)!;
    const [track, next, previous] = [find('track'), find('next'), find('prev')];
    const passes = (part: number) =>
      new Promise<void>(resolve => {
        // Looks between frames as well, when a real press can come too.
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () =>
          track.scrollLeft >= track.clientWidth * part - 1 ? resolve() : port2.postMessage(0);
        port2.postMessage(0);
      });
    const ends = [];
    for (let i = 0; i < 8; i++) {
      next.click();
      await passes(1);
      next.click();
      await passes(1.6);
      previous.click();
      await new Promise(resolve => setTimeout(resolve, 900));
      ends.push(find('counter').textContent);
      find('thumb="0"').click();
      await new Promise(resolve => setTimeout(resolve, 900));
    }
    return ends;
  });
  expect(ends).toEqual(Array(8).fill('Photo 2 of 3'));
});

test('a press on Next counts even when the page freezes for a moment on the way', async ({
  page,
}) => {
  await page.goto('recalls/1/');
  const next = page.getByRole('button', { name: 'Next photo' });
  const counter = page.getByRole('region', { name: 'Product photos' }).getByText(/^Photo \d of 3$/);
  // One long task early in the first scroll, as on a slow phone, and the second press as soon as the
  // count changes, which is before the photo has come to rest.
  await counter.evaluate(count => {
    const track = document.querySelector('[data-track]')!;
    let frozen = false;
    track.addEventListener('scroll', () => {
      const part = track.scrollLeft / track.clientWidth;
      if (frozen || part < 0.02 || part > 0.5) return;
      frozen = true;
      Object.assign(window, { frozen });
      const until = performance.now() + 260;
      while (performance.now() < until);
    });
    new MutationObserver((_, observer) => {
      observer.disconnect();
      document.querySelector<HTMLButtonElement>('[data-next]')!.click();
    }).observe(count, { childList: true });
  });
  await next.click();
  await expect(counter).toHaveText('Photo 3 of 3');
  expect(await page.evaluate(() => 'frozen' in window)).toBe(true);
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

test.describe(() => {
  test.use({ javaScriptEnabled: false });

  test('without JavaScript every photo is still in the page and no dead buttons appear', async ({
    page,
  }) => {
    await page.goto('recalls/1/');
    const slider = page.getByRole('region', { name: 'Product photos' });
    await expect(slider.getByRole('img')).toHaveCount(3);
    await expect(slider.getByRole('button')).toHaveCount(0);
    // The page draws smaller copies, so the originals need links of their own.
    await page.goto('recalls/2/');
    for (const n of [1, 2]) {
      await expect(page.getByRole('link', { name: `photo ${n}` })).toHaveAttribute(
        'href',
        ORIGINAL(n)
      );
    }
  });
});

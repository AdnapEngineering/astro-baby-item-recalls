import { describe, expect, it } from 'vitest';
import { FEED_SIZE, feedItems, recallFeed } from './feed';
import type { RecallDetail } from './recall-details';

const SITE = 'https://example.com/ignored-path';

function detail(id: number, overrides: Partial<RecallDetail> = {}): RecallDetail {
  return {
    slug: String(id),
    title: `Recall ${id}`,
    recallDate: '2026-10-01T00:00:00',
    hazardTexts: ['Poses a \n\n fall hazard '],
    remedyOptions: ['Refund', 'Repair'],
    productTypes: [{ slug: 'sleep', label: 'Cribs, bassinets & sleep' }],
    ...overrides,
  } as RecallDetail;
}

describe('feedItems', () => {
  it('links to the recall page and dates the entry by the recall, in UTC', () => {
    const [item] = feedItems([detail(7)], SITE);
    expect(item!.link).toMatch(/^https:\/\/example\.com\/.*recalls\/7\/$/);
    expect(item!.pubDate).toEqual(new Date('2026-10-01T00:00:00Z'));
    expect(item!.description).toBe('Poses a fall hazard. Remedy: Refund, Repair.');
    expect(item!.categories).toEqual(['Cribs, bassinets & sleep']);
  });

  it('keeps only the newest, so a backfill of old recalls adds nothing to a full feed', () => {
    const newest = Array.from({ length: FEED_SIZE }, (_, i) => detail(i + 1));
    const old = detail(999, { recallDate: '2021-01-01T00:00:00' });
    expect(feedItems([...newest, old], SITE)).toEqual(feedItems(newest, SITE));
  });
});

describe('recallFeed', () => {
  it('escapes titles, names itself, and copes with a recall that has no hazard or remedy', async () => {
    const details = [
      detail(1, { title: 'Melissa & Doug <Toys>' }),
      detail(2, { hazardTexts: [], remedyOptions: [] }),
    ];
    const response = await recallFeed(
      { title: 'T', description: 'D', details, type: 'toys' },
      SITE
    );
    const xml = await response.text();
    expect(response.headers.get('content-type')).toContain('xml');
    expect(xml).toContain('Melissa &amp; Doug &lt;Toys&gt;');
    expect(xml).toMatch(
      /<atom:link href="https:\/\/example\.com\/[^"]*products\/toys\/rss\.xml" rel="self"/
    );
    expect(xml.match(/<item>/g)).toHaveLength(2);
  });
});

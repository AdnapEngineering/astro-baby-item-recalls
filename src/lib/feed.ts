import rss, { type RSSFeedItem } from '@astrojs/rss';
import { withBase } from './nav';
import type { RecallDetail } from './recall-details';

/**
 * Recalls per feed, newest by recall date. Once a feed is full, backfilling older recalls adds
 * nothing to it. Several product types have fewer than this, and their subscribers do receive
 * backfilled recalls as new entries.
 */
export const FEED_SIZE = 50;

/** Path of the feed of every recall, or of one product type's recalls. */
export function feedPath(type?: string): string {
  return withBase(type ? `/products/${type}/rss.xml` : '/rss.xml');
}

/**
 * Noon UTC on the recall's date. Readers show dates in local time, and midnight UTC is still the
 * day before in the US. Undefined for an unreadable date: the RSS library rejects an invalid
 * Date, which would fail the whole build over one recall.
 */
function feedDate(recallDate: string): Date | undefined {
  const date = new Date(`${recallDate.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** Collapses whitespace and drops control characters, which XML does not allow even escaped. */
const clean = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .replace(/\p{Cc}/gu, '')
    .trim();

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** Feed entries for the newest of `details`, which must already be ordered newest first. */
export function feedItems(details: RecallDetail[], site: URL | string): RSSFeedItem[] {
  return details.slice(0, FEED_SIZE).map(recall => ({
    title: clean(recall.title),
    // Also becomes the entry's guid, which is how a reader tells new entries from seen ones.
    link: new URL(withBase(`/recalls/${recall.slug}/`), site).href,
    pubDate: feedDate(recall.recallDate),
    description: [
      ...recall.hazardTexts.map(text => sentence(clean(text))),
      recall.remedyOptions.length ? `Remedy: ${recall.remedyOptions.join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' '),
    categories: recall.productTypes.map(type => type.label),
  }));
}

type Feed = { title: string; description: string; details: RecallDetail[]; type?: string };

/** The RSS response for a feed route. */
export function recallFeed(
  { title, description, details, type }: Feed,
  site: URL | string
): Promise<Response> {
  const self = new URL(feedPath(type), site).href;
  const page = new URL(withBase(type ? `/products/${type}/` : '/'), site).href;
  return rss({
    title,
    description,
    site: page,
    items: feedItems(details, site),
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData: `<language>en-us</language><atom:link href="${self}" rel="self" type="application/rss+xml"/>`,
  });
}

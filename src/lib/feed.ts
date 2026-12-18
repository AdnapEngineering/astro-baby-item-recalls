import rss, { type RSSFeedItem } from '@astrojs/rss';
import { withBase } from './nav';
import type { RecallDetail } from './recall-details';

/**
 * Recalls per feed. A feed holds the newest by recall date, so backfilling old recalls does not
 * push them to subscribers, while one published a few weeks late still makes the list.
 */
export const FEED_SIZE = 50;

/** Path of the feed of every recall, or of one product type's recalls. */
export function feedPath(type?: string): string {
  return withBase(type ? `/products/${type}/rss.xml` : '/rss.xml');
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** Feed entries for the newest of `details`, which must already be ordered newest first. */
export function feedItems(details: RecallDetail[], site: URL | string): RSSFeedItem[] {
  return details.slice(0, FEED_SIZE).map(recall => ({
    title: recall.title,
    // Also becomes the entry's guid, which is how a reader tells new entries from seen ones.
    link: new URL(withBase(`/recalls/${recall.slug}/`), site).href,
    // Stored without a zone; read as UTC so the feed does not depend on the build machine.
    pubDate: new Date(`${recall.recallDate.slice(0, 10)}T00:00:00Z`),
    description: [
      ...recall.hazardTexts.map(text => sentence(text.replace(/\s+/g, ' ').trim())),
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

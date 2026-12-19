import type { RecallImage, RecallRow } from '../db/schema';
import { safeHttpUrl } from './urls';

// Apart from recall-details.ts because scripts/build-photos.ts runs outside Astro, where nav.ts,
// which that module imports, has no import.meta.env to read.

/**
 * CPSC publishes some photo links on cpsc.gov, which only redirects to www.cpsc.gov; linking to
 * www directly saves the visitor that round trip.
 */
export function directPhotoUrl(url: string): string {
  return url.replace(/^https?:\/\/cpsc\.gov\//i, 'https://www.cpsc.gov/');
}

/**
 * Every photo to show for a recall, hero first. Rows last ingested before the `images`
 * column existed have an empty list, so those fall back to the single stored hero image.
 * Photos whose URL is not http(s) are dropped, whatever the database holds.
 */
export function recallImages(
  recall: Pick<RecallRow, 'images' | 'imageUrl' | 'imageCaption'>
): RecallImage[] {
  const images = recall.images.length
    ? recall.images
    : recall.imageUrl
      ? [{ url: recall.imageUrl, caption: recall.imageCaption }]
      : [];
  return images.flatMap(image => {
    const url = safeHttpUrl(image.url);
    return url ? [{ ...image, url: directPhotoUrl(url) }] : [];
  });
}

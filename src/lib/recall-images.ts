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

/**
 * The photo to compare a label with, by its caption: its place among the photos, and whether it
 * shows the label or only where the number is. Never the first, which shows the product, although
 * its caption often ends in the model number.
 */
export function labelPhoto(
  photos: Pick<RecallImage, 'caption'>[]
): { index: number; shows: 'label' | 'number' } | undefined {
  const find = (words: RegExp) =>
    photos.findIndex(({ caption }, index) => index > 0 && words.test(caption ?? ''));
  const label = find(/label|sticker|\b(?:hang)?tags?\b/i);
  if (label > 0) return { index: label, shows: 'label' };
  const number = find(/\bnumbers?\b/i);
  return number > 0 ? { index: number, shows: 'number' } : undefined;
}

import { db } from '../db/client';
import { hazards, recalls, remedyOptions, type RecallImage } from '../db/schema';
import { withBase } from './nav';
import { photoCopyPath, type PhotoCopy } from './photos';
import { assembleRecallDetails, assertRecallsLoaded, type RecallDetail } from './recall-details';
import { recallImages } from './recall-images';
import { recallTitle } from './recall-title';
import { searchIndexName, toSearchEntry } from './search-index';
import { unitCheck } from './unit-check';

/** The address of a photo's smaller copy, or null if the build has none. */
function photoCopyUrl(copy: PhotoCopy, url: string | null): string | null {
  const path = photoCopyPath(copy, url);
  return path && withBase(path);
}

function withThumbnail(detail: RecallDetail): RecallDetail {
  return { ...detail, thumbnailUrl: photoCopyUrl('thumbs', detail.imageUrl) };
}

/** A photo for the recall page: `url` is CPSC's original, the others what the page draws. */
export type PagePhoto = RecallImage & { src: string; thumb: string };

/** A recall's photos with their smaller copies, or the original where the build has none. */
export function recallPhotos(recall: RecallDetail): PagePhoto[] {
  return recallImages(recall).map(photo => {
    const src = photoCopyUrl('photos', photo.url) ?? photo.url;
    return { ...photo, src, thumb: photoCopyUrl('thumbs', photo.url) ?? src };
  });
}

/**
 * Says how many recall pages can tell a parent what to compare, by state (see UnitCheck), and names
 * the notices that came without the list they announce. A jump in either means CPSC writes or sends
 * its notices differently, and the rules in notice-sentences.ts need another look.
 */
function logUnitChecks(details: RecallDetail[]) {
  if (!details.length) return;
  const states = Map.groupBy(details, detail => unitCheck(detail).state);
  const counts = [...states].map(([state, { length }]) => `${length} ${state}`).join(', ');
  const missing = states.get('missing-list')?.map(detail => detail.recallNumber) ?? [];
  console.info(
    `[unit-check] ${counts}${missing.length ? `; list missing from ${missing.join(', ')}` : ''}`
  );
}

let cached: Promise<RecallDetail[]> | undefined;

/**
 * Every stored recall with its hazards and remedy options, newest first.
 *
 * Build time only. Several pages need the full set (the detail routes, the search page,
 * the home page), so the result is memoised per build rather than re-queried per page.
 */
export function getRecallDetails(): Promise<RecallDetail[]> {
  cached ??= Promise.all([
    db.select().from(recalls),
    db.select().from(hazards),
    db.select().from(remedyOptions),
  ]).then(([recallRows, hazardRows, optionRows]) => {
    const retitled = recallRows.filter(row => recallTitle(row) !== row.title);
    if (retitled.length) {
      console.info(
        `[titles] ${retitled.length} taken from CPSC's link, as its API sent another recall's: ` +
          retitled.map(row => row.recallNumber).join(', ')
      );
    }
    const details = assembleRecallDetails(recallRows, hazardRows, optionRows).map(withThumbnail);
    logUnitChecks(details);
    return assertRecallsLoaded(details);
  });
  return cached;
}

let searchIndex: Promise<{ name: string; json: string }> | undefined;

/**
 * The search index as the JSON file the search island fetches, and that file's name, hashed
 * from its entries' shape (see searchIndexName). Memoised so the search page and the file's
 * route agree on the name.
 */
export function getSearchIndex(): Promise<{ name: string; json: string }> {
  searchIndex ??= getRecallDetails().then(details => {
    const entries = details.map(toSearchEntry);
    return { name: searchIndexName(entries), json: JSON.stringify(entries) };
  });
  return searchIndex;
}

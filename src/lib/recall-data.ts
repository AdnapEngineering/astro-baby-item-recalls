import { db } from '../db/client';
import { hazards, recalls, remedyOptions } from '../db/schema';
import { withBase } from './nav';
import { assembleRecallDetails, assertRecallsLoaded, type RecallDetail } from './recall-details';
import { searchIndexName, toSearchEntry } from './search-index';
import { thumbnailPath } from './thumbnails';

function withThumbnail(detail: RecallDetail): RecallDetail {
  const path = thumbnailPath(detail.imageUrl);
  return path ? { ...detail, thumbnailUrl: withBase(path) } : detail;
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
  ]).then(([recallRows, hazardRows, optionRows]) =>
    assertRecallsLoaded(
      assembleRecallDetails(recallRows, hazardRows, optionRows).map(withThumbnail)
    )
  );
  return cached;
}

let searchIndex: Promise<{ name: string; json: string }> | undefined;

/**
 * The search index as the JSON file the search island fetches, and that file's name, hashed
 * from its entries' shape (see searchIndexName). Memoised so the search page and the file's route agree on the name.
 */
export function getSearchIndex(): Promise<{ name: string; json: string }> {
  searchIndex ??= getRecallDetails().then(details => {
    const entries = details.map(toSearchEntry);
    return { name: searchIndexName(entries), json: JSON.stringify(entries) };
  });
  return searchIndex;
}

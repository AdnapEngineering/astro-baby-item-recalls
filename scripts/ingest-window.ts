import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import {
  buildLookUpUrl,
  isChildProduct,
  type RecallResponse,
  type RecallWindow,
} from '../src/lib/recalls';
import { fetchRecallsWithRetry, fetchWindowWithRetry } from './fetch-recalls';
import { removeStaleRecalls } from './remove-stale';
import { upsertRecall } from './upsert-recall';

/** Where the recalls come from: CPSC, or a test's own answers. */
type Sources = {
  fetchWindow?: (dateWindow: RecallWindow) => Promise<RecallResponse>;
  lookUp?: (recallId: number) => Promise<RecallResponse>;
};

const fetchById = (recallId: number) => fetchRecallsWithRetry(buildLookUpUrl(recallId));

/** Fetches a window, stores its children's recalls, and removes those CPSC no longer has. */
export async function ingestWindow(
  db: LibSQLDatabase,
  dateWindow: RecallWindow,
  { fetchWindow = fetchWindowWithRetry, lookUp = fetchById }: Sources = {}
) {
  const response = await fetchWindow(dateWindow);
  const items = response.items.filter(isChildProduct);
  for (const { id, issues } of response.rejected) {
    const fields = issues.map(({ path }) => path.join('.')).join(', ');
    console.log(
      `::warning title=CPSC record not read::Recall ${id ?? 'without an ID'} has nothing usable in: ` +
        `${fields}. The site keeps what it had for it, if anything.`
    );
  }

  const now = new Date().toISOString();
  const counts = { inserted: 0, updated: 0 };

  // Each recall commits on its own, so a mid-run failure leaves earlier recalls fully
  // written and later ones untouched — never one half-written. The next run picks up
  // the rest, since it re-reads the whole window.
  for (const item of items) {
    counts[await upsertRecall(db, item, now)]++;
  }

  console.log(
    `Ingested ${items.length} child-product recalls from ${dateWindow.start} to ${dateWindow.end} ` +
      `(${counts.inserted} new, ${counts.updated} updated).`
  );

  // After the upserts: a reassigned ID that is still a children's product has just been
  // overwritten, so only rows CPSC has truly moved on from are left to remove.
  const removal = await removeStaleRecalls(db, dateWindow, response, lookUp);
  if (removal.status === 'skipped') {
    // A workflow annotation, so the skip shows on the run page instead of passing silently.
    console.log(
      `::warning::Stale-recall cleanup skipped: ${removal.reason}. ` +
        `Candidates: ${removal.recallIds.join(', ')}`
    );
    return response.items;
  }
  for (const item of removal.moved ?? []) {
    await upsertRecall(db, item, now);
    console.log(`Recall ${item.RecallID} is dated ${item.RecallDate.slice(0, 10)} by CPSC now.`);
  }
  if (removal.recallIds.length) {
    console.log(
      `Removed ${removal.recallIds.length} stale recalls (withdrawn or ID reused by CPSC): ` +
        removal.recallIds.join(', ')
    );
  }
  return response.items;
}

import 'dotenv/config';
import { db } from '../src/db/client';
import {
  buildLookUpUrl,
  clipWindow,
  CPSC_MIN_RECALL_DATE,
  CpscUnavailableError,
  isChildProduct,
  RecallSchemaError,
  recallWindow,
  refreshWindow,
  type RecallWindow,
} from '../src/lib/recalls';
import { fetchRecallsWithRetry, fetchWindowWithRetry } from './fetch-recalls';
import { refreshRecallList } from './recall-list';
import { removeStaleRecalls } from './remove-stale';
import {
  reportRejects,
  reportUnsorted,
  rejectsForReview,
  unsortedForReview,
} from './review-rejects';
import { upsertRecall } from './upsert-recall';

// How far back to ask the CPSC API for. The default covers the daily schedule with a
// wide margin for late-published recalls; a one-off backfill overrides it with
// INGEST_DAYS. Re-running a wider window is safe — rows upsert on recallId.
// Scheduled Actions runs set this to the empty string rather than leaving it unset, so
// test for truthiness instead of nullishness.
const daysInput = process.env.INGEST_DAYS?.trim();
const DAYS = daysInput ? Number(daysInput) : 30;
if (!Number.isFinite(DAYS) || DAYS <= 0) {
  throw new Error(`INGEST_DAYS must be a positive number, got "${daysInput}"`);
}

// The last day of the window, today unless INGEST_UNTIL says otherwise. A backfill of many years
// is run in slices that end on different days, since a run that fails partway saves nothing.
const until = process.env.INGEST_UNTIL?.trim();
if (until && (!/^\d{4}-\d\d-\d\d$/.test(until) || Number.isNaN(Date.parse(until)))) {
  throw new Error(`INGEST_UNTIL must be a date like 2025-04-30, got "${until}"`);
}

/** Fetches a window, stores its children's recalls, and removes those CPSC no longer has. */
async function ingestWindow(dateWindow: RecallWindow) {
  const response = await fetchWindowWithRetry(dateWindow);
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
  const removal = await removeStaleRecalls(db, dateWindow, response, recallId =>
    fetchRecallsWithRetry(buildLookUpUrl(recallId))
  );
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

async function main() {
  const dateWindow = clipWindow(
    recallWindow(DAYS, until ? new Date(`${until}T00:00:00Z`) : undefined)
  );
  if (!dateWindow) {
    throw new Error(`INGEST_UNTIL is before ${CPSC_MIN_RECALL_DATE}, the earliest recall kept`);
  }
  const all = await ingestWindow(dateWindow);

  // The filter's blind spot: rejected recalls whose hazard names children. Listed every run
  // for a week so a missed children's product shows up on the run page, not never.
  reportRejects(rejectsForReview(all));
  // And the product types' blind spot: kept recalls that cannot be found by browsing.
  reportUnsorted(unsortedForReview(all));

  // The daily run also goes over one slice of the older recalls. New ones matter more, so an outage
  // or a bad record here is reported but does not hold back the rebuild that publishes them.
  if (daysInput || until) return;
  const older = refreshWindow();
  try {
    await ingestWindow(older);
  } catch (err) {
    if (!(err instanceof CpscUnavailableError || err instanceof RecallSchemaError)) throw err;
    console.log(
      `::warning title=Older recalls not refreshed::${older.start} to ${older.end}: ${err.message}. ` +
        'They keep their last good data until their next turn, in about five weeks.'
    );
  }
}

main()
  // Last, so that recalls stored by this run get what the list says too.
  .then(() => refreshRecallList(db))
  .catch(err => {
    console.error(err);
    process.exit(1);
  });

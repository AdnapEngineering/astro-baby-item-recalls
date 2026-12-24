import { eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { recalls } from '../src/db/schema';
import { readRecallList, type Listed } from '../src/lib/cpsc-file';

export const RECALL_LIST_URL =
  'https://www.cpsc.gov/s3fs-public/recall-data/recalls_recall_listing.csv';

type Options = {
  attempts?: number;
  /** Wait before the first retry; doubles after each failed attempt. */
  baseDelayMs?: number;
  // Injectable so tests run without the network or real waits.
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

/** Downloads one of the CSV files CPSC publishes (up to 19 MB), trying three times. */
export async function downloadCpscFile(
  url: string,
  {
    attempts = 3,
    baseDelayMs = 10_000,
    fetchImpl = fetch,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  }: Options = {}
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetchImpl(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (err) {
      if (attempt >= attempts) throw err;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
}

/** Updates sent to the database at once. The first run changes every recall, later ones a few. */
const BATCH_SIZE = 100;

/**
 * Saves what the list says about each stored CPSC recall, where that is new or has changed. A
 * recall the list does not have keeps what it had; `missing` holds the numbers of those.
 */
export async function storeRecallList(
  db: LibSQLDatabase,
  list: Map<string, Listed>
): Promise<{ stored: number; changed: number; missing: string[] }> {
  const stored = await db
    .select({ recallId: recalls.recallId, number: recalls.recallNumber, listed: recalls.listed })
    .from(recalls)
    .where(eq(recalls.source, 'cpsc'))
    .orderBy(recalls.recallId);
  const updates: BatchItem<'sqlite'>[] = [];
  const missing: string[] = [];
  for (const { recallId, number, listed } of stored) {
    const latest = list.get(number ?? '');
    if (!latest) missing.push(number ?? `ID ${recallId}`);
    else if (JSON.stringify(latest) !== JSON.stringify(listed)) {
      updates.push(
        db.update(recalls).set({ listed: latest }).where(eq(recalls.recallId, recallId))
      );
    }
  }
  for (let i = 0; i < updates.length; i += BATCH_SIZE) {
    await db.batch(updates.slice(i, i + BATCH_SIZE) as [BatchItem<'sqlite'>]);
  }
  return { stored: stored.length, changed: updates.length, missing };
}

/**
 * The list is about a week behind, so it lacks the newest recalls: ten children's products in a
 * busy week. Many more than that, and CPSC has changed how it writes recall numbers.
 */
const MAX_MISSING = 50;

/**
 * Brings the stored recalls up to date with CPSC's own list, which corrects the API's texts (see
 * assembleRecallDetails). A list that cannot be had or read only warns: every recall keeps what the
 * last good one said, and the ingest's new recalls still reach the site.
 */
export async function refreshRecallList(
  db: LibSQLDatabase,
  { log = console.log, ...options }: Options & { log?: (message: string) => void } = {}
): Promise<void> {
  let list: Map<string, Listed>;
  try {
    list = readRecallList(await downloadCpscFile(RECALL_LIST_URL, options));
  } catch (err) {
    log(
      `::warning title=CPSC recall list not read::${(err as Error).message}. ` +
        'Recalls keep what it last said.'
    );
    return;
  }
  const { stored, changed, missing } = await storeRecallList(db, list);
  if (missing.length > MAX_MISSING) {
    log(
      `::warning title=CPSC recall list does not match::${missing.length} of ${stored} recalls ` +
        'are not in it. They keep what it last said.'
    );
    return;
  }
  log(
    `CPSC's list: ${changed} of ${stored} recalls changed.` +
      (missing.length ? ` Not in it yet: ${missing.join(', ')}.` : '')
  );
}

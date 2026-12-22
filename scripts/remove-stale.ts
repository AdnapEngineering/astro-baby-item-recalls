import { and, eq, gte, inArray, lte, notInArray, or, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { recalls, hazards, remedyOptions } from '../src/db/schema';
import {
  CpscUnavailableError,
  type RecallItem,
  type RecallResponse,
  type RecallWindow,
} from '../src/lib/recalls';

// Takes the db as a parameter, like upsertRecall, so tests can use a throwaway database.

/**
 * Past this many removals in one run, assume something is wrong with the response (a
 * truncated page, a contract change) rather than a wave of genuine corrections, and leave
 * the rows alone. CPSC's own corrections have so far come a handful at a time.
 */
export const MAX_REMOVALS = 10;

export type RemovalResult =
  /** `moved` are recalls that CPSC has under another date now, to be stored again. */
  | { status: 'removed'; recallIds: number[]; moved?: RecallItem[] }
  | { status: 'skipped'; reason: string; recallIds: number[] };

/**
 * Deletes stored recalls whose RecallID no longer means what it meant when stored.
 *
 * RecallID is not a stable identity. CPSC has published one recall under two IDs, then
 * reused the spare ID for an unrelated recall a week later. When that new recall is not a
 * children's product the ingest skips it, so the upsert never overwrites the stale row and
 * the duplicate stays on the site. A stored row is stale when either:
 *
 * - **reassigned**: CPSC returns its ID with a different recall number — checked at any
 *   date, since the stale row keeps the old recall's date; or
 * - **withdrawn**: it is dated inside `dateWindow` and CPSC no longer returns its ID.
 *
 * CPSC also changes the date of a recall, which then is missing from the window it was in. So each
 * one that seems withdrawn is asked for by itself, with `lookUp`, before it is deleted.
 *
 * The response must have every record CPSC sent, before the child-product filter —
 * otherwise narrowing the keyword list would read as withdrawals. That includes the records that
 * could not be read, whose recalls keep their last good data. Run it after the
 * upserts, so a reassigned ID that is still a children's product has been overwritten
 * (and matches again) by the time this compares numbers.
 */
export async function removeStaleRecalls(
  db: LibSQLDatabase,
  dateWindow: RecallWindow,
  { items, rejected }: RecallResponse,
  lookUp: (recallId: number) => Promise<RecallResponse>
): Promise<RemovalResult> {
  const numberById = new Map<number | null, string | null | undefined>([
    ...rejected.map(({ id }) => [id, null] as const),
    ...items.map(item => [item.RecallID, item.RecallNumber] as const),
  ]);
  const returnedIds = [...numberById.keys()].filter(id => id !== null);

  // recall_date is stored as a full timestamp ("2026-09-10T00:00:00"), so compare on its
  // date part to match the API's day-granular window.
  const day = sql<string>`substr(${recalls.recallDate}, 1, 10)`;
  const inWindow = and(gte(day, dateWindow.start), lte(day, dateWindow.end));
  // CPSC rows only: NHTSA car seat recalls are never in a CPSC response, so every one dated
  // inside the window would otherwise read as withdrawn.
  const stored = await db
    .select({ recallId: recalls.recallId, recallNumber: recalls.recallNumber })
    .from(recalls)
    .where(
      and(
        eq(recalls.source, 'cpsc'),
        returnedIds.length ? or(inWindow, inArray(recalls.recallId, returnedIds)) : inWindow
      )
    );

  const stale = stored.filter(row => {
    if (!numberById.has(row.recallId)) return true; // withdrawn (only in-window rows reach here)
    const current = numberById.get(row.recallId);
    return !!row.recallNumber && !!current && row.recallNumber !== current; // reassigned
  });
  let recallIds = stale.map(row => row.recallId);
  if (!recallIds.length) return { status: 'removed', recallIds };

  // An empty response for a window that has stored recalls is an outage, not a mass
  // withdrawal.
  if (!numberById.size) {
    return { status: 'skipped', reason: 'CPSC returned no recalls for the window', recallIds };
  }
  if (numberById.has(null)) {
    return { status: 'skipped', reason: 'CPSC sent a record without an ID', recallIds };
  }
  if (recallIds.length > MAX_REMOVALS) {
    return {
      status: 'skipped',
      reason: `${recallIds.length} stale recalls exceeds the limit of ${MAX_REMOVALS}`,
      recallIds,
    };
  }

  const moved: RecallItem[] = [];
  const kept = new Set<number>();
  try {
    for (const { recallId, recallNumber } of stale) {
      if (numberById.has(recallId)) continue; // reassigned, so CPSC has it as another recall
      const found = await lookUp(recallId);
      const item = found.items.find(({ RecallID }) => RecallID === recallId);
      if (item && (!recallNumber || !item.RecallNumber || recallNumber === item.RecallNumber)) {
        moved.push(item);
        kept.add(recallId);
      } else if (!item && found.rejected.length) kept.add(recallId);
    }
  } catch (err) {
    if (!(err instanceof CpscUnavailableError)) throw err;
    return {
      status: 'skipped',
      reason: `could not confirm withdrawals: ${err.message}`,
      recallIds,
    };
  }
  recallIds = recallIds.filter(id => !kept.has(id));
  if (recallIds.length) await deleteRecalls(db, recallIds);
  return { status: 'removed', recallIds, ...(moved.length && { moved }) };
}

/**
 * Deletes stored NHTSA recalls whose campaign is no longer in the flat file. NHTSA rarely
 * withdraws a campaign, but when it does the recall should leave the site.
 *
 * `current` must be every child-seat campaign ID the file holds. The same guards as the CPSC
 * cleanup apply: an empty file, or more removals than {@link MAX_REMOVALS}, reads as a broken
 * download rather than a wave of withdrawals, and nothing is deleted.
 */
export async function removeWithdrawnNhtsa(
  db: LibSQLDatabase,
  current: number[]
): Promise<RemovalResult> {
  const stored = await db
    .select({ recallId: recalls.recallId })
    .from(recalls)
    .where(
      current.length
        ? and(eq(recalls.source, 'nhtsa'), notInArray(recalls.recallId, current))
        : eq(recalls.source, 'nhtsa')
    );
  const recallIds = stored.map(row => row.recallId);
  if (!recallIds.length) return { status: 'removed', recallIds };

  if (!current.length) {
    return { status: 'skipped', reason: 'the NHTSA file held no car seat recalls', recallIds };
  }
  if (recallIds.length > MAX_REMOVALS) {
    return {
      status: 'skipped',
      reason: `${recallIds.length} withdrawn campaigns exceeds the limit of ${MAX_REMOVALS}`,
      recallIds,
    };
  }

  await deleteRecalls(db, recallIds);
  return { status: 'removed', recallIds };
}

/**
 * Children first, all in one transaction, so a failure cannot leave orphaned rows or a
 * recall stripped of its hazards.
 */
export async function deleteRecalls(db: LibSQLDatabase, recallIds: number[]) {
  await db.batch([
    db.delete(hazards).where(inArray(hazards.recallId, recallIds)),
    db.delete(remedyOptions).where(inArray(remedyOptions.recallId, recallIds)),
    db.delete(recalls).where(inArray(recalls.recallId, recallIds)),
  ]);
}

import { eq } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { hazards, recalls } from '../src/db/schema';
import { isChildProduct } from '../src/lib/recalls';
import { deleteRecalls } from './remove-stale';

// Takes the db as a parameter, like removeStaleRecalls, so tests can use a throwaway database.

export type NonChildRecall = { recallId: number; title: string };

/**
 * Stored CPSC recalls that the current isChildProduct rule would no longer ingest.
 *
 * The daily ingest only filters what it fetches, and removeStaleRecalls deliberately ignores
 * the filter (so narrowing it never reads as withdrawals), so a tightened filter leaves the
 * rows it now rejects on the site. Every field isChildProduct reads is stored, hazard paragraphs included, so stored rows
 * can be re-checked without calling CPSC. NHTSA rows are car seats by definition and skipped.
 */
export async function findNonChildRecalls(db: LibSQLDatabase): Promise<NonChildRecall[]> {
  const rows = await db
    .select({
      recallId: recalls.recallId,
      recallNumber: recalls.recallNumber,
      title: recalls.title,
      description: recalls.description,
      productIdentifiers: recalls.productIdentifiers,
    })
    .from(recalls)
    .where(eq(recalls.source, 'cpsc'));
  // The hazard paragraphs too: a citation of a child-only rule there keeps a recall.
  const hazardNames = new Map<number, string[]>();
  for (const h of await db
    .select({ recallId: hazards.recallId, name: hazards.name })
    .from(hazards)) {
    hazardNames.set(h.recallId, [...(hazardNames.get(h.recallId) ?? []), h.name]);
  }
  return rows
    .filter(
      row =>
        !isChildProduct({
          RecallNumber: row.recallNumber,
          Title: row.title,
          Description: row.description ?? undefined,
          Products: row.productIdentifiers.map(product => ({ Name: product.name ?? undefined })),
          Hazards: (hazardNames.get(row.recallId) ?? []).map(Name => ({ Name })),
        })
    )
    .map(({ recallId, title }) => ({ recallId, title }));
}

/** Deletes the given recalls with their hazard and remedy rows, in one transaction. */
export async function pruneRecalls(db: LibSQLDatabase, recallIds: number[]) {
  if (recallIds.length) await deleteRecalls(db, recallIds);
}

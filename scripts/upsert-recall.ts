import type { BatchItem } from 'drizzle-orm/batch';
import { eq, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { recalls, hazards, remedyOptions, type RecallSource } from '../src/db/schema';
import { type RecallItem } from '../src/lib/recalls';
import { safeHttpUrl } from '../src/lib/urls';

// Takes the db as a parameter, rather than importing the shared client, so tests can
// point it at a throwaway local database instead of Turso.

/**
 * Upserts one recall and re-syncs its hazard and remedy-option rows.
 *
 * All of it goes in a single `db.batch`, which libSQL runs as one transaction in one round
 * trip. Run as separate statements, a failure between the delete and the re-insert would
 * leave the recall with no hazards, and it would drop off every hazard page until the next
 * ingest happened to touch it.
 *
 * NHTSA car seat campaigns arrive here too, converted to the CPSC shape by
 * groupNhtsaCampaigns, with `source` set so the CPSC cleanup leaves them alone.
 */
export async function upsertRecall(
  db: LibSQLDatabase,
  item: RecallItem,
  now: string,
  source: RecallSource = 'cpsc'
): Promise<'inserted' | 'updated'> {
  const companyNames = [
    ...(item.Manufacturers ?? []),
    ...(item.Importers ?? []),
    ...(item.Distributors ?? []),
  ].flatMap(({ Name }) => (Name?.trim() ? [Name.trim()] : []));

  // A photo without a usable URL is dropped rather than failing the whole ingest over it.
  const images = (item.Images ?? []).flatMap(image => {
    const url = safeHttpUrl(image.URL);
    return url ? [{ url, caption: image.Caption?.trim() || null }] : [];
  });

  // Everything except the identity and firstSeen — shared between the insert and the
  // update branch so the two can't drift apart. Each of these is 1-per-recall in the
  // API, so the [0] reads drop extras rather than crash if that ever changes.
  const fields = {
    recallNumber: item.RecallNumber ?? null,
    source,
    title: item.Title,
    description: item.Description ?? null,
    productIdentifiers: (item.Products ?? [])
      .filter(product => product.Name?.trim() || product.Model?.trim())
      .map(product => ({
        name: product.Name?.trim() || null,
        model: product.Model?.trim() || null,
      })),
    recallDate: item.RecallDate,
    lastPublishDate: item.LastPublishDate ?? null,
    url: safeHttpUrl(item.URL),
    imageUrl: images[0]?.url ?? null,
    imageCaption: images[0]?.caption ?? null,
    images,
    // One company is often both importer and distributor.
    companyNames: [...new Set(companyNames)],
    consumerContact: item.ConsumerContact ?? null,
    remedy: item.Remedies?.[0]?.Name ?? null,
    injuries: item.Injuries?.[0]?.Name ?? null,
    unitsText: item.Products?.[0]?.NumberOfUnits ?? null,
    soldAt: item.Retailers?.[0]?.Name ?? null,
    country: item.ManufacturerCountries?.[0]?.Country ?? null,
  };

  // Upsert on RecallID. firstSeen is omitted from the update, so it keeps the original
  // run's timestamp — which is also how the caller learns whether the row is new.
  const upsert = db
    .insert(recalls)
    .values({ recallId: item.RecallID, ...fields, firstSeen: now, lastSeen: now })
    .onConflictDoUpdate({
      target: recalls.recallId,
      set: {
        ...fields,
        lastSeen: now,
        // CPSC sometimes reuses an ID, and the list's words were about the recall it had before.
        listed: sql`CASE WHEN ${recalls.recallNumber} IS excluded.recall_number THEN ${recalls.listed} END`,
      },
    })
    .returning({ firstSeen: recalls.firstSeen });

  // Re-sync this recall's child rows: clear then re-insert. These sets are tiny, so this
  // is simpler and correct versus diffing child rows.
  const childWrites: BatchItem<'sqlite'>[] = [
    db.delete(hazards).where(eq(hazards.recallId, item.RecallID)),
    db.delete(remedyOptions).where(eq(remedyOptions.recallId, item.RecallID)),
  ];
  const hazardRows = (item.Hazards ?? []).flatMap(({ Name }) =>
    Name ? [{ recallId: item.RecallID, name: Name }] : []
  );
  if (hazardRows.length) childWrites.push(db.insert(hazards).values(hazardRows));
  const optionRows = (item.RemedyOptions ?? []).flatMap(({ Option }) =>
    Option ? [{ recallId: item.RecallID, option: Option }] : []
  );
  if (optionRows.length) childWrites.push(db.insert(remedyOptions).values(optionRows));

  const [upserted] = await db.batch([upsert, ...childWrites]);
  return upserted[0]?.firstSeen === now ? 'inserted' : 'updated';
}

import { sqliteTable, integer, text, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import type { Listed } from '../lib/cpsc-file';

export type ProductIdentifier = { name: string | null; model: string | null };
export type RecallImage = { url: string; caption: string | null };
/** Which agency published the recall: CPSC for products, NHTSA for car seats. */
export type RecallSource = 'cpsc' | 'nhtsa';

export const recalls = sqliteTable('recalls', {
  // CPSC's RecallID. NHTSA campaigns get a synthetic ID in a range CPSC never reaches; see
  // nhtsaRecallId().
  recallId: integer('recall_id').primaryKey(),
  // Public-facing number, distinct from the API's RecallID: CPSC's "26-001", or NHTSA's
  // campaign number ("24C001000").
  recallNumber: text('recall_number'),
  source: text('source').$type<RecallSource>().notNull().default('cpsc'),
  title: text('title').notNull(),
  description: text('description'),
  productIdentifiers: text('product_identifiers', { mode: 'json' })
    .$type<ProductIdentifier[]>()
    .notNull()
    .default(sql`'[]'`),
  recallDate: text('recall_date').notNull(), // CPSC's timestamp, e.g. "2026-07-30T00:00:00"
  lastPublishDate: text('last_publish_date'), // CPSC's own change marker
  url: text('url'),
  // The first CPSC image: the hero shot, and the only one the list views have room for.
  imageUrl: text('image_url'),
  imageCaption: text('image_caption'),
  // Every CPSC image in API order, the first included — recalls carry up to ten (label,
  // packaging, side and back views), which is what a parent matches against their own item.
  // Empty on rows last ingested before this column existed; fall back to imageUrl there.
  images: text('images', { mode: 'json' })
    .$type<RecallImage[]>()
    .notNull()
    .default(sql`'[]'`),
  // Manufacturer, importer and distributor names, deduplicated. Kept for search only: the
  // values are legal-notice prose ("X, Inc., doing business as X, of Chicago, Illinois"),
  // useful to match a brand against but not fit to display.
  companyNames: text('company_names', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),
  consumerContact: text('consumer_contact'),
  remedy: text('remedy'),
  injuries: text('injuries'), // prose, often "None reported" — not a count
  unitsText: text('units_text'), // "About 12,800", kept as text since it can carry asides
  soldAt: text('sold_at'), // where/when/price sentence from Retailers[], not a store name
  country: text('country'),
  // What CPSC's own list says about the recall, which wins over the columns above where it has
  // something (see assembleRecallDetails). Null until an ingest has found the recall in the list.
  listed: text('listed', { mode: 'json' }).$type<Listed>(),
  firstSeen: text('first_seen').notNull(),
  lastSeen: text('last_seen').notNull(),
});

export const hazards = sqliteTable('hazards', {
  recallId: integer('recall_id')
    .notNull()
    .references(() => recalls.recallId),
  name: text('name').notNull(), // the full CPSC hazard paragraph
});

export const remedyOptions = sqliteTable(
  'remedy_options',
  {
    recallId: integer('recall_id')
      .notNull()
      .references(() => recalls.recallId),
    option: text('option').notNull(), // Refund | Repair | Replace
  },
  table => [index('remedy_options_option_idx').on(table.option)]
);

export type RecallRow = typeof recalls.$inferSelect;
export type HazardRow = typeof hazards.$inferSelect;
export type RemedyOptionRow = typeof remedyOptions.$inferSelect;

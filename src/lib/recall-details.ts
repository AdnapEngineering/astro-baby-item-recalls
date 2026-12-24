import type {
  HazardRow,
  ProductIdentifier,
  RecallRow,
  RecallSource,
  RemedyOptionRow,
} from '../db/schema';
import { formatRecallDate, productHeading, summarizeModels } from './format';
import { withBase } from './nav';
import { recallImages } from './recall-images';
import { RECALL_NOTES, type RecallNote } from './recall-notes';
import { recallTitle } from './recall-title';
import { hazardLabel, hazardTags, productTypeLabel, productTypes } from './recalls';
import { safeHttpUrl } from './urls';

// Kept free of the DB client so the assembly can be unit-tested and so client islands can
// import the types without dragging libSQL into the browser bundle.

export type RecallDetail = RecallRow & {
  /** The recall page's URL segment; see recallSlug. */
  slug: string;
  /** The hazard paragraph of CPSC's list, or every one the API sent, in its order. */
  hazardTexts: string[];
  /** Distinct hazard categories, each with the label used for its hazard page; see hazardTags. */
  hazardTags: { slug: string; label: string }[];
  /** What kind of item this is, derived at build time; see PRODUCT_TYPES. */
  productTypes: { slug: string; label: string }[];
  /**
   * Refund | Repair | Replace and so on, deduplicated: as the note has them, else CPSC's list, else
   * the API. Worded to follow "Remedy:".
   */
  remedyOptions: string[];
  /** What a later CPSC notice changed about the remedy, if anything; see RECALL_NOTES. */
  note: RecallNote | null;
  /** Product names and model numbers supplied by CPSC, in API order. */
  productIdentifiers: ProductIdentifier[];
  /** A small copy of the hero photo for list rows, when the build generated one. */
  thumbnailUrl?: string | null;
};

/**
 * The recall page's URL segment: CPSC's RecallID ("/recalls/10345/"), or the campaign number
 * for NHTSA ("/recalls/nhtsa-24c001000/"), whose synthetic IDs mean nothing to a reader.
 */
export function recallSlug(
  recall: Pick<RecallRow, 'recallId' | 'recallNumber' | 'source'>
): string {
  return recall.source === 'nhtsa' && recall.recallNumber
    ? `nhtsa-${recall.recallNumber.toLowerCase()}`
    : String(recall.recallId);
}

/**
 * Keeps one row per CPSC recall number, preferring the copy the ingest saw most recently.
 *
 * CPSC has published the same recall under two RecallIDs and later withdrawn one. The
 * ingest removes withdrawn copies, but only for recalls inside its fetch window; this
 * keeps a duplicate off the page whatever the database holds. The most recently seen copy
 * is the one CPSC still returns; ties fall back to the lower, original ID. Rows without a
 * recall number can't be matched, so all of them are kept.
 */
export function dropDuplicateRecalls(rows: RecallRow[]): RecallRow[] {
  const byNumber = new Map<string, RecallRow>();
  const unnumbered: RecallRow[] = [];
  for (const row of rows) {
    if (!row.recallNumber) {
      unnumbered.push(row);
      continue;
    }
    const kept = byNumber.get(row.recallNumber);
    const newer =
      !kept ||
      row.lastSeen > kept.lastSeen ||
      (row.lastSeen === kept.lastSeen && row.recallId < kept.recallId);
    if (newer) byNumber.set(row.recallNumber, row);
  }
  return [...byNumber.values(), ...unnumbered];
}

/** The remedy of a recall that no longer has one, usually because the company has closed. */
export const NO_REMEDY = 'None available';

/**
 * Remedy options as they read after "Remedy:". CPSC's "Dispose, No Remedy Available" there sounds
 * like two remedies, one of them that there is none, so the answer goes first.
 */
function remedyWords(options: string[]): string[] {
  const rest = options.filter(option => option !== 'No Remedy Available');
  return [
    ...(rest.length < options.length ? [NO_REMEDY] : []),
    ...rest.map(option => (option === 'Dispose' ? 'Dispose of it' : option)),
  ];
}

/**
 * Joins child rows onto their recalls in memory and orders the result newest first.
 * Duplicate copies of one recall are dropped first, and their child rows with them.
 * What CPSC's own list says takes the place of the API's remedy, hazard, shops and injuries, which
 * can be years out of date or another recall's, and a note in recall-notes.ts wins over both.
 * Three flat queries plus this beat a per-recall query: the whole table is read at build
 * time anyway, and it stays a few round trips no matter how many recalls are stored.
 */
export function assembleRecallDetails(
  recallRows: RecallRow[],
  hazardRows: HazardRow[],
  optionRows: RemedyOptionRow[]
): RecallDetail[] {
  const details = new Map<number, RecallDetail>(
    dropDuplicateRecalls(recallRows).map(row => {
      // The first photo the recall page shows, so the list row's thumbnail is the same one.
      const hero = recallImages(row)[0];
      const title = recallTitle(row);
      const { listed } = row;
      const note = RECALL_NOTES[row.recallNumber ?? ''] ?? null;
      return [
        row.recallId,
        {
          ...row,
          title,
          // Beside a note, the first instructions: it says what has become of them.
          remedy: note ? row.remedy : (listed?.remedy ?? row.remedy),
          soldAt: listed?.soldAt ?? row.soldAt,
          injuries: listed?.injuries ?? row.injuries,
          url: safeHttpUrl(row.url),
          imageUrl: hero?.url ?? null,
          imageCaption: hero ? hero.caption : row.imageCaption,
          slug: recallSlug(row),
          hazardTexts: listed?.hazard ? [listed.hazard] : [],
          hazardTags: [],
          // Derived here rather than stored at ingest: recomputed on every build, so a change
          // to PRODUCT_TYPES reaches every recall without a migration or a wide re-ingest.
          productTypes: productTypes({
            title,
            productNames: row.productIdentifiers.map(product => product.name),
            description: row.description,
          }).map(slug => ({ slug, label: productTypeLabel(slug) })),
          remedyOptions: note?.remedy ?? listed?.remedyOptions ?? [],
          note,
        },
      ];
    })
  );

  // A row without its recall is orphaned; there is nothing to attach it to.
  for (const { recallId, name } of hazardRows) {
    const detail = details.get(recallId);
    if (detail && !detail.listed?.hazard) detail.hazardTexts.push(name);
  }
  // Derived on every build, like the product types above.
  for (const detail of details.values()) {
    detail.hazardTags = hazardTags(detail.title, detail.hazardTexts).map(slug => ({
      slug,
      label: hazardLabel(slug),
    }));
  }

  for (const { recallId, option } of optionRows) {
    const detail = details.get(recallId);
    if (!detail || detail.note || detail.listed?.remedyOptions) continue;
    if (!detail.remedyOptions.includes(option)) detail.remedyOptions.push(option);
  }
  for (const detail of details.values()) detail.remedyOptions = remedyWords(detail.remedyOptions);

  // recallDate is an ISO string, so a string compare is already chronological. Ties fall
  // back to the ID so the order is stable between builds.
  return [...details.values()].sort(
    (a, b) => b.recallDate.localeCompare(a.recallDate) || b.recallId - a.recallId
  );
}

/**
 * What a list row needs: enough to recognise a product and see the remedy options at a glance.
 * Nothing more, since the search page sends these to the browser. The remedy paragraph is left
 * out: rows show only the options, and the recall page carries the full text.
 */
export type RecallSummary = {
  recallId: number;
  slug: string;
  title: string;
  recallDate: string;
  /**
   * Formatted at build time, not in the browser: a client-side format would use the
   * visitor's time zone and could disagree with the server-rendered HTML on hydration.
   */
  dateLabel: string;
  imageUrl: string | null;
  imageAlt: string;
  remedyOptions: string[];
  hazardTags: { slug: string; label: string }[];
  productTypes: { slug: string; label: string }[];
  /**
   * The row's heading and model line, worked out at build time. The search island receives
   * these as props and in the search index file, so sending the results rather than every
   * product identifier keeps recalls that list hundreds of models from bloating both. The
   * full identifiers stay in the search text, so every model can still be found.
   */
  heading: { text: string; more: number };
  models: { text: string; more: number };
};

/**
 * List rows of NHTSA recalls, which never have photos, show this illustration instead. Only
 * the lists use it: the recall page shows no photo rather than a picture of some other seat.
 */
export const CAR_SEAT_ILLUSTRATION = '/images/car-seat.webp';

export function toRecallSummary(detail: RecallDetail): RecallSummary {
  const photo = detail.thumbnailUrl ?? detail.imageUrl;
  const illustrated = !photo && detail.source === 'nhtsa';
  return {
    recallId: detail.recallId,
    slug: detail.slug,
    title: detail.title,
    recallDate: detail.recallDate,
    dateLabel: formatRecallDate(detail.recallDate),
    imageUrl: illustrated ? withBase(CAR_SEAT_ILLUSTRATION) : photo,
    // Empty for the illustration: it is decoration, not a picture of the recalled seat.
    imageAlt: illustrated ? '' : detail.imageCaption || detail.title,
    remedyOptions: detail.remedyOptions,
    hazardTags: detail.hazardTags,
    productTypes: detail.productTypes,
    heading: productHeading(detail.productIdentifiers),
    models: summarizeModels(detail.productIdentifiers),
  };
}

/**
 * When each agency's data was last refreshed: every ingest run stamps lastSeen on the recalls it
 * sees, so the newest stamp is the last run that worked. Null for an agency with no recalls.
 */
export function lastUpdatedBySource(
  details: Pick<RecallDetail, 'source' | 'lastSeen'>[]
): Record<RecallSource, string | null> {
  const latest: Record<RecallSource, string | null> = { cpsc: null, nhtsa: null };
  for (const { source, lastSeen } of details) {
    // ISO strings, so the string max is the latest time.
    const newest = latest[source];
    if (newest === null || lastSeen > newest) latest[source] = lastSeen;
  }
  return latest;
}

/**
 * Throws when a CI build finds no recalls, so an empty site is never published over the live
 * one. Local builds against an empty database still succeed and show the empty states.
 */
export function assertRecallsLoaded(details: RecallDetail[], ci = Boolean(process.env.CI)) {
  if (ci && details.length === 0) {
    throw new Error(
      'The recall database returned no recalls. Refusing to build an empty site in CI; ' +
        'check the database secrets and that the ingest has run.'
    );
  }
  return details;
}

import { appendFileSync } from 'node:fs';
import {
  hazardMentionsChildren,
  isChildProduct,
  isUnsorted,
  productTypeLabel,
  productTypes,
  type RecallItem,
} from '../src/lib/recalls';

/** How far back the review lists reach, so each recall is listed for a week. */
export const REVIEW_DAYS = 7;

/** The recalls dated within the last REVIEW_DAYS that pass a test, newest first. */
function recent(items: RecallItem[], test: (item: RecallItem) => boolean, today: Date) {
  const since = new Date(today);
  since.setUTCDate(today.getUTCDate() - REVIEW_DAYS);
  const cutoff = since.toISOString().slice(0, 10);
  return items
    .filter(item => item.RecallDate.slice(0, 10) >= cutoff && test(item))
    .sort((a, b) => b.RecallDate.localeCompare(a.RecallDate));
}

/**
 * Recent rejected recalls whose hazard text names children: where a children's product the filter
 * missed would hide. Most are household products (lighters, coin-battery lights) and need nothing;
 * one that is a children's product means a keyword, product type or rule is missing from
 * src/lib/recalls.ts.
 */
export function rejectsForReview(items: RecallItem[], today = new Date()): RecallItem[] {
  return recent(items, item => !isChildProduct(item) && hazardMentionsChildren(item), today);
}

const typesOf = (item: RecallItem) =>
  productTypes({
    title: item.Title,
    productNames: (item.Products ?? []).map(product => product.Name ?? null),
    description: item.Description ?? null,
  });

/**
 * Recent recalls the site keeps that no product type claims, or only "Other toys". They can be
 * found by search but not by browsing, until PRODUCT_FAMILIES in src/lib/recalls.ts has a term for
 * them; the next build then sorts them and any older ones like them.
 */
export function unsortedForReview(items: RecallItem[], today = new Date()): RecallItem[] {
  return recent(items, item => isChildProduct(item) && isUnsorted(typesOf(item)), today);
}

/**
 * Prints a review list to the log and, on GitHub Actions, to the run's summary page, where
 * it can be skimmed without opening the log.
 */
function report(
  heading: string,
  advice: string,
  items: RecallItem[],
  summaryFile: string | undefined,
  note: (item: RecallItem) => string = () => ''
) {
  console.log(heading);
  for (const r of items) console.log(`  ${r.RecallDate.slice(0, 10)}  ${r.Title}${note(r)}`);
  if (!summaryFile) return;
  const rows = items.map(
    r => `- ${r.RecallDate.slice(0, 10)} ${r.URL ? `[${r.Title}](${r.URL})` : r.Title}${note(r)}`
  );
  appendFileSync(summaryFile, [`### ${heading}`, '', advice, '', ...rows, '', ''].join('\n'));
}

export function reportRejects(
  rejects: RecallItem[],
  summaryFile = process.env.GITHUB_STEP_SUMMARY
) {
  report(
    `Rejected recalls from the last ${REVIEW_DAYS} days whose hazard mentions children: ${rejects.length}`,
    "Skim for children's products the filter missed. Household products here need nothing.",
    rejects,
    summaryFile
  );
}

export function reportUnsorted(
  unsorted: RecallItem[],
  summaryFile = process.env.GITHUB_STEP_SUMMARY
) {
  report(
    `Recalls from the last ${REVIEW_DAYS} days that fit no product type: ${unsorted.length}`,
    'Add a term to `PRODUCT_FAMILIES` in `src/lib/recalls.ts` for any that belongs with others. ' +
      'The next build sorts it; one-off products need nothing.',
    unsorted,
    summaryFile,
    item => ` (${typesOf(item).map(productTypeLabel).join(', ') || 'no type'})`
  );
}

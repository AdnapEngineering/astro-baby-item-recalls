import { appendFileSync } from 'node:fs';
import { hazardMentionsChildren, isChildProduct, type RecallItem } from '../src/lib/recalls';

/** How far back the review list reaches, so each rejected recall is listed for a week. */
export const REVIEW_DAYS = 7;

/**
 * Rejected recalls dated within the last REVIEW_DAYS whose hazard text names children: where
 * a children's product the filter missed would hide. Most are household products (lighters,
 * coin-battery lights) and need nothing; one that is a children's product means a keyword,
 * product type or rule is missing from src/lib/recalls.ts.
 */
export function rejectsForReview(items: RecallItem[], today = new Date()): RecallItem[] {
  const since = new Date(today);
  since.setUTCDate(today.getUTCDate() - REVIEW_DAYS);
  const cutoff = since.toISOString().slice(0, 10);
  return items
    .filter(
      item =>
        item.RecallDate.slice(0, 10) >= cutoff &&
        !isChildProduct(item) &&
        hazardMentionsChildren(item)
    )
    .sort((a, b) => b.RecallDate.localeCompare(a.RecallDate));
}

/**
 * Prints the review list to the log and, on GitHub Actions, to the run's summary page, where
 * it can be skimmed without opening the log.
 */
export function reportRejects(
  rejects: RecallItem[],
  summaryFile = process.env.GITHUB_STEP_SUMMARY
) {
  const heading = `Rejected recalls from the last ${REVIEW_DAYS} days whose hazard mentions children: ${rejects.length}`;
  console.log(heading);
  for (const r of rejects) console.log(`  ${r.RecallDate.slice(0, 10)}  ${r.Title}`);
  if (!summaryFile) return;
  const rows = rejects.map(
    r => `- ${r.RecallDate.slice(0, 10)} ${r.URL ? `[${r.Title}](${r.URL})` : r.Title}`
  );
  appendFileSync(
    summaryFile,
    [
      `### ${heading}`,
      '',
      "Skim for children's products the filter missed. Household products here need nothing.",
      '',
      ...rows,
      '',
    ].join('\n')
  );
}

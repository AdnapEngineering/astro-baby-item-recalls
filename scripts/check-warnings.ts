import { appendFileSync, readFileSync } from 'node:fs';
import { plainText, readCpscFile } from '../src/lib/cpsc-file';
import { RECALL_NOTES, SETTLED_WARNINGS } from '../src/lib/recall-notes';
import { CPSC_MIN_RECALL_DATE, isChildProduct } from '../src/lib/recalls';
import { downloadCpscFile } from './recall-list';

// Finds the next refund that has ended. When a company stops giving the refund it agreed to, CPSC
// may only say so in a new warning, while the recall goes on offering it. This lists the warnings
// that mention a recall and that nobody has settled in src/lib/recall-notes.ts, and fails if there
// are any. Someone has to read them: many are about a product that was never recalled.
//
// WARNINGS_CSV points at a local copy of the file instead of downloading it.

const WARNINGS_URL =
  'https://www.cpsc.gov/s3fs-public/recall-data/product_safety_warning_listing.csv';

const COLUMNS = [
  'Product Safety Warning Number',
  'Product Safety Warning Date',
  'Product Safety Warning Title',
  'Name of product',
  'Description',
  'Hazard Description',
  'Consumer Action',
] as const;

/** The file had 401 rows on 2026-12-21 and only grows, so far fewer means a broken file. */
const MIN_ROWS = 350;

/**
 * Words that say there is no recall, as most warnings do: "has not agreed to recall these", "is
 * unable to conduct a recall", "requested that Acme recall the chairs". Not when it is "the recall"
 * or "its recall", which there must be then: "is not honoring the recall".
 */
const NO_RECALL =
  /\b(?:not|neither|unable|unwilling|unresponsive|refus\w*|request\w*|pursu\w*|press\w*)\b(?:(?!recall)[^,;])*(?<!\b(?:the|that|this|its|their) )recall(?:ing)?\b/gi;
/** From the advice on throwing batteries away that many warnings end with. */
const BATTERIES = /\brecalled (?:lithium(?:-ion)? )?batter(?:y|ies)\b/gi;

/**
 * The first sentence that speaks of a recall as something that happened, if there is one. Anything
 * that is not plainly the opposite counts: CPSC has put it differently almost every time, and a
 * sentence too many costs a minute, while a missed one leaves a page offering a refund that is gone.
 */
export function earlierRecall(text: string): string | undefined {
  return text
    .split(/(?<=[.!?])\s*(?=[A-Z“"])/)
    .find(sentence => /recall/i.test(sentence.replace(NO_RECALL, '').replace(BATTERIES, '')));
}

/** Warnings about children's products that mention a recall, less those with a note or a reason. */
export function warningsToSettle(csv: string, notes = RECALL_NOTES, settled = SETTLED_WARNINGS) {
  const done = new Set([
    ...Object.values(notes).map(({ warning }) => warning?.number),
    ...Object.keys(settled),
  ]);
  return readCpscFile(csv, COLUMNS, MIN_ROWS).flatMap(row => {
    const number = row['Product Safety Warning Number'].trim();
    const date = plainText(row['Product Safety Warning Date']);
    // The site has no recalls from before then. A date that cannot be read is not before anything.
    if (done.has(number) || Date.parse(date) < Date.parse(CPSC_MIN_RECALL_DATE)) return [];
    const title = plainText(row['Product Safety Warning Title']);
    const description = plainText(row['Description']);
    const sentence = [title, description, plainText(row['Consumer Action'])]
      .map(earlierRecall)
      .find(Boolean);
    const isForChildren = isChildProduct({
      RecallNumber: null,
      Title: title,
      Description: description,
      Products: [{ Name: plainText(row['Name of product']) }],
      Hazards: [{ Name: plainText(row['Hazard Description']) }],
    });
    return sentence && isForChildren ? [{ number, date, title, sentence }] : [];
  });
}

async function main() {
  const file = process.env.WARNINGS_CSV?.trim();
  const found = warningsToSettle(
    file ? readFileSync(file, 'utf8') : await downloadCpscFile(WARNINGS_URL)
  );
  const report = [
    `### Warnings that mention a recall and are not settled: ${found.length}`,
    ...(found.length
      ? [
          'Read each one on cpsc.gov. In `src/lib/recall-notes.ts`, add a note if it changes what a ' +
            'recall on this site offers, or a line in `SETTLED_WARNINGS` saying why it does not.',
        ]
      : []),
    ...found.map(w => `- **${w.number}** (${w.date}) ${w.title}: “${w.sentence}”`),
  ].join('\n\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
  if (!found.length) return;
  // An annotation, so that the run's page names them at the top.
  console.log(
    `::error title=Warnings to settle::${found.map(({ number }) => number).join(', ')}. ` +
      'See the summary of this run.'
  );
  process.exitCode = 1;
}

// Only when run by itself: the tests import the functions above.
if (import.meta.filename === process.argv[1]) await main();

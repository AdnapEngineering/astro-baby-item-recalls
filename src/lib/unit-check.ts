import type { RecallRow } from '../db/schema';
import { parseContactSegments, type ContactSegment } from './contact';
import { missingList, sentenceUses, splitSentences } from './notice-sentences';

/** A sentence longer than this is a table CPSC sent as text, too long to read in the card. */
const LIST_WORDS = 60;
/** A notice with more useful text than this is printed whole, in its own order. */
const LONG_WORDS = 150;
const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** What the "Is yours included?" card shows. Its parts hold the whole description, each word once. */
export type UnitCheck = {
  /**
   * found: the notice gives a number, a date or a model. none: it gives none of them.
   * missing-list: it announces a list of numbers that did not come with it.
   * report: a car seat notice that leaves the models to the maker's report.
   * long: too much for a card, so the whole description is in `lists`.
   */
  state: 'found' | 'none' | 'missing-list' | 'report' | 'long';
  /** Sentences that help to compare a unit with the notice, in the notice's order. */
  sentences: string[];
  /** What is too long for the card: tables sent as one run of text, or the whole of a long notice. */
  lists: string[];
  /** The other sentences, in the notice's order. */
  rest: string;
  /** Where and when it was sold, unless that is too long for the card. */
  sold: string | null;
};

/** Sorts a recall's description by what helps to tell whether one unit is part of the recall. */
export function unitCheck({
  description,
  productIdentifiers,
  soldAt,
  source,
}: Pick<RecallRow, 'description' | 'productIdentifiers' | 'soldAt' | 'source'>): UnitCheck {
  const notice = description ?? '';
  const all = splitSentences(notice).map(text => ({ text, uses: sentenceUses(text) }));
  const useful = all.filter(({ uses }) => uses.length).map(({ text }) => text);
  const sentences = useful.filter(text => countWords(text) <= LIST_WORDS);
  const sold = soldAt && countWords(soldAt) <= LIST_WORDS ? soldAt : null;
  if (countWords(sentences.join(' ')) > LONG_WORDS)
    return { state: 'long', sentences: [], lists: [notice], rest: '', sold };

  let state: UnitCheck['state'] = 'none';
  if (source === 'nhtsa' && /\b(?:recall report|affected products attachment)\b/i.test(notice))
    state = 'report';
  else if (missingList(all.map(({ text }) => text))) state = 'missing-list';
  else if (
    all.some(({ uses }) => uses.includes('number') || uses.includes('date')) ||
    productIdentifiers.some(({ model }) => model)
  )
    state = 'found';
  return {
    state,
    sentences,
    lists: useful.filter(text => countWords(text) > LIST_WORDS),
    rest: all.flatMap(({ text, uses }) => (uses.length ? [] : [text])).join(' '),
    sold,
  };
}

/** The first way to reach the company in these texts: a phone number, or else an email or a site. */
export function firstContact(
  ...texts: (string | null)[]
): Exclude<ContactSegment, { type: 'text' }> | undefined {
  const links = texts
    .flatMap(text => parseContactSegments(text ?? ''))
    .filter(segment => segment.type !== 'text');
  return links.find(link => link.type === 'phone') ?? links[0];
}

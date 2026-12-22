import type { RecallSummary } from './recall-details';

// The search island imports this module, so it must not import anything at runtime: a value
// import of recall-details.ts would pull recalls.ts, with zod and the keyword tables, into the
// browser bundle (search.test.ts checks). Entries are built by search-index.ts at build time.

/** A list row plus the lowercased text it can be found by, beyond what the row itself says. */
export type SearchEntry = RecallSummary & { text: string };

export const REMEDIES = ['Refund', 'Repair', 'Replace'] as const;

/** Whether two words differ by at most one inserted, dropped, changed or swapped letter. */
export function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return true;
  if (
    a.length === b.length &&
    a[i] === b[i + 1] &&
    a[i + 1] === b[i] &&
    a.slice(i + 2) === b.slice(i + 2)
  )
    return true;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

// ---------- What a query looks for ----------

/** Names for one product. Typing any of them finds them all. */
const SAME_PRODUCT = [
  ['play yard', 'playard', 'playpen', 'pack n play', 'pack and play', 'pack play'],
  ['stroller', 'pram', 'pushchair'],
  ['pacifier', 'binky'],
  ['diaper', 'nappy'],
  ['pajama', 'pyjama'],
  ['bike', 'bicycle'],
  ['tricycle', 'trike'],
];
/** One way only, as these mean other things too: "stroller" must not find a dune buggy. */
const ALSO_FINDS = [
  ['bed', 'bedside', 'bedding'],
  ['buggy', 'stroller'],
  ['cot', 'crib'],
  ['dummy', 'pacifier'],
  ['rocker', 'rocking chair'],
  ['sling', 'carrier'],
  ['soother', 'pacifier'],
];

/**
 * Left out of a query, since a recall for "crib with drawer" may say neither "with" nor "a", and
 * of the prose in the index (searchableProse). A word dropped there has to be dropped here.
 */
export const FILLER = new Set(
  'a an and are by for from has have in my n of on or that the these this to was were which with'.split(
    ' '
  )
);
/**
 * Not required once something else is typed. Every recall here is of a children's product, but
 * not every one says so, and "baby gate" has to find those too.
 */
const AUDIENCE = new Set(
  'baby babies child children childrens infant infants kid kids newborn toddler toddlers youth'.split(
    ' '
  )
);

/** Lowercase words with one space between, no accents or apostrophes: "Carter's" → "carters". */
const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\p{M}'’]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** A word with its likely singular and plural. A wrong guess ("batterie") just matches nothing. */
function forms(word: string): string[] {
  if (/ies$/.test(word)) return [word, word.slice(0, -1), `${word.slice(0, -3)}y`];
  if (/(?:ss|sh|ch|x)es$/.test(word)) return [word, word.slice(0, -2)];
  if (/(?:ss|sh|ch|x)$/.test(word)) return [word, `${word}es`];
  if (/s$/.test(word)) return word.length > 3 ? [word, word.slice(0, -1)] : [word];
  return [word, `${word}s`, ...(/[^aeiou]y$/.test(word) ? [`${word.slice(0, -1)}ies`] : [])];
}

const spaceless = (text: string) => text.replaceAll(' ', '');

/** What to look for in place of a name, by the name in any number and without its spaces. */
const SYNONYMS = new Map<string, string[]>();
for (const names of [...SAME_PRODUCT, ...ALSO_FINDS]) {
  // "playyard" as well as "play yard", singular and plural.
  const found = names.flatMap(name => [name, spaceless(name)].flatMap(forms));
  const typed = ALSO_FINDS.includes(names) ? names.slice(0, 1) : names;
  for (const name of typed) for (const form of forms(spaceless(name))) SYNONYMS.set(form, found);
}

// Text is folded with a space at each end, so " car" finds words starting with "car" and " car "
// the word itself.
type Text = { spaced: string; compact: string; words?: string[] };
type Test = (text: Text) => boolean;

const hasAny =
  (strings: string[]): Test =>
  ({ spaced }) =>
    strings.some(string => spaced.includes(string));

/** A model number or part of one, wherever it is and however it is spaced: "IS204", "IS-204". */
const hasNumber =
  (term: string): Test =>
  ({ spaced, compact }) =>
    spaced.includes(term) || (term.length >= 4 && compact.includes(term));

const singular = (word: string) => word.replace(/s$/, '');
const hasTypoOf =
  (term: string): Test =>
  text =>
    (text.words ??= text.spaced.split(' ').filter(word => /^[a-z]{4,}$/.test(word))).some(word =>
      withinOneEdit(singular(term), singular(word))
    );

/** One test per word or product name typed; a recall has to pass them all. */
function queryTests(query: string, isFound: (test: Test) => boolean): Test[] {
  const typed = fold(query)
    .split(' ')
    .filter(word => word && !FILLER.has(word));
  const tests: Test[] = [];
  const terms: string[] = [];
  for (let i = 0; i < typed.length; i++) {
    // A name of several words, such as "pack [and] play", is looked for whole.
    const name = [typed[i]!, typed[i + 1]].join('');
    const names = typed[i + 1] && SYNONYMS.get(name);
    if (names) {
      tests.push(hasAny(names.map(found => ` ${found} `)));
      i++;
    } else terms.push(typed[i]!);
  }

  const required = tests.length > 0 || terms.some(term => !AUDIENCE.has(term));
  terms.forEach((term, i) => {
    if (required && AUDIENCE.has(term)) return;
    // "high chair" also finds "highchair", and "AC 123" finds "AC123".
    const pairs = [terms[i - 1] && terms[i - 1]! + term, terms[i + 1] && term + terms[i + 1]!]
      .filter(pair => pair !== undefined)
      .map(pair => (/\d/.test(pair) ? hasNumber(pair) : hasAny([` ${pair}`])));
    const orPairs =
      (test: Test): Test =>
      text =>
        test(text) || pairs.some(pair => pair(text));

    if (/\d/.test(term)) {
      tests.push(orPairs(hasNumber(term)));
      return;
    }
    const names = [...forms(term), ...(SYNONYMS.get(term) ?? [])];
    const word = hasAny(names.map(name => ` ${name} `));
    // Short words start too many others: "car" is not "carrier", nor "hat" "hatch". Until one is
    // a whole word somewhere, it is taken as the start of a word still being typed.
    if (term.length <= 3 && isFound(word)) {
      tests.push(orPairs(word));
      return;
    }
    // "carseat" also finds "car seat". Two letters a side, or "cart" would find "car that".
    const starts = [` ${term}`];
    for (let at = 2; at <= term.length - 2; at++)
      starts.push(` ${term.slice(0, at)} ${term.slice(at)}`);
    const start = hasAny(starts);
    const found = orPairs(text => word(text) || start(text));
    // Only a word no recall has is taken for a typo, so "dresses" does not find dressers.
    const isTypo = /^[a-z]{5,}$/.test(term) && !isFound(found);
    tests.push(isTypo ? orPairs(hasTypoOf(term)) : found);
  });
  return tests;
}

// ---------- Where it is found ----------

/** An entry's text, best place to be found first: its name, the rest, its categories' names. */
const textCache = new WeakMap<SearchEntry, [Text, Text, Text]>();

/** `compact` is only for model numbers, so it is made when one is first looked for. */
function toText(text: string): Text {
  const folded = fold(text);
  let compact: string | undefined;
  return {
    spaced: ` ${folded} `,
    get compact() {
      return (compact ??= spaceless(folded));
    },
  };
}

function entryTexts(entry: SearchEntry): [Text, Text, Text] {
  let texts = textCache.get(entry);
  if (!texts) {
    // "Bouncers, swings & walkers" makes "walker" find every bouncer, which is worth listing, but
    // after the walkers.
    const labels = [...entry.hazardTags, ...entry.productTypes].map(({ label }) => label).join(' ');
    texts = [toText(`${entry.title} ${entry.heading.text}`), toText(entry.text), toText(labels)];
    textCache.set(entry, texts);
  }
  return texts;
}

/** The longest that prepareSearch works at a time, so that a tap or a letter never waits for it. */
const SLICE_MS = 8;

/**
 * Gets every entry's text ready in the background, a little at a time. Otherwise the first letter
 * typed waits for all of them, over a second on a slow phone. Returns a function that stops it.
 */
export function prepareSearch(entries: SearchEntry[]): () => void {
  let next = 0;
  const work = () => {
    const end = performance.now() + SLICE_MS;
    while (next < entries.length && performance.now() < end) entryTexts(entries[next++]!);
    if (next < entries.length) timer = setTimeout(work);
  };
  let timer = setTimeout(work);
  return () => clearTimeout(timer);
}

/**
 * The entries matching every word typed, in any order, and the filters given. Entries that say it
 * in their name come first, then those that say it elsewhere, then those only in a category named
 * for it, each in the order of `entries`. Without a query that order is unchanged. `types` are the
 * product types to keep: one, or all of a family's.
 */
export function filterRecalls(
  entries: SearchEntry[],
  query: string,
  hazard: string | null = null,
  types: string[] | null = null,
  remedy: string | null = null
): SearchEntry[] {
  const tests = queryTests(query, test => entries.some(entry => entryTexts(entry).some(test)));
  const ranked: SearchEntry[][] = [[], [], []];
  for (const entry of entries) {
    if (
      (hazard && !entry.hazardTags.some(tag => tag.slug === hazard)) ||
      (types && !entry.productTypes.some(t => types.includes(t.slug))) ||
      (remedy && !entry.remedyOptions.includes(remedy))
    )
      continue;
    // As good as the word found in the worst place; an empty query ranks everything first.
    const places = tests.map(test => entryTexts(entry).findIndex(test));
    if (!places.includes(-1)) ranked[Math.max(0, ...places)]!.push(entry);
  }
  return ranked.flat();
}

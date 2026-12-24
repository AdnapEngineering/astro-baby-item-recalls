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
export const SAME_PRODUCT = [
  ['play yard', 'playard', 'playpen', 'pack n play', 'pack and play', 'pack play'],
  ['stroller', 'pram', 'pushchair'],
  ['pacifier', 'binky', 'paci'],
  ['diaper', 'nappy'],
  ['pajama', 'pyjama', 'pjs', 'jammies'],
  ['bouncer', 'bouncy seat', 'bouncy chair'],
  ['atv', 'all terrain vehicle', 'four wheeler', 'quad bike'],
  ['bedside sleeper', 'co sleeper'],
  ['footed', 'footie'],
  ['bookcase', 'bookshelf'],
  ['bike', 'bicycle'],
  ['tricycle', 'trike'],
];
/** One way only, as these mean other things too: "stroller" must not find a dune buggy. */
export const ALSO_FINDS = [
  ['armoire', 'wardrobe', 'dresser'],
  ['bath chair', 'bath seat'],
  ['bath ring', 'bath seat'],
  ['bed', 'bedside', 'bedding'],
  ['buggy', 'stroller'],
  ['cot', 'crib'],
  ['dirt bike', 'motorcycle'],
  ['door jumper', 'baby jumper', 'infant jumper'],
  ['dummy', 'pacifier'],
  ['exersaucer', 'activity center'],
  ['hoodie', 'hooded'],
  ['jumperoo', 'jumparoo', 'baby jumper', 'infant jumper', 'activity center'],
  ['magnetic tile', 'magnetic building', 'magnetic block', 'magnetic cube'],
  ['moses basket', 'bassinet'],
  ['onesie', 'bodysuit', 'romper', 'one piece'],
  ['rocker', 'rocking chair'],
  ['sling', 'carrier'],
  ['soother', 'pacifier'],
  ['stair gate', 'safety gate', 'baby gate'],
  ['stuffed animal', 'stuffed toy', 'plush'],
  ['wardrobe', 'armoire', 'dresser'],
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

/** Every way to write some names: "playyard" as well as "play yard", singular and plural. */
const spellingsOf = (names: string[]) =>
  names.flatMap(name => [name, spaceless(name)].flatMap(forms));

/** What to look for in place of a name, by the name in any number and without its spaces. */
const SYNONYMS = new Map<string, string[]>();
for (const names of [...SAME_PRODUCT, ...ALSO_FINDS]) {
  const found = spellingsOf(names);
  const typed = ALSO_FINDS.includes(names) ? names.slice(0, 1) : names;
  for (const name of typed) for (const form of forms(spaceless(name))) SYNONYMS.set(form, found);
}

/**
 * The other names of the products a text names, without spaces, for My gear. Only names that mean
 * the same: by the one-way ones a carrier would be a sling.
 */
export function sameProduct(text: string): string[] {
  const words = fold(text)
    .split(' ')
    .filter(word => !FILLER.has(word));
  return SAME_PRODUCT.filter(names =>
    spellingsOf(names).some(name => ` ${words.join(' ')} `.includes(` ${name} `))
  )
    .flat()
    .map(spaceless);
}

// ---------- Where words are ----------

// Text is folded with a space at each end, so " car" finds words starting with "car" and " car "
// the word itself.
type Text = { spaced: string; compact: string };

// The places an entry can have a word, best first: 0 its name, 2 its text, 4 its categories' names,
// and one more for only the start of a word there, as "crib" in "Criblike play yard". "Bouncers,
// swings & walkers" makes "walker" find every bouncer, which is worth listing, but after the walkers.
const NAME = 0;
const CATEGORY = 4;
const MISSING = 6;
/** How many texts an entry has: those three. */
const TEXTS = 3;

/**
 * What an entry's title and name say about it: who recalled it, and which products it is. `types`
 * are the products its categories name.
 */
type Naming = { by: string; name: string; products: string; types: string };

type Index = {
  entries: SearchEntry[];
  /** By place, for each entry so far. */
  texts: [Text, Text, Text][];
  /** Read through namingOf. */
  namings: Naming[];
  /** Where each word is: an entry's position times TEXTS, plus which of them. */
  words: Map<string, number[]>;
  /** The words in order, to find those that start with what is typed. Made once all are in. */
  sorted?: string[];
};
const indexes = new WeakMap<SearchEntry[], Index>();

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

/**
 * The products a name lists, each ending in "|": " baby swings| rocker|". Without what they are for
 * or come with, as "Fans for Cribs" are not cribs. The last word of each says what it is, so a
 * count, a size or "sets" after it is dropped.
 */
const productsIn = (name: string): string =>
  name
    .replace(/\([^)]*\)?/g, ' ')
    .split(/\b(?:for|with|included|sold|used|recalled|due|because|violat\w*)\b/i)[0]!
    .split(/[,;&/]|\band\b/i)
    .map(part => ` ${fold(part).replace(/(?: (?:sets?|kits?|packs?|models?|\S*\d\S*))+$/, '')}|`)
    .join('');

/** Worked out when first asked for, which for most entries is never. */
const namingOf = ({ entries, namings }: Index, at: number) =>
  (namings[at] ??= toNaming(entries[at]!));

function toNaming({ title, heading, productTypes }: SearchEntry): Naming {
  const by =
    /recalled by (.*?)(?: due\b| because\b|;|$)/i.exec(title) ?? /^(.*?)\brecalls\b/i.exec(title);
  // A car seat's name is only its brand and model, but its title ends "recalls … car seats".
  const recalled = title.replace(/^.*?\brecalls\s/i, '');
  return {
    by: ` ${fold(by?.[1] ?? '')} `,
    name: ` ${fold(heading.text)} `,
    products: productsIn(heading.text) + productsIn(recalled),
    types: productTypes.map(({ label }) => productsIn(label)).join(''),
  };
}

function addEntry({ texts, words }: Index, entry: SearchEntry) {
  const { title, heading, text, hazardTags, productTypes } = entry;
  const labels = [...hazardTags, ...productTypes].map(({ label }) => label).join(' ');
  const places: Index['texts'][number] = [
    toText(`${title} ${heading.text}`),
    toText(text),
    toText(labels),
  ];
  places.forEach(({ spaced }, i) => {
    const at = texts.length * TEXTS + i;
    for (const word of spaced.trim().split(' ')) {
      const found = words.get(word);
      if (!found) words.set(word, [at]);
      else if (found.at(-1) !== at) found.push(at);
    }
  });
  texts.push(places);
}

/** Indexes the entries not yet done, as many as `hasTime` allows. */
function indexOf(entries: SearchEntry[], hasTime = () => true): Index {
  let index = indexes.get(entries);
  if (!index) indexes.set(entries, (index = { entries, texts: [], namings: [], words: new Map() }));
  while (index.texts.length < entries.length && hasTime())
    addEntry(index, entries[index.texts.length]!);
  return index;
}

/** The longest that prepareSearch works at a time, so that a tap or a letter never waits for it. */
const SLICE_MS = 8;

/**
 * Indexes the entries in the background, a little at a time. Otherwise the first letter typed waits
 * for all of them, over a second on a slow phone. Returns a function that stops it.
 */
export function prepareSearch(entries: SearchEntry[]): () => void {
  const work = () => {
    const end = performance.now() + SLICE_MS;
    const { texts } = indexOf(entries, () => performance.now() < end);
    if (texts.length < entries.length) timer = setTimeout(work);
  };
  let timer = setTimeout(work);
  return () => clearTimeout(timer);
}

/** The words that start with this. */
function startingWith(index: Index, start: string): string[] {
  const sorted = (index.sorted ??= [...index.words.keys()].sort());
  let from = 0;
  for (let to = sorted.length; from < to;) {
    const middle = (from + to) >> 1;
    if (sorted[middle]! < start) from = middle + 1;
    else to = middle;
  }
  let end = from;
  while (sorted[end]?.startsWith(start)) end++;
  return sorted.slice(from, end);
}

/** Notes which entries have a word or phrase, whole or, for `isStart`, as the start of one. */
function find(index: Index, places: Uint8Array, name: string, isStart = false) {
  const first = name.split(' ')[0]!;
  const isPhrase = name.includes(' ');
  const phrase = ` ${name}${isStart ? '' : ' '}`;
  for (const word of isStart && !isPhrase ? startingWith(index, name) : [first])
    for (const at of index.words.get(word) ?? []) {
      const entry = Math.floor(at / TEXTS);
      const i = at % TEXTS;
      const place = i * 2 + (isStart ? 1 : 0);
      if (place < places[entry]! && (!isPhrase || index.texts[entry]![i]!.spaced.includes(phrase)))
        places[entry] = place;
    }
}

/** A model number or part of one, wherever it is and however it is spaced: "IS204", "IS-204". */
function findNumber({ texts }: Index, places: Uint8Array, number: string) {
  texts.forEach((text, entry) => {
    const i = text.findIndex(
      ({ spaced, compact }) =>
        spaced.includes(number) || (number.length >= 4 && compact.includes(number))
    );
    if (i >= 0) places[entry] = Math.min(places[entry]!, i * 2);
  });
}

// ---------- What was typed ----------

/** A word or product name typed. */
type Term = {
  word: string;
  /** Its forms and its other names. */
  names: string[];
  /** The best place each entry has it in. */
  places: Uint8Array;
};

function toTerm(index: Index, word: string, names: string[]): Term {
  const places = new Uint8Array(index.texts.length).fill(MISSING);
  // "Tony" is only a guess at "tonies", so it is listed after what was typed.
  const isGuess = (name: string) => word.endsWith('ies') && name.endsWith('y');
  for (const name of names) find(index, places, name, isGuess(name));
  return { word, names, places };
}
/** How many entries have a term. */
const countFound = ({ places }: Term) => places.filter(place => place < MISSING).length;
const isFound = ({ places }: Term) => places.some(place => place < MISSING);

/** One term per word or product name in a query; an entry that matches it has them all. */
function readQuery(index: Index, query: string): Term[] {
  const typed = fold(query)
    .split(' ')
    .filter(word => word && !FILLER.has(word));
  const words: { word: string; names?: string[] }[] = [];
  while (typed.length) {
    // A name of several words, such as "pack [and] play", is looked for whole.
    const size = [3, 2].find(n => typed[n - 1] && SYNONYMS.has(typed.slice(0, n).join(''))) ?? 1;
    const word = typed.splice(0, size).join(' ');
    words.push({ word, names: size > 1 ? SYNONYMS.get(spaceless(word)) : undefined });
  }
  const required = words.some(({ word }) => !AUDIENCE.has(word));
  return words.flatMap(({ word, names }, i) => {
    if (names) return [toTerm(index, word, names)];
    if (required && AUDIENCE.has(word)) return [];
    const [before, after] = [words[i - 1], words[i + 1]];
    // "high chair" also finds "highchair", and "AC 123" finds "AC123".
    const pairs: string[] = [];
    if (before && !before.names) pairs.push(before.word + word);
    if (after && !after.names) pairs.push(word + after.word);
    return [readWord(index, word, pairs)];
  });
}

function readWord(index: Index, word: string, pairs: string[]): Term {
  const isNumber = /\d/.test(word);
  const term = toTerm(index, word, isNumber ? [] : [...forms(word), ...(SYNONYMS.get(word) ?? [])]);
  const { names, places } = term;
  if (isNumber) findNumber(index, places, word);
  // Short words start too many others: "car" is not "carrier", nor "hat" "hatch". Until one is
  // a whole word somewhere, it is taken as the start of a word still being typed.
  else if (word.length > 3 || !isFound(term)) {
    find(index, places, word, true);
    // "carseat" also finds "car seat". Two letters a side, or "cart" would find "car that".
    for (let at = 2; at <= word.length - 2; at++) {
      if (!index.words.has(word.slice(0, at))) continue;
      const split = `${word.slice(0, at)} ${word.slice(at)}`;
      find(index, places, split, true);
      names.push(...forms(split));
    }
  }
  for (const pair of pairs) {
    if (/\d/.test(pair)) findNumber(index, places, pair);
    else find(index, places, pair, true);
    names.push(...forms(pair));
  }
  return term;
}

const BABY = / (?:baby|babies|infants?|newborns?) /;

/**
 * The positions of the entries that have every term, best place first. In each place the product
 * itself comes before what goes with it: cribs, then crib mattresses. A search for a baby's product
 * lifts those named as one, so "baby swing" starts with infant swings, not swing sets.
 */
function matching(index: Index, terms: Term[], forBaby = false): number[] {
  const ranked: number[][] = [];
  index.texts.forEach(([name], entry) => {
    // As good as the word found in the worst place; an empty query ranks everything first.
    const worst = Math.max(NAME, ...terms.map(({ places }) => places[entry]!));
    if (worst === MISSING) return;
    const isProduct = terms.some(
      ({ names, places }) =>
        places[entry] === NAME &&
        names.some(name => namingOf(index, entry).products.includes(` ${name}|`))
    );
    const isFor = !forBaby || BABY.test(name.spaced);
    (ranked[worst * 4 + (isProduct ? 0 : 2) + (isFor ? 0 : 1)] ??= []).push(entry);
  });
  return ranked.flat();
}

// ---------- Typos ----------

/** How many entries have this very word, anywhere or, for `isName`, in their name. */
function count({ words }: Index, word: string, isName = false): number {
  const found = (words.get(word) ?? []).filter(at => !isName || at % TEXTS === NAME);
  return new Set(found.map(at => Math.floor(at / TEXTS))).size;
}
const singular = (word: string) => word.replace(/s$/, '');

/**
 * Words spelled nearly like this one, those that name the most recalls first: one letter off or,
 * when none is, two in a long word. Typos seldom change the first letter, and "bumbo" is not
 * "jumbo".
 */
function spellings(index: Index, word: string): string[] {
  if (!/^[a-z]{5,}$/.test(word)) return [];
  const typed = singular(word);
  const starts = [word[0]!, word[1]! + word[0]!];
  const like = [...index.words.keys(), ...SYNONYMS.keys()].filter(
    other =>
      starts.some(start => other.startsWith(start)) &&
      /^[a-z]{4,}$/.test(other) &&
      singular(other) !== typed
  );
  const near = (edits: number) => like.filter(other => isNear(typed, singular(other), edits));
  let found = near(1);
  if (!found.length && word.length >= 8) found = near(2);
  found.sort(
    (a, b) => count(index, b, true) - count(index, a, true) || count(index, b) - count(index, a)
  );
  // Singular and plural find the same, so the page repeats back whichever was typed.
  const asTyped = (other: string) => {
    const form = singular(other) + (word.endsWith('s') ? 's' : '');
    return index.words.has(form) ? form : other;
  };
  return [...new Set(found.map(asTyped))];
}

/** Whether two words differ by at most this many inserted, dropped, changed or swapped letters. */
function isNear(a: string, b: string, edits: number): boolean {
  if (edits === 1) return withinOneEdit(a, b);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return (
    isNear(x.slice(1), y, edits - 1) ||
    isNear(x, y.slice(1), edits - 1) ||
    isNear(x.slice(1), y.slice(1), edits - 1)
  );
}

/** A word in this few entries may be a commoner one misspelled, */
const RARE = 3;
/** when that one is in this many times as many. */
const COMMONER = 4;

/**
 * The query with its typos put right, where the right spelling fits the other words. A word that
 * some recall has is only taken for a typo when nothing matches: one ski boot is by Fischer, and
 * "fischer price" does not mean that. So "dresses" never finds dressers.
 */
function respell(index: Index, query: string): string {
  /** With the first spelling of a word that is right, or unchanged. */
  const change = (word: string, isRight: (terms: Term[], spelling: string) => boolean): string => {
    for (const spelling of spellings(index, word)) {
      const words = query.split(' ').map(other => (other === word ? spelling : other));
      if (isRight(readQuery(index, words.join(' ')), spelling)) return words.join(' ');
    }
    return query;
  };
  const unknown = (terms: Term[]) => terms.filter(term => !isFound(term));

  for (const { word } of unknown(readQuery(index, query))) {
    const { length } = unknown(readQuery(index, query));
    query = change(
      word,
      terms => unknown(terms).length < length && matching(index, terms.filter(isFound)).length > 0
    );
  }
  const terms = readQuery(index, query);
  if (unknown(terms).length || matching(index, terms).length) return query;

  for (const { word } of terms) {
    const uses = count(index, word);
    if (!uses || uses > RARE) continue;
    const changed = change(
      word,
      (terms, spelling) =>
        count(index, spelling) >= uses * COMMONER &&
        !AUDIENCE.has(spelling) &&
        matching(index, terms).some(at => index.texts[at]![NAME].spaced.includes(` ${spelling} `))
    );
    if (changed !== query) return changed;
  }
  return query;
}

// ---------- The closest matches ----------

/** How much a term says about which recall is meant: a maker most, then a rare kind of product. */
function weigh(index: Index, term: Term): number {
  const found = countFound(term);
  const rarity = Math.log(index.texts.length / found);
  // In at least a quarter of the recalls that have the word. A shop seldom recalls what it sells, so
  // "walmart" is no maker.
  const isMostly = (test: (name: string, naming: Naming) => boolean) =>
    term.places.filter(
      (place, at) =>
        place < MISSING && term.names.some(name => test(` ${name}`, namingOf(index, at)))
    ).length >=
    found / 4;
  // The brand is often the first word of the name, or two: "Little Tikes".
  if (isMostly((is, { by, name }) => by.includes(`${is} `) || name.startsWith(`${is} `)))
    return 10 + rarity;
  return isMostly((is, { products, types }) => (products + types).includes(`${is}|`)) ? rarity : 0;
}

/** Two words are one maker or product if recalls keep them side by side, as in "high chair". */
function joined(index: Index, terms: Term[]): Term[] {
  const out: Term[] = [];
  for (const term of terms) {
    const before = out.pop();
    if (before) {
      const word = `${before.word} ${term.word}`;
      const pair = toTerm(index, word, [word, spaceless(word)].flatMap(forms));
      const isPair =
        countFound(pair) >= Math.min(countFound(before), countFound(term)) / 4 &&
        weigh(index, pair) > 0;
      out.push(...(isPair ? [pair] : [before, term]));
    } else out.push(term);
  }
  return out;
}

/**
 * What to look for when no recall has every word: the maker or, without one, the kind of product.
 * Other words decide only when each is in some recall, or "bumbo floor seat" would list whatever
 * says "floor". `others` are the words left out.
 */
function closest(index: Index, query: string) {
  const terms = readQuery(index, query);
  const known = joined(index, terms.filter(isFound));
  const weights = new Map(known.map(term => [term, weigh(index, term)]));
  if (terms.every(isFound) && ![...weights.values()].some(Boolean))
    for (const term of known) weights.set(term, 1 / countFound(term));

  let best = 0;
  let kept: Term[] = [];
  index.entries.forEach((_, at) => {
    const found = known.filter(({ places }) => places[at]! < MISSING);
    const weight = found.reduce((sum, term) => sum + weights.get(term)!, 0);
    if (weight > best) [best, kept] = [weight, found.filter(term => weights.get(term))];
  });

  const words = (terms: Term[]) => terms.map(({ word }) => word);
  return {
    kept: words(kept).join(' '),
    others: new Set([
      ...words(known.filter(term => !kept.includes(term) && term.word.length > 1)),
      // "Evenflow swing": no swing is by Evenflo, but that may still be the brand meant.
      ...words(terms.filter(term => !isFound(term)))
        .flatMap(word => spellings(index, word).slice(0, 1))
        .filter(spelling => count(index, spelling, true)),
    ]),
  };
}

// ---------- What is listed ----------

type Filters = [hazard?: string | null, types?: string[] | null, remedy?: string | null];

/** Whether an entry passes the filters. `types` are the types to keep: one, or all of a family's. */
const passes = (entry: SearchEntry, [hazard, types, remedy]: Filters) =>
  (!hazard || entry.hazardTags.some(tag => tag.slug === hazard)) &&
  (!types || entry.productTypes.some(t => types.includes(t.slug))) &&
  (!remedy || entry.remedyOptions.includes(remedy));

export type Search = {
  /** Whether the recalls match every word typed, the nearest spelling of them, or only some. */
  match: 'every' | 'spelling' | 'some';
  /** The words that the recalls match. */
  words: string;
  /** What to list: the recalls matching those words and the filters. */
  recalls: SearchEntry[];
  /** How many of those have the words themselves. The rest are only in a category that does. */
  named: number;
  /** How many match those words without the filters. */
  total: number;
  /** Words typed that no recall has. */
  missing: string[];
  /** Other words to search for, and how many recalls each finds. */
  others: { word: string; count: number }[];
};

/**
 * What to show for a query: the recalls matching every word or, if there are none at all, the
 * closest ones. Filters never decide that, so "no recall mentions" is always about the whole site.
 */
export function searchRecalls(entries: SearchEntry[], query: string, ...filters: Filters): Search {
  const index = indexOf(entries);
  const lookUp = (words: string) => {
    const terms = readQuery(index, words);
    return { terms, found: matching(index, terms, BABY.test(` ${words} `)) };
  };
  const typed = fold(query);

  let words = respell(index, typed);
  let { terms, found } = lookUp(words);
  let match: Search['match'] = words === typed ? 'every' : 'spelling';
  let others = new Set<string>();
  if (typed && !found.length) {
    match = 'some';
    ({ kept: words, others } = closest(index, words));
    if (words) ({ terms, found } = lookUp(words));
  }
  const listed = found.filter(at => passes(entries[at]!, filters));
  const isNamed = (at: number) => terms.every(({ places }) => places[at]! < CATEGORY);
  return {
    match,
    words,
    recalls: listed.map(at => entries[at]!),
    named: listed.filter(isNamed).length,
    total: found.length,
    missing:
      match === 'some'
        ? readQuery(index, typed).flatMap(term => (isFound(term) ? [] : [term.word]))
        : [],
    others: [...others]
      .map(word => ({ word, count: lookUp(word).found.length }))
      .sort((a, b) => a.count - b.count),
  };
}

/**
 * The entries matching every word typed, in any order, and the filters given. Entries that say it
 * in their name come first, then those that say it elsewhere, then those only in a category named
 * for it; see matching for the order in each. Without a query it is that of `entries`. `types` are
 * the product types to keep: one, or all of a family's.
 */
export function filterRecalls(
  entries: SearchEntry[],
  query: string,
  hazard: string | null = null,
  types: string[] | null = null,
  remedy: string | null = null
): SearchEntry[] {
  const { match, recalls } = searchRecalls(entries, query, hazard, types, remedy);
  return match === 'some' ? [] : recalls;
}

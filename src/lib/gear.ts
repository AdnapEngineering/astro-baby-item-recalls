import { FILLER as UNSEARCHED, sameProduct, withinOneEdit, type SearchEntry } from './search';

// The My Gear island imports this, so like search.ts it must not reach recalls.ts or zod.

/** Something a parent owns. Only the brand is required. */
export type GearItem = { brand: string; product: string; model: string };

/** The most items a list holds, and characters a field keeps, so a shared link stays usable. */
export const MAX_ITEMS = 50;
export const MAX_FIELD = 60;

// ---------- The list in the address ----------
// The list lives after the # so it can be bookmarked or sent to someone, and is never sent to
// the server: #gear=Graco|car seat|SnugRide&gear=…

const tidy = (text: string) =>
  text
    .replace(/[|\s]+/g, ' ')
    .trim()
    .slice(0, MAX_FIELD)
    .trim();

export function gearItem(brand: string, product: string, model: string): GearItem {
  return { brand: tidy(brand), product: tidy(product), model: tidy(model) };
}

/** Identifies an item whatever its capitals, for list keys and spotting duplicates. */
export function gearKey({ brand, product, model }: GearItem): string {
  return [brand, product, model].join('|').toLowerCase();
}

export function formatGear(items: GearItem[]): string {
  return new URLSearchParams(
    items.map(({ brand, product, model }) => ['gear', [brand, product, model].join('|')])
  ).toString();
}

/** The list in `text` (an address's hash, or a saved copy); null when it holds none. */
export function parseGear(text: string): GearItem[] | null {
  const items = new Map<string, GearItem>();
  for (const value of new URLSearchParams(text.replace(/^#/, '')).getAll('gear')) {
    const [brand = '', product = '', model = ''] = value.split('|');
    const item = gearItem(brand, product, model);
    if (item.brand && items.size < MAX_ITEMS) items.set(gearKey(item), item);
  }
  return items.size ? [...items.values()] : null;
}

// ---------- Matching ----------

// Words people add that a recall notice may not use, so they never decide a match.
const COLOURS = new Set(
  (
    'black white gray grey silver gold red blue navy teal green yellow orange purple pink ' +
    'brown beige cream tan ivory natural'
  ).split(' ')
);
const FILLER = new Set(
  (
    'a an the and or of for with in new set pack size small medium large high portable folding ' +
    'convertible adjustable baby babies infant toddler child children childrens kid kids boy ' +
    'boys girl girls'
  ).split(' ')
);
const isColourOrYear = (word: string) => COLOURS.has(word) || /^(?:19|20)\d\d$/.test(word);
const isNoise = (word: string) => FILLER.has(word) || isColourOrYear(word);

/** Lowercase, without accents or apostrophes: "Children's BabyBjörn" → "childrens babybjorn". */
const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\p{M}'’]/gu, '')
    .toLowerCase();
// Without the words the index leaves out, so "Out of the Box" is still found side by side.
const words = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word && !UNSEARCHED.has(word));
/** Space-separated terms with punctuation closed up, so "AC-123" is one term, "ac123". */
const terms = (text: string) =>
  fold(text)
    .split(/\s+/)
    .map(term => term.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);
const singular = (word: string) => (word.length > 3 ? word.replace(/s$/, '') : word);

const sameWord = (a: string, b: string) =>
  a === b ||
  (a.length >= 6 &&
    Math.abs(a.length - b.length) <= 1 &&
    /^\p{L}+$/u.test(a) &&
    withinOneEdit(a, b));

/**
 * Whether `text` contains the brand's words side by side, forgiving one typo in longer words and
 * spacing ("Baby Bjorn", "BabyBjörn"). Whole words only, unlike search: "Hape" must not match
 * "shaped", and "Baby Trend" must not match any recall that says "baby" somewhere.
 */
function hasBrand(text: string[], brand: string[]): boolean {
  if (!brand.length) return false;
  const closed = brand.join('');
  return text.some((word, start) => {
    if (brand.every((part, i) => start + i < text.length && sameWord(part, text[start + i]!)))
      return true;
    if (!closed.startsWith(word)) return false;
    let joined = '';
    for (let i = start; i < text.length && joined.length < closed.length; i++) joined += text[i];
    return joined === closed;
  });
}

/** Everything a recall can be found by; the index does not repeat its title and categories. */
const entryText = ({ title, text, hazardTags, productTypes }: SearchEntry) =>
  [title, text, ...[...hazardTags, ...productTypes].map(({ label }) => label)].join(' ');

/** Every form a term can take in `text`: words, closed-up terms, and neighbouring pairs. */
function vocabulary(text: string): Set<string> {
  const all = terms(text);
  const pairs = all.slice(1).map((term, i) => all[i]! + term);
  return new Set([...words(text), ...all, ...pairs].map(singular));
}

const textWords = new WeakMap<SearchEntry, string[]>();

export type GearMatches = {
  /** The brand and everything typed as the model. */
  likely: SearchEntry[];
  /** The brand, and some of the product or model; every recall of the brand if neither is given. */
  possible: SearchEntry[];
  /** How many more recalls name the brand, so a product called something else is not hidden. */
  otherFromBrand: number;
};

// By the recalls compared with, then by item: changing a list checks only what is new on it.
const matchCache = new WeakMap<SearchEntry[], Map<string, GearMatches>>();

/** The recalls an item may be covered by, each list in the order of `entries`. */
export function matchGear(entries: SearchEntry[], item: GearItem): GearMatches {
  let checked = matchCache.get(entries);
  if (!checked) matchCache.set(entries, (checked = new Map()));
  const key = gearKey(item);
  let matches = checked.get(key);
  if (!matches) checked.set(key, (matches = findMatches(entries, item)));
  return matches;
}

function findMatches(entries: SearchEntry[], item: GearItem): GearMatches {
  const brand = words(item.brand);
  // "Graco Black 2019" is the brand Graco. Filler stays: "Baby Trend" is not the brand "Trend".
  const core = brand.filter(word => !isColourOrYear(word));
  const names = core.length && core.length < brand.length ? [brand, core] : [brand];
  const model = terms(item.model).filter(term => !isNoise(term));
  // Numbers under three digits ("35") turn up in prices and dates, so alone they match nothing.
  // "Playard" is also said "play yard".
  const product = [...terms(item.product), ...sameProduct(item.product)];
  const clues = [...product.filter(term => !isNoise(term)), ...model].filter(
    term => term.length >= 3
  );
  const matches: GearMatches = { likely: [], possible: [], otherFromBrand: 0 };
  for (const entry of entries) {
    let text = textWords.get(entry);
    if (!text) textWords.set(entry, (text = words(entryText(entry))));
    if (!names.some(name => hasBrand(text, name))) continue;

    const known = vocabulary(entryText(entry));
    const has = (term: string) => known.has(singular(term));
    if (model.length && (model.every(has) || has(model.join('')))) matches.likely.push(entry);
    else if (!clues.length || clues.some(has)) matches.possible.push(entry);
    else matches.otherFromBrand++;
  }
  return matches;
}

// ---------- What counts as new ----------

/** Days in local time, "2026-12-18": this visit, and the last one on an earlier day. */
export type Visits = { current: string; previous: string | null };

/** With no earlier visit to compare with, recalls this recent are marked new. */
export const FIRST_VISIT_DAYS = 90;
// A recall reaches the site a day or two after its date, so one dated just before the last visit
// may not have been here to see.
const ARRIVAL_DAYS = 2;

export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** Records a visit. Reloading on the same day keeps the earlier one, so nothing stops being new. */
export function visit(saved: Visits | null, today: string): Visits {
  if (!saved) return { current: today, previous: null };
  return saved.current === today ? saved : { current: today, previous: saved.current };
}

/** The first recall date that counts as new. */
export function newSince({ current, previous }: Visits): string {
  return previous ? daysBefore(previous, ARRIVAL_DAYS) : daysBefore(current, FIRST_VISIT_DAYS);
}

// Which sentences of a notice help to tell whether one unit is part of the recall. Whole sentences,
// word for word: pulling out the values loses what the sentence says about them ("Only strollers
// without a QC2020 sticker"). Nothing here decides anything; it only sorts sentences that the page
// shows either way.

/** Words whose full stop does not end a sentence. Joining two sentences by mistake is harmless. */
const ABBREVIATION =
  /(?:^|[\s("“])(?:Inc|Co|Corp|Ltd|Mfg|Mfr|No|NO|Nos|Jr|Sr|St|Mr|Mrs|Ms|Dr|Ave|Blvd|vs|approx|lbs?|oz|in|ft|cm|mm|e\.g|i\.e|[ap]\.m|[A-Z](?:\.[A-Z])*)$/;
/** A sentence run into the one before it: "front pocket.The pajamas". */
const STARTER = /^(?:The|This|These|Those|They|It|Only|Model|Each|All|Some|Any|No|Both)\b/;
/** With no closing mark within this many characters, a quotation mark or bracket is a stray one. */
const LONGEST_ASIDE = 400;

/** Where the quotation or bracket opening at `start` closes, or -1 for an inch mark or a stray one. */
function asideEnd(text: string, start: number): number {
  const open = text[start]!;
  const limit = Math.min(text.length, start + LONGEST_ASIDE);
  if (open === '"') {
    // The same mark opens and closes, so what is beside it has to tell which it is.
    if (!/^$|[\s([/—–-]/.test(text[start - 1] ?? '') || !/\S/.test(text[start + 1] ?? ''))
      return -1;
    for (let i = start + 1; i < limit; i++)
      if (text[i] === '"' && /\S/.test(text[i - 1]!)) return i;
    return -1;
  }
  const close = open === '“' ? '”' : ')';
  for (let i = start + 1, depth = 1; i < limit; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close && --depth === 0) return i;
  }
  return -1;
}

/** The text's sentences, word for word: joined with spaces they are the text again. */
export function splitSentences(source: string): string[] {
  const text = source.replace(/\s+/g, ' ').trim();
  const sentences: string[] = [];
  let from = 0;
  let endsAside = -1;
  for (let i = 0; i < text.length; i++) {
    if (i > endsAside && /["“(]/.test(text[i]!)) {
      const end = asideEnd(text, i);
      if (end > 0) {
        endsAside = end;
        // Go on from the last mark inside, so a full stop just before the closing one counts.
        i = Math.max(i, end - 2);
        continue;
      }
    }
    if (!/[.!?]/.test(text[i]!)) continue;
    let end = i + 1;
    while (/["”’')\].!?]/.test(text[end] ?? '')) end++;
    if (end <= endsAside) continue;
    const before = text.slice(from, i);
    const rest = text.slice(end);
    const next = rest.trimStart();
    if (!next) break;
    if (rest === next) {
      if (!/[a-z]{2}$/.test(before) || !STARTER.test(next)) continue;
    } else if (/^\d/.test(next)) {
      // "No. 4" and "approx. 12" go on; "on the label. 12 lots" does not.
      if (!/[a-z]{4}$/.test(before)) continue;
    } else if (!/^["“'‘(]?[\p{Lu}\d]/u.test(next)) continue;
    if (text[i] === '.' && end === i + 1 && ABBREVIATION.test(before)) continue;
    sentences.push(text.slice(from, end));
    from = text.length - next.length;
    i = from - 1;
  }
  if (from < text.length) sentences.push(text.slice(from));
  return sentences;
}

/** Any of these, as whole words. Each entry is a small regular expression. */
const anyOf = (...parts: string[]) =>
  new RegExp(String.raw`(?<!\w)(?:${parts.join('|')})(?!\w)`, 'i');

const NUMBER_WORD = anyOf(
  String.raw`(?:model|item|style|serial|batch|lot|part|product|production|tracking|date|article|stock|identification|order|PO|RN|manufactur\w+)s? ?(?:numbers?|codes?|nos?|dates?|#)`,
  '(?:SKU|UPC|ASIN|GTIN|DPCI|VIN|ISBN)s?',
  'bar ?codes?',
  'batch(?:es)?',
  'lots?',
  'numbered',
  String.raw`models? (?:include|are|names?)`,
  // "model TB-7", "Model:20A-13", "Number 999-9".
  String.raw`(?:models?|numbers?)(?:: ?| )["“]?(?=\S*\d)\S+`
);
/** "model TB-MZWJ" or "models Blade, Elle and Jade": a model without a digit. */
const NAMED_MODEL = /\b[Mm]odels?:? ["“]?[A-Z][A-Z-]+\b|\b[Mm]odels ["“]?[A-Z]/;

/** Any year is enough: a sentence with one says when a unit was made or sold. */
const DATE = anyOf(String.raw`(?:19|20)[0-2]\d`);

/** Something a parent can read or see on the product or its packaging. */
const MARK = anyOf(
  'labels?|labell?ed',
  '(?:hang ?)?tags?',
  'stickers?|decals?|logos?|initials',
  'marked|markings?',
  '(?:identification|metal|number|name|data|serial|rating) plates?',
  String.raw`engrav\w+|imprint\w*`,
  'embossed|embroidered|etched|printed|stamped|stitched|written',
  'displayed|displays|reads',
  'branded with|brand (?:name|logo)'
);
/** `the word "Hooey"`, or `"Bright Builder" is on the front`. */
const QUOTED_MARK =
  /\b(?:brand|words?|states?|reads?|says?),? ["“]|["”],? (?:is|are|appears?|can be found|on (?:the|its|each|both)) /;

/** What narrows or widens the recall. One too many is harmless; one too few is the worst mistake. */
const LIMIT = anyOf(
  'only|any|every|always|regardless',
  'no|not|never|nor',
  String.raw`(?:do|does|did|is|are|was|were)n['’]t`,
  '(?<!with or )without',
  'lacks?|lacking|missing',
  String.raw`except\w*|exclud\w+`,
  String.raw`un(?:affected|marked|labell?ed|branded)`,
  // What the recall covers
  '(?:are|is|were|was|being) (?:also )?(?:included|affected|involved|recalled|subject|part of)',
  '(?:has|have) been recalled',
  'recall (?:also|covers)|original recall|agreed to recall',
  String.raw`expan(?:ds?|sion|ded)`,
  'affected (?:units?|products?|items?)',
  'also (?:involves?|includes?|covers?|recalled)',
  '(?:involves?|includes?|recalling) (?:all|certain|some)',
  // Which ones
  String.raw`^all`,
  'all (?:models?|units?|sizes?|styles?|versions?|colou?rs?|lots?|batch(?:es)?|serial|products?|series|generations?|years?|of the|other)',
  'some (?:of|units|models|were|have|are)',
  'certain (?:units|models|styles|sizes|lots?|batch|serial|versions|items|products|colou?rs)',
  String.raw`following (?:\w+ )?(?:styles?|names?|models?|products?|items?|versions?|sets?|designs?)`,
  'identified (?:by|as)|distinct from',
  'differ(?:s|ent|ence)? (?:than|from)',
  'other (?:brands?|names?)',
  'older|newer|earlier|previous(?:ly)?',
  '(?:begin|end|start)(?:s|ning|ing)? (?:with|in)',
  // What to do with one part, or how to find out
  'continue (?:to use|using)',
  'purchased',
  '(?<!even )if (?:the|your|you|it|there|any)',
  'determine (?:which|if|whether)'
);
/** The numbers are somewhere else: in a list, a report or on a website. */
const ELSEWHERE = anyOf(
  'recall report',
  'listed|(?:complete|full) list',
  '(?:lists?|attachment|appendix|chart|table) (?:provided|below|above|here)',
  String.raw`(?:visit|go to|see|refer to|check|available)\b[^.]{0,60}(?:https?:\S+|www\.\S+|\S+\.com)`
);
/** The same closing sentence on every car seat recall: a rule's number, not the seat's. */
const STANDARD = /\bfails? to (?:comply|conform)\b[^]*\bSafety Standard\b/;

// A code: letters and digits together, or a run of five or more digits.
const CODE = /(?<![\w.$-])(?=[\w./#-]*\d)(?=[\w./#-]{4,})[A-Za-z0-9#][\w./#-]*/g;
// What looks like a code and is not: a size, an age, a count or a speed ("16-inch", "12-18", "110cc",
// "3-in-1", "2T"), a battery, or part of a date.
const NOT_CODE =
  /^(?:\d[\d.,/-]*(?:[a-z]+|-?PC[Ss]|mAh|XL?|[DMTVWY])?(?:-(?:\d+|[A-Za-z][a-z]*))*|[A-Z][a-z]+-\d|(?:CR|LR|AG|AAA?)-?\d+\w*|MP3|\d{1,2}[A-Za-z]?[/-]\d{1,2}[A-Za-z]?)$/;

function isCode(text: string): boolean {
  const digits = text.replace(/\D/g, '').length;
  if (text.length < 4 || digits === 0 || /^(?:19|20)\d\d$/.test(text)) return false;
  // "234-17-8556" and "8-98940-00101-6" are codes whatever they look like, unless they are a date
  // ("15/08/2022", "2023-10"), an amount or a phone number.
  const isLong =
    digits > 5 &&
    !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$|^\d{4}-\d\d$|^[\d,]+\.\d+$|^(?:1-)?\d{3}-\d{3}-\d{4}$/.test(
      text
    );
  return isLong || /^\d{5}$/.test(text) || !NOT_CODE.test(text);
}

/** Each code in a sentence and where it starts. */
const findCodes = (sentence: string) =>
  [...sentence.matchAll(CODE)]
    .map(({ 0: text, index }) => ({ code: text.replace(/[./#-]+$/, ''), index }))
    .filter(({ code }) => isCode(code));

/** The codes in a sentence: what a parent would look for on the product's label. */
export const codes = (sentence: string): string[] => findCodes(sentence).map(({ code }) => code);

/** A sentence that leaves units out: in "without a QC2020 sticker" the number is on the others. */
const EXCLUDES =
  /\b(?:without|except\w*|exclud\w+|unaffected|other than|below)\b|\bnot\b.{0,25}\b(?:includ|affect|involv|part|subject|recall)/i;
/** A company's address: "13048 Valley Blvd", or "Fontana, CA 92335" but not "RN 15741". */
const ADDRESS = /\d [A-Z][\w. ]{2,25} (?:AVE|Ave|BLVD|Blvd)\b|, (?!RN|PO)[A-Z]{2},? \d{5}\b/;
/** More bold numbers than this highlight nothing. */
const MOST_BOLD = 4;

/** Whether a code is a number to look for, and not the product's name ("Table2Table", "Revolve180"). */
const isNumberToFind = (code: string) => {
  const fewest = /[a-z]{4}/.test(code) ? 4 : /[a-z]/.test(code) ? 3 : 0;
  return code.replace(/\D/g, '').length >= fewest;
};

/**
 * The sentence in parts, with the numbers to look for marked, for the page to set in bold. None is
 * marked where that would mislead or not help: in a sentence that leaves units out, or among many.
 */
export function markCodes(sentence: string): { text: string; isNumber: boolean }[] {
  const isMisleading = EXCLUDES.test(sentence) || new Set(codes(sentence)).size > MOST_BOLD;
  const hasAddress = ADDRESS.test(sentence);
  const found = isMisleading
    ? []
    : findCodes(sentence).filter(
        ({ code }) => isNumberToFind(code) && !(hasAddress && /^[\d-]+$/.test(code))
      );
  const parts: { text: string; isNumber: boolean }[] = [];
  let from = 0;
  for (const { code, index } of found) {
    parts.push({ text: sentence.slice(from, index), isNumber: false });
    parts.push({ text: code, isNumber: true });
    from = index + code.length;
  }
  return [...parts, { text: sentence.slice(from), isNumber: false }].filter(({ text }) => text);
}

const MONTH =
  '(?:January|February|March|April|May|June|July|August|September|October|November|December)';
const MONTH_YEAR = String.raw`${MONTH} (?:\d{1,2}, ?)?(?:19|20)\d\d`;
/** "July 2020", "May and September 2018" or "12/15/2018". A year alone may be a model's name. */
const FULL_DATE = new RegExp(
  String.raw`(?<![\w/-])(?:(?:${MONTH} (?:and|to|through) )?${MONTH_YEAR}|\d{1,2}/\d{1,2}/(?:19|20)\d\d)(?![\w/-])`,
  'gi'
);
const MADE = /\b(?:manufactur\w+|made|produced|date codes?)\b/i;
/** What reads badly when a line ends inside it: "July 2020", "6-in-1". */
const WHOLE = new RegExp(String.raw`(\b${MONTH_YEAR}\b|\b\d+-in-\d+\b)`, 'i');

/**
 * The sentences as one paragraph, with what to compare marked for the page to set in bold: the
 * numbers, or else the dates of the first sentence that says when the product was made.
 */
export function markKeys(sentences: string[]): { text: string; isKey: boolean }[] {
  const marked = sentences.map(sentence =>
    markCodes(sentence).map(({ text, isNumber }) => ({ text, isKey: isNumber }))
  );
  if (!marked.flat().some(({ isKey }) => isKey)) {
    const dated = sentences.findIndex(sentence => {
      const dates = sentence.match(FULL_DATE)?.length ?? 0;
      return dates > 0 && dates <= MOST_BOLD && MADE.test(sentence) && !EXCLUDES.test(sentence);
    });
    if (dated >= 0) marked[dated] = markMatches(sentences[dated]!, FULL_DATE);
  }
  return marked.flatMap((parts, index) =>
    index ? [{ text: ' ', isKey: false }, ...parts] : parts
  );
}

function markMatches(sentence: string, pattern: RegExp): { text: string; isKey: boolean }[] {
  const parts: { text: string; isKey: boolean }[] = [];
  let from = 0;
  for (const { 0: text, index } of sentence.matchAll(pattern)) {
    parts.push({ text: sentence.slice(from, index), isKey: false }, { text, isKey: true });
    from = index + text.length;
  }
  return [...parts, { text: sentence.slice(from), isKey: false }].filter(({ text }) => text);
}

/** The text in parts, with those that should stay on one line set apart. */
export const splitWhole = (text: string): { text: string; isWhole: boolean }[] =>
  text
    .split(WHOLE)
    .map((part, index) => ({ text: part, isWhole: index % 2 === 1 }))
    .filter(part => part.text);

/** Why a sentence helps to tell whether a unit is included. */
export type SentenceUse = 'number' | 'date' | 'label' | 'limit' | 'elsewhere';

/** The reasons to compare a unit with a sentence; none if it only describes the product. */
export function sentenceUses(sentence: string): SentenceUse[] {
  if (STANDARD.test(sentence)) return [];
  const uses: SentenceUse[] = [];
  if (NUMBER_WORD.test(sentence) || NAMED_MODEL.test(sentence) || codes(sentence).length)
    uses.push('number');
  if (DATE.test(sentence)) uses.push('date');
  if (MARK.test(sentence) || QUOTED_MARK.test(sentence)) uses.push('label');
  if (LIMIT.test(sentence)) uses.push('limit');
  if (ELSEWHERE.test(sentence)) uses.push('elsewhere');
  return uses;
}

/**
 * Whether the notice announces a list of numbers that did not come with it: "The following model
 * numbers are included in the recall:" and nothing after. CPSC's site shows such a list as a table,
 * which a few of the notices it sends leave out.
 */
export function missingList(sentences: string[]): boolean {
  return sentences.some((sentence, index) => {
    const after = /\b(?:following|listed below|lists? (?:provided|below|above))\b(.*)$/i.exec(
      sentence
    )?.[1];
    if (after === undefined || !/\b(?:numbers?|codes?)\b/i.test(sentence)) return false;
    // Something after the colon is the list, even if it holds nothing that looks like a code.
    if (/:\s*\S/.test(after)) return false;
    return codes([after, ...sentences.slice(index + 1)].join(' ')).length === 0;
  });
}

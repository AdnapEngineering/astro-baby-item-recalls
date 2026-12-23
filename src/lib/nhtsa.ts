import type { RecallItem } from './recalls';

// NHTSA, not CPSC, regulates car seats, so their recalls never appear in the CPSC API. NHTSA
// publishes every recall since 1967 as a tab-delimited flat file, refreshed daily; its field
// list is https://static.nhtsa.gov/odi/ffdd/rcl/RCL.txt. The file has one row per affected
// make, model, year and component, so one campaign spans many rows. This module turns those
// rows into the same RecallItem shape the CPSC ingest stores, so the upsert, the pages and
// the search treat both sources alike.

// Recalls since 2010. FLAT_RCL_PRE_2010.zip holds the older ones, which matter less for seats
// still in use (manufacturers set seats to expire after 6 to 10 years).
export const NHTSA_FLAT_FILE_URL = 'https://static.nhtsa.gov/odi/ffdd/rcl/FLAT_RCL_POST_2010.zip';

/**
 * The earliest recall date the site keeps. Seats expire 6 to 10 years after manufacture, so
 * older recalls rarely cover a seat still in use. Fixed rather than rolling: move it by hand.
 * Moving it later leaves the older rows in the database, since the ingest's cleanup refuses
 * to delete more than MAX_REMOVALS at once; delete them in SQL (see docs/recall-data.md).
 */
export const NHTSA_MIN_RECALL_DATE = '2021-01-01';

/** The recalls dated on or after {@link NHTSA_MIN_RECALL_DATE}. */
export function recentNhtsaRecalls<T extends { RecallDate: string }>(items: T[]): T[] {
  return items.filter(item => item.RecallDate >= NHTSA_MIN_RECALL_DATE);
}

/** Columns per row, as of the May 2025 field list. A different count means the file changed. */
export const NHTSA_FIELD_COUNT = 29;

// Zero-based positions of the fields this site uses, from RCL.txt (whose numbering is 1-based).
const FIELD = {
  campaign: 1, // CAMPNO
  make: 2, // MAKETXT
  model: 3, // MODELTXT
  manufacturer: 7, // MFGNAME: who filed the defect report
  beginManufacture: 8, // BGMAN
  endManufacture: 9, // ENDMAN
  recallType: 10, // RCLTYPECD: V vehicle, E equipment, C child restraint, T tire
  unitsAffected: 11, // POTAFF
  recalledManufacturer: 14, // MFGTXT: maker of the recalled seats
  reportReceived: 15, // RCDATE: the date nhtsa.gov shows as the recall's date
  defect: 19, // DESC_DEFECT
  consequence: 20, // CONEQUENCE_DEFECT (sic)
  correctiveAction: 21, // CORRECTIVE_ACTION
} as const;

/** RCLTYPECD for child restraints: car seats and boosters. */
export const CHILD_SEAT_TYPE = 'C';

// NHTSA campaign numbers are two-digit year, a type letter and six digits: "24C001000".
const CAMPAIGN_PATTERN = /^(\d{2})C(\d{6})$/;
const DATE_PATTERN = /^(\d{4})(\d{2})(\d{2})$/;

/** Thrown when the flat file no longer has the layout this parser was written against. */
export class NhtsaFormatError extends Error {
  constructor(message: string) {
    super(`NHTSA recalls flat file did not match the expected format: ${message}`);
    this.name = 'NhtsaFormatError';
  }
}

export type NhtsaRow = {
  campaign: string;
  make: string;
  model: string;
  manufacturer: string;
  beginManufacture: string;
  endManufacture: string;
  unitsAffected: string;
  recalledManufacturer: string;
  reportReceived: string;
  defect: string;
  consequence: string;
  correctiveAction: string;
};

/**
 * Parses one line of the flat file. Returns null for rows that are not child-seat recalls,
 * and throws {@link NhtsaFormatError} for a child-seat row with the wrong shape, so a
 * changed file fails the ingest instead of storing misaligned fields.
 */
export function parseNhtsaLine(line: string): NhtsaRow | null {
  const fields = line.replace(/\r$/, '').split('\t');
  if (fields[FIELD.recallType] !== CHILD_SEAT_TYPE) return null;
  if (fields.length !== NHTSA_FIELD_COUNT) {
    throw new NhtsaFormatError(
      `expected ${NHTSA_FIELD_COUNT} fields, got ${fields.length} in campaign ${fields[FIELD.campaign]}`
    );
  }
  const get = (index: number) => fields[index]?.trim() ?? '';
  const row: NhtsaRow = {
    campaign: get(FIELD.campaign),
    make: get(FIELD.make),
    model: get(FIELD.model),
    manufacturer: get(FIELD.manufacturer),
    beginManufacture: get(FIELD.beginManufacture),
    endManufacture: get(FIELD.endManufacture),
    unitsAffected: get(FIELD.unitsAffected),
    recalledManufacturer: get(FIELD.recalledManufacturer),
    reportReceived: get(FIELD.reportReceived),
    defect: get(FIELD.defect),
    consequence: get(FIELD.consequence),
    correctiveAction: get(FIELD.correctiveAction),
  };
  if (!CAMPAIGN_PATTERN.test(row.campaign)) {
    throw new NhtsaFormatError(`unexpected campaign number "${row.campaign}"`);
  }
  if (!DATE_PATTERN.test(row.reportReceived)) {
    throw new NhtsaFormatError(
      `unexpected report date "${row.reportReceived}" in campaign ${row.campaign}`
    );
  }
  return row;
}

/**
 * A synthetic RecallID for a campaign: 1,000,000,000 plus the year and sequence digits, so
 * "24C001000" becomes 1,024,001,000. CPSC's own IDs are five digits, far below this range,
 * so the two sources share the recalls table's integer key without colliding.
 */
export function nhtsaRecallId(campaign: string): number {
  const match = CAMPAIGN_PATTERN.exec(campaign);
  if (!match) throw new NhtsaFormatError(`unexpected campaign number "${campaign}"`);
  return 1_000_000_000 + Number(match[1]) * 1_000_000 + Number(match[2]);
}

/**
 * The campaign's page on nhtsa.gov. The site shows campaigns without the last three digits
 * ("24C001"), and its recall search takes that form as `nhtsaId`.
 */
export function nhtsaRecallUrl(campaign: string): string {
  return `https://www.nhtsa.gov/recalls?nhtsaId=${campaign.slice(0, 6)}`;
}

/** "20241119" → "2024-11-19T00:00:00", the CPSC timestamp form the site stores and sorts on. */
export function nhtsaTimestamp(value: string): string | null {
  const match = DATE_PATTERN.exec(value);
  return match ? `${match[1]}-${match[2]}-${match[3]}T00:00:00` : null;
}

/**
 * Makes and models arrive in capitals ("SAFETY 1ST", "W/SNUGRIDE"). Words become title case,
 * also after a slash, ampersand or hyphen, except short vowel-less words, which are usually
 * initials ("GB"). An apostrophe does not start a word: "Children's", not "Children'S".
 */
export function titleCaseName(value: string): string {
  return value
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(word =>
      word.length <= 3 && !/[aeiouy\d]/.test(word)
        ? word.toUpperCase()
        : word.replace(
            /(^|[/&(-])([a-z])/g,
            (_, before: string, letter: string) => before + letter.toUpperCase()
          )
    )
    .join(' ');
}

// The site's remedy filter has three options. NHTSA has no structured remedy, so they are
// read from the corrective-action prose. Most car seat fixes are new labels, manuals, pads or
// part kits mailed to owners, which this site counts as a repair; a recall that names none of
// these gets no option rather than a guess.
// A replacement part named after "replacement" or "a"/"new", with up to two words between:
// "a replacement chest clip", "new harness covers".
const PART =
  '(?:clips?|buckles?|pads?|padding|covers?|harness(?:es)?|straps?|parts?|components?|bases?|handles?|tethers?|foam|inserts?|labels?|headrests?|backrests?)';
const REMEDY_PATTERNS = [
  { option: 'Refund', pattern: /\brefund|\breimburse/i },
  {
    option: 'Repair',
    pattern: new RegExp(
      String.raw`\brepair|\bkits?\b|\blabels?\b|\bretrofit|\binstructions?\b|\bmanuals?\b|\buser guides?\b|\b(?:replacement|new|an?|replace the) (?:[\w-]+ ){0,2}${PART}\b`,
      'i'
    ),
  },
  {
    option: 'Replace',
    pattern:
      /\breplacement (?:[\w-]+ ){0,2}(?:seats?|carriers?)\b|\breplace the (?:[\w-]+ ){0,2}(?:seats?|carriers?)\b|\bnew (?:[\w-]+ ){0,2}(?:seats?|carriers?)\b/i,
  },
] as const;

export function nhtsaRemedyOptions(correctiveAction: string): string[] {
  return REMEDY_PATTERNS.filter(({ pattern }) => pattern.test(correctiveAction)).map(
    ({ option }) => option
  );
}

const DISPLAY_DATE = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

/**
 * "Made between March 17, 2025 and May 1, 2025." when both dates are given, otherwise null.
 * Also null when they are out of order, as campaign 26C006000's are ("20260820" to
 * "20201113"): a parent compares these against the date on their seat's label, and a wrong
 * range is worse than none.
 */
function manufactureSentence(begin: string, end: string): string | null {
  const from = nhtsaTimestamp(begin);
  const to = nhtsaTimestamp(end);
  if (!from || !to || from > to) return null;
  const format = (timestamp: string) => DISPLAY_DATE.format(new Date(`${timestamp}Z`));
  return `Made between ${format(from)} and ${format(to)}.`;
}

/** How many models a title names before it gives a count instead. */
const TITLE_MODEL_LIMIT = 2;

/**
 * Groups child-seat rows into one recall per campaign, in the RecallItem shape the CPSC
 * ingest stores. Campaign-level fields (summaries, dates, units) repeat on every row of a
 * campaign, so they are read from its first row; makes and models are collected from all.
 */
export function groupNhtsaCampaigns(rows: NhtsaRow[]): RecallItem[] {
  const byCampaign = new Map<string, NhtsaRow[]>();
  for (const row of rows) {
    const group = byCampaign.get(row.campaign);
    if (group) group.push(row);
    else byCampaign.set(row.campaign, [row]);
  }

  return [...byCampaign.entries()].map(([campaign, group]) => {
    const first = group[0]!;
    const products = [
      ...new Set(
        group.map(row => titleCaseName(`${row.make} ${row.model}`)).filter(name => name !== '')
      ),
    ];
    const maker = first.recalledManufacturer || first.manufacturer;
    const named =
      products.length > 0 && products.length <= TITLE_MODEL_LIMIT
        ? products.join(' and ')
        : `${products.length} models of`;
    const units = Number(first.unitsAffected);
    const description = [
      first.defect,
      manufactureSentence(first.beginManufacture, first.endManufacture),
    ]
      .filter(Boolean)
      .join(' ');

    return {
      RecallID: nhtsaRecallId(campaign),
      RecallNumber: campaign,
      Title: `${maker} recalls ${named} car seats`,
      Description: description || undefined,
      RecallDate: nhtsaTimestamp(first.reportReceived)!,
      URL: nhtsaRecallUrl(campaign),
      Products: products.map((Name, index) => ({
        Name,
        // upsertRecall reads the unit count from the first product, as CPSC supplies it.
        NumberOfUnits:
          index === 0 && Number.isFinite(units) && units > 0
            ? units.toLocaleString('en-US')
            : undefined,
      })),
      Manufacturers: [...new Set([first.recalledManufacturer, first.manufacturer])]
        .filter(Boolean)
        .map(Name => ({ Name })),
      Hazards: first.consequence ? [{ Name: first.consequence }] : [],
      Remedies: first.correctiveAction ? [{ Name: first.correctiveAction }] : [],
      RemedyOptions: nhtsaRemedyOptions(first.correctiveAction).map(Option => ({ Option })),
    } satisfies RecallItem;
  });
}

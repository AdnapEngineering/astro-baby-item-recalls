// CPSC's own lists of recalls and warnings: the CSV files that cpsc.gov/Recalls offers to download.
// CPSC rewrites them about once a week.

/**
 * The rows of a CSV file, each by its column names. Quoted fields may hold commas and line breaks.
 * Throws when a row is not as long as the first one or the file ends inside a quoted field, as a
 * download that stopped partway does.
 */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    // A line break at the end of the file starts no new row.
    if (!row.length && !field) return;
    endField();
    rows.push(row);
    row = [];
  };
  for (let i = text.startsWith('\uFEFF') ? 1 : 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') endField();
    else if (char === '\n') endRow();
    else if (char !== '\r') field += char;
  }
  if (quoted) throw new Error('the file stops partway, inside a quoted field');
  endRow();

  const [names = [], ...records] = rows;
  return records.map((record, i) => {
    if (record.length !== names.length) {
      throw new Error(`row ${i + 1} has ${record.length} columns, not ${names.length}`);
    }
    return Object.fromEntries(names.map((name, column) => [name, record[column]!]));
  });
}

/** The named entities in CPSC's files. Everything else is there as itself, or by number. */
const ENTITIES: Record<string, string> = {
  amp: '&',
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
  reg: '®',
};

/** A field as a reader should see it: no entities, no leftover link code, single spaces. */
export function plainText(value: string): string {
  return (
    value
      .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, name) =>
        name
          ? (ENTITIES[name] ?? whole)
          : String.fromCodePoint(decimal ? Number(decimal) : parseInt(hex, 16))
      )
      // Of a link, the file leaves the address and what followed it, up to the words to click:
      // `https://www.cpsc.gov/Busines… lang="EN-US">window coverings`.
      .replace(/https?:\S*(?:\s+[a-z-]+="[^"]*")*>/gi, '')
      .replace(/\u200B/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** What CPSC's list says about one recall today. Null where it has nothing, or nothing usable. */
export type Listed = {
  /** "Refund", "Dispose", "No Remedy Available" and so on. */
  remedyOptions: string[] | null;
  remedy: string | null;
  hazard: string | null;
  soldAt: string | null;
  injuries: string | null;
};

/**
 * What still cannot be shown after plainText: an entity it does not know, or a long link that the
 * file cut off together with the words after it ("violate the https://www.cpsc.gov/Toy-Saf…
 * standard for toys").
 */
const DAMAGED = /https?:\S*…|&\w+;/;

function usable(value: string): string | null {
  const text = plainText(value);
  return text && !DAMAGED.test(text) ? text : null;
}

const COLUMNS = [
  'Recall Number',
  'Remedy Type',
  'Remedy',
  'Hazard Description',
  'Sold At Label',
  'Sold At',
  'Incidents',
] as const;

type Column = (typeof COLUMNS)[number];

/**
 * Where the product was sold. That it was only online is in the label, so a shop named without its
 * web address ("Walmart") would read as its stores.
 */
function soldAt(row: Record<Column, string>): string | null {
  const text = usable(row['Sold At']);
  const isOnline = /online/i.test(row['Sold At Label']);
  return text && isOnline && !/online|\w\.[a-z]/i.test(text) ? `Online at ${text}` : text;
}

/**
 * The rows of one of CPSC's files. All or nothing: it throws on a file that is cut short, lacks a
 * column or has fewer rows than it should, which would otherwise read as CPSC saying less.
 */
export function readCpscFile<Name extends string>(
  csv: string,
  columns: readonly Name[],
  minRows: number
): Record<Name, string>[] {
  const rows = parseCsv(csv);
  const missing = columns.filter(name => !(name in (rows[0] ?? {})));
  if (missing.length) throw new Error(`the file has no column ${missing.join(', ')}`);
  if (rows.length < minRows) throw new Error(`the file has only ${rows.length} rows`);
  return rows as Record<Name, string>[];
}

/** The list had 10,196 rows on 2026-12-21 and only grows, so far fewer means a broken file. */
const MIN_ROWS = 9_000;

/** Reads CPSC's list of recalls, by recall number without its dash, as the API gives it. */
export function readRecallList(csv: string): Map<string, Listed> {
  const list = new Map<string, Listed>();
  const repeated = new Set<string>();
  for (const row of readCpscFile(csv, COLUMNS, MIN_ROWS)) {
    const number = row['Recall Number'].replace(/\D/g, '');
    if (list.has(number)) repeated.add(number);
    const options = plainText(row['Remedy Type']).split(/,\s*/).filter(Boolean);
    list.set(number, {
      remedyOptions: options.length ? options : null,
      remedy: usable(row['Remedy']),
      hazard: usable(row['Hazard Description']),
      soldAt: soldAt(row),
      injuries: usable(row['Incidents']),
    });
  }
  // One number on several rows, as some recalls from before 2017 have, is one recall of several
  // products or a typing error. Which row is about the product on a page cannot be told.
  for (const number of repeated) list.delete(number);
  list.delete('');
  return list;
}

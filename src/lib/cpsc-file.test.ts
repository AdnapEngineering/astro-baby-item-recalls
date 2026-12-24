import { describe, expect, it } from 'vitest';
import { parseCsv, plainText, readRecallList } from './cpsc-file';

describe('parseCsv', () => {
  it('reads each row by its column names', () => {
    // CPSC's file starts with a byte order mark and has no new line at its end.
    expect(parseCsv('\uFEFF"Recall Number",Units\n26-001,"About 1,200"\r\n26-002,')).toEqual([
      { 'Recall Number': '26-001', Units: 'About 1,200' },
      { 'Recall Number': '26-002', Units: '' },
    ]);
  });

  it('keeps line breaks and doubled quotes inside a quoted field', () => {
    expect(parseCsv('a,b\n"one\ntwo","a ""Recall"" button"\n')).toEqual([
      { a: 'one\ntwo', b: 'a "Recall" button' },
    ]);
  });

  it('refuses a file that stops inside a quoted field or partway through a row', () => {
    expect(() => parseCsv('a,b\n1,2\n3,"cut o')).toThrow(/stops partway/);
    expect(() => parseCsv('a,b\n1,2\n3')).toThrow(/row 2 has 1 columns, not 2/);
  });

  it('refuses an empty file and a web page', () => {
    expect(parseCsv('')).toEqual([]);
    expect(() => parseCsv('<html>\n<p>Sorry, not now</p></html>')).toThrow(/columns/);
  });
});

describe('plainText', () => {
  it('decodes entities and tidies spaces', () => {
    expect(
      plainText(' Bed Bath &amp; Beyond&nbsp; stores\u202Fand\n&#34;online&#x22;\u200B ')
    ).toBe('Bed Bath & Beyond stores and "online"');
  });

  it("decodes only once, so CPSC's own ampersands stay", () => {
    expect(plainText('&amp;nbsp; is a space')).toBe('&nbsp; is a space');
  });

  it("drops what the file leaves of a link's code, and keeps the link's words", () => {
    expect(
      plainText(
        'violate the https://www.cpsc.gov/Business-Education/Busines… lang="EN-US">mandatory standard for toys.'
      )
    ).toBe('violate the mandatory standard for toys.');
    expect(plainText('the federal https://www.cpsc.gov/FAQ/Dive-Sticks">dive sticks ban')).toBe(
      'the federal dive sticks ban'
    );
  });

  it('keeps an ordinary web address', () => {
    const text = 'Visit https://example.com/recall to register.';
    expect(plainText(text)).toBe(text);
  });
});

const HEADER =
  'Recall Number,Date,Remedy Type,Remedy,Hazard Description,Sold At Label,Sold At,Incidents';
const row = (fields: Partial<Record<string, string>>) =>
  HEADER.split(',')
    .map(name => `"${(fields[name] ?? '').replaceAll('"', '""')}"`)
    .join(',');
/** A list as long as CPSC's, starting with the rows a test is about. */
const file = (...rows: Partial<Record<string, string>>[]) =>
  [
    HEADER,
    ...rows.map(row),
    ...Array.from({ length: 10_000 }, (_, i) => row({ 'Recall Number': `a${100_000 + i}` })),
  ].join('\n');

describe('readRecallList', () => {
  it('reads what CPSC says about a recall, by its number without the dash', () => {
    const list = readRecallList(
      file({
        'Recall Number': '23-165',
        'Remedy Type': 'Dispose, No Remedy Available',
        Remedy: 'The firm is no longer in business.&nbsp;A remedy is no longer available.',
        'Hazard Description': 'The battery can overheat, posing a fire hazard.',
        'Sold At Label': 'Sold At',
        'Sold At': 'Target stores and online at Target.com',
        Incidents: 'None reported',
      })
    );
    expect(list.get('23165')).toEqual({
      remedyOptions: ['Dispose', 'No Remedy Available'],
      remedy: 'The firm is no longer in business. A remedy is no longer available.',
      hazard: 'The battery can overheat, posing a fire hazard.',
      soldAt: 'Target stores and online at Target.com',
      injuries: 'None reported',
    });
  });

  it('says that a shop sold it online, where its name alone would not', () => {
    const list = readRecallList(
      file(
        {
          'Recall Number': '26-001',
          'Sold At Label': 'Sold Online At',
          'Sold At': 'Walmart in 2026.',
        },
        {
          'Recall Number': '26-002',
          'Sold At Label': 'Sold Exclusively Online',
          'Sold At': 'Walmart.com in 2026.',
        },
        { 'Recall Number': '26-003', 'Sold At Label': 'Sold At', 'Sold At': 'Walmart in 2026.' }
      )
    );
    expect(['26001', '26002', '26003'].map(number => list.get(number)!.soldAt)).toEqual([
      'Online at Walmart in 2026.',
      'Walmart.com in 2026.',
      'Walmart in 2026.',
    ]);
  });

  it('has nothing to say where a field is empty', () => {
    const list = readRecallList(file({ 'Recall Number': '26-001', Remedy: '&nbsp;' }));
    expect(list.get('26001')).toEqual({
      remedyOptions: null,
      remedy: null,
      hazard: null,
      soldAt: null,
      injuries: null,
    });
  });

  it('leaves out a text whose link was cut off, since words went with it', () => {
    const list = readRecallList(
      file({
        'Recall Number': '26-001',
        Remedy: 'Contact Acme for a refund.',
        'Hazard Description':
          'The toys violate the https://www.cpsc.gov/Business-Education/Toy-Saf… standard for toys.',
      })
    );
    expect(list.get('26001')).toMatchObject({ remedy: 'Contact Acme for a refund.', hazard: null });
  });

  it('leaves out a text with an entity it cannot read', () => {
    const list = readRecallList(file({ 'Recall Number': '26-001', 'Sold At': 'Caf&eacute; Bebe' }));
    expect(list.get('26001')!.soldAt).toBeNull();
  });

  it('leaves out a number given to several rows, which may be about different products', () => {
    const list = readRecallList(
      file(
        { 'Recall Number': '26-001', Remedy: 'Cribs' },
        { 'Recall Number': '26-001', Remedy: 'Lamps' },
        { 'Recall Number': '26-002', Remedy: 'Gates' }
      )
    );
    expect(list.has('26001')).toBe(false);
    expect(list.get('26002')!.remedy).toBe('Gates');
  });

  it('refuses a list that lacks a column', () => {
    const renamed = file().replace('Sold At,Incidents', 'Where Sold,Incidents');
    expect(() => readRecallList(renamed)).toThrow(/no column Sold At$/);
  });

  it('refuses a list that is far too short', () => {
    const lines = file({ 'Recall Number': '26-001', Remedy: 'Refund' }).split('\n');
    expect(() => readRecallList(lines.slice(0, 5_000).join('\n'))).toThrow(/only 4999 rows/);
    expect(() => readRecallList('')).toThrow(/no column/);
  });
});

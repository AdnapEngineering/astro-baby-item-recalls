import { describe, expect, it } from 'vitest';
import { RECALL_NOTES, SETTLED_WARNINGS } from '../src/lib/recall-notes';
import { earlierRecall, warningsToSettle } from './check-warnings';

describe('earlierRecall', () => {
  // The seven warnings about recalled children's products known on 2026-12-24, in CPSC's words.
  it.each([
    [
      '26-762',
      'CooCooBaby has been uncooperative in the implementation of the recall announced on June 18, 2026, failing to provide the agreed upon remedy to consumers.',
    ],
    [
      '26-590',
      'The retailer, doing business as Mengna, issued a joint recall on November 6, 2025 for units sold from June 2025 through September 2025, but has not agreed to implement a wider recall for the units sold beginning in May 2023 through May 2025.',
    ],
    [
      '26-586',
      'Joyful Journeys previously agreed to recall these hazardous baby loungers but is now out of business and unable to offer refunds to consumers.',
    ],
    [
      '26-442',
      'The magnetic chess games were previously recalled, however, Kaiwenshangpin is failing to provide the agreed upon remedy to consumers.',
    ],
    [
      '26-441',
      'The infant bath seats were previously recalled, however, BenTalk has stopped responding to consumer complaints.',
    ],
    [
      '24-338',
      'However, two third-party sellers of these products agreed to recall the particular products they sold.',
    ],
    ['23-219', 'CPSC and Boppy urge consumers to participate in the recall.'],
  ])('finds the recall in warning %s', (_, sentence) => {
    const text = `CPSC is warning consumers. ${sentence} Do not sell or give away these products.`;
    expect(earlierRecall(text)).toBe(sentence);
  });

  it('finds one in words no warning has used yet', () => {
    for (const sentence of [
      'Acme is not honoring the recall announced in May.',
      'CPSC has requested that Acme fulfill its recall.',
      'Consumers have not received refunds for the recalled cribs.',
    ]) {
      expect(earlierRecall(sentence)).toBe(sentence);
    }
  });

  it.each([
    'Acme has not agreed to recall these loungers or offer a remedy to consumers.',
    'Neither Bimuva nor Newrgy have agreed to recall these infant swings or offer a remedy to consumers.',
    'Pishuw has not responded to CPSC requests to conduct a recall or offer a remedy to consumers.',
    'CPSC has requested that PandaEar recall the hook-on chairs and provide a remedy to consumers, but PandaEar has not agreed to an acceptable recall.',
    'The seller is no longer in business and is unable to conduct a recall.',
    'IxDregan is not recalling these infant swings or offering a remedy to consumers.',
    'CPSC is continuing to pursue a recall.',
    'Do not throw recalled lithium-ion batteries in the trash.',
  ])('finds none in "%s"', sentence => {
    expect(earlierRecall(sentence)).toBeUndefined();
  });

  it('tells sentences apart where CPSC left out the space', () => {
    expect(earlierRecall('Stop using it.The crib was recalled in May.Throw it away.')).toBe(
      'The crib was recalled in May.'
    );
  });
});

const COLUMNS = [
  'Product Safety Warning Number',
  'Product Safety Warning Date',
  'Product Safety Warning Title',
  'Name of product',
  'Description',
  'Hazard Description',
  'Consumer Action',
];
/** A file as long as CPSC's, starting with the warnings a test is about. */
const file = (...warnings: string[][]) =>
  [
    COLUMNS,
    ...warnings,
    ...Array.from({ length: 400 }, (_, i) => [`27-${i}`, 'October 1, 2026', '', '', '', '', '']),
  ]
    .map(row => row.map(field => `"${field}"`).join(','))
    .join('\n');
const warning = (number: string, date: string, product: string, description: string) => [
  number,
  date,
  `CPSC Warns Consumers to Stop Using ${product}`,
  product,
  description,
  '',
  '',
];

describe('warningsToSettle', () => {
  const recalled = 'They were recalled in May.';

  it("lists children's warnings that mention a recall, with the sentence that does", () => {
    const csv = file(
      warning('27-901', 'December 3, 2026', 'Acme Cribs', `Stop using them. ${recalled}`),
      warning('27-902', 'December 3, 2026', 'Acme Cribs', 'Acme has not agreed to recall them.'),
      warning('27-903', 'December 3, 2026', 'Acme Pressure Washers', recalled),
      warning('17-901', 'December 3, 2017', 'Acme Cribs', recalled)
    );
    expect(warningsToSettle(csv)).toEqual([
      {
        number: '27-901',
        date: 'December 3, 2026',
        title: 'CPSC Warns Consumers to Stop Using Acme Cribs',
        sentence: recalled,
      },
    ]);
  });

  it('leaves out one that has a note or was settled, and lists it again without', () => {
    const csv = file(
      warning('26-586', 'July 2, 2026', 'Joyful Journeys Baby Loungers', recalled),
      warning('23-219', 'June 6, 2023', 'Boppy Infant Loungers', recalled)
    );
    expect(warningsToSettle(csv)).toEqual([]);

    const { '26181': _, ...otherNotes } = RECALL_NOTES;
    expect(warningsToSettle(csv, otherNotes, {}).map(({ number }) => number)).toEqual([
      '26-586',
      '23-219',
    ]);
  });

  it('refuses a file it cannot judge, rather than finding nothing in it', () => {
    expect(() => warningsToSettle('<html></html>')).toThrow(/no column/);
    expect(() => warningsToSettle(file().split('\n').slice(0, 50).join('\n'))).toThrow(
      /only 49 rows/
    );
  });
});

describe('SETTLED_WARNINGS', () => {
  it('gives a reason for each, and none that has a note, which settles it already', () => {
    const noted = Object.values(RECALL_NOTES).map(note => note.warning?.number);
    for (const [number, why] of Object.entries(SETTLED_WARNINGS)) {
      expect(number).toMatch(/^\d\d-\d{3}$/);
      expect(why, number).not.toBe('');
      expect(noted).not.toContain(number);
    }
  });
});

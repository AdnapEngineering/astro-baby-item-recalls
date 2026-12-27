import { describe, expect, it } from 'vitest';
import type { Listed } from './cpsc-file';
import type { RecallDetail } from './recall-details';
import {
  assembleRecallDetails,
  assertRecallsLoaded,
  dropDuplicateRecalls,
  lastUpdatedBySource,
  recallSlug,
  toRecallSummary,
} from './recall-details';
import { recallImages } from './recall-images';
import { toSearchEntry } from './search-index';
import { findRecalls, recallRow } from './test-recalls';

describe('assembleRecallDetails', () => {
  it('orders newest first, breaking date ties by ID', () => {
    const details = assembleRecallDetails(
      [
        recallRow(1, { recallDate: '2026-01-01T00:00:00' }),
        recallRow(2, { recallDate: '2026-03-01T00:00:00' }),
        recallRow(3, { recallDate: '2026-01-01T00:00:00' }),
      ],
      [],
      []
    );
    expect(details.map(d => d.recallId)).toEqual([2, 3, 1]);
  });

  it('gives the remedy as it stands where a later CPSC notice ended it', () => {
    const [ended, other] = assembleRecallDetails(
      [recallRow(2, { recallNumber: '26181' }), recallRow(1, { recallNumber: '26182' })],
      [],
      [
        { recallId: 2, option: 'Refund' },
        { recallId: 1, option: 'Refund' },
      ]
    );
    expect(ended!.remedyOptions).toEqual(['Refund no longer available']);
    expect(ended!.note?.warning?.number).toBe('26-586');
    // Lists, search, My gear and the feeds all read it from here.
    expect(toRecallSummary(ended!).remedyOptions).toEqual(['Refund no longer available']);
    expect(other).toMatchObject({ remedyOptions: ['Refund'], note: null });
  });

  /** CPSC's list on a recall, saying only what a test is about. */
  const listed = (says: Partial<Listed>): Listed => ({
    remedyOptions: null,
    remedy: null,
    hazard: null,
    soldAt: null,
    injuries: null,
    ...says,
  });

  it("shows what CPSC's own list says, over the API's words", () => {
    // Gate 10276: the API sent another product's shop and price.
    const api = {
      remedy: 'Contact FidgetThings for a refund.',
      soldAt: 'FidgetThings.com for about $10',
      injuries: 'One child swallowed a magnet.',
    };
    const [detail] = assembleRecallDetails(
      [
        recallRow(1, {
          ...api,
          listed: listed({
            remedyOptions: ['Repair'],
            remedy: 'Contact the seller for a free repair kit.',
            hazard: 'A child can fall down the stairs, posing a fall hazard.',
            soldAt: 'Amazon.com for between $67 and $200',
            injuries: 'None reported',
          }),
        }),
      ],
      [{ recallId: 1, name: 'High-powered magnets can be swallowed.' }],
      [{ recallId: 1, option: 'Refund' }]
    );
    expect(detail).toMatchObject({
      remedyOptions: ['Repair'],
      remedy: 'Contact the seller for a free repair kit.',
      hazardTexts: ['A child can fall down the stairs, posing a fall hazard.'],
      hazardTags: [{ slug: 'fall' }],
      soldAt: 'Amazon.com for between $67 and $200',
      injuries: 'None reported',
    });
  });

  it("keeps the API's words where the list has none, or no such recall", () => {
    const api = { remedy: 'Contact Acme.', soldAt: 'Target', injuries: 'None reported' };
    const details = assembleRecallDetails(
      [recallRow(2, { ...api, listed: listed({}) }), recallRow(1, api)],
      [1, 2].map(recallId => ({ recallId, name: 'Can overheat' })),
      [1, 2].map(recallId => ({ recallId, option: 'Refund' }))
    );
    expect(details).toHaveLength(2);
    for (const detail of details) {
      expect(detail).toMatchObject({
        ...api,
        remedyOptions: ['Refund'],
        hazardTexts: ['Can overheat'],
      });
    }
  });

  it('lets a note written by hand win over the list, and keeps the first instructions', () => {
    const [detail] = assembleRecallDetails(
      [
        recallRow(1, {
          recallNumber: '24724',
          remedy: 'Contact FENGM for a full refund.',
          listed: listed({
            remedyOptions: ['Dispose'],
            remedy: 'Consumers are urged to dispose of the product.',
            soldAt: 'Amazon.com',
          }),
        }),
      ],
      [],
      [{ recallId: 1, option: 'Refund' }]
    );
    expect(detail).toMatchObject({
      remedyOptions: ['Dispose of it', 'seller not cooperating'],
      // The page puts this under "What the recall notice said before that".
      remedy: 'Contact FENGM for a full refund.',
      soldAt: 'Amazon.com',
    });
  });

  // The API still offers a refund for all eight. As the list had them on 2026-12-21: where the
  // company has closed it says that nothing is left, and the others keep a note, which says more.
  it.each([
    ['22724', 'Dispose, No Remedy Available', 'None available · Dispose of it'],
    ['22126', 'Dispose, No Remedy Available', 'None available · Dispose of it'],
    ['23033', 'Dispose, No Remedy Available', 'None available · Dispose of it'],
    ['23165', 'Dispose, No Remedy Available', 'None available · Dispose of it'],
    ['24724', 'Dispose', 'Dispose of it · seller not cooperating'],
    ['24230', 'Dispose', 'Dispose of it · seller not cooperating'],
    ['24340', 'Dispose', 'Dispose of it · seller not cooperating'],
    ['25158', 'Dispose', 'Dispose of it'],
  ])('offers no refund for %s, whose list entry says "%s"', (recallNumber, type, shown) => {
    const [detail] = assembleRecallDetails(
      [recallRow(1, { recallNumber, listed: listed({ remedyOptions: type.split(', ') }) })],
      [],
      [{ recallId: 1, option: 'Refund' }]
    );
    expect(detail!.remedyOptions.join(' · ')).toBe(shown);
    expect(detail!.note === null).toBe(type.includes('No Remedy'));
    // Nor does it come up under the search page's Refund filter.
    const entry = toSearchEntry(detail!);
    expect(findRecalls([entry], '', null, null, 'Refund')).toEqual([]);
    expect(findRecalls([entry], '', null, null, null)).toHaveLength(1);
  });

  it('attaches hazards and remedy options, listing each category and option once', () => {
    const [detail] = assembleRecallDetails(
      [recallRow(1)],
      [
        { recallId: 1, name: 'Can overheat' },
        { recallId: 1, name: 'Can burn' },
        { recallId: 1, name: 'Contains lead' },
      ],
      [
        { recallId: 1, option: 'Refund' },
        { recallId: 1, option: 'Refund' },
        { recallId: 1, option: 'Replace' },
      ]
    );
    expect(detail.hazardTexts).toEqual(['Can overheat', 'Can burn', 'Contains lead']);
    expect(detail.hazardTags).toEqual([
      { slug: 'fire', label: 'Fire, burn, or shock' },
      { slug: 'chemical', label: 'Lead or chemical exposure' },
    ]);
    expect(detail.remedyOptions).toEqual(['Refund', 'Replace']);
  });

  it("sorts a recall by its own title when CPSC's API sends another recall's", () => {
    // As CPSC sent it: a pool recall under the title of a plush toy recall.
    const [detail] = assembleRecallDetails(
      [
        recallRow(1, {
          title:
            'Hobby Lobby Recalls Giraffe and Llama Plush Toys with Clips Due to Drowning Hazard; Manufactured by Starmatrix Group',
          url: 'https://www.cpsc.gov/Recalls/2026/Sunneday-and-Blue-Bay-Above-Ground-Pools-48-Inches-and-Taller-Recalled-Due-to-Drowning-Hazard-Manufactured-by-Starmatrix-Group',
          productIdentifiers: [
            { name: 'Sunneday and Blue Bay brand above-ground pools', model: null },
          ],
        }),
      ],
      [],
      []
    );
    expect(detail.title).toMatch(/^Sunneday and Blue Bay Above Ground Pools /);
    expect(detail.productTypes.map(({ slug }) => slug)).toEqual(['playground']);
  });

  it('ignores child rows whose recall is missing', () => {
    const details = assembleRecallDetails(
      [recallRow(1)],
      [{ recallId: 99, name: 'Orphan' }],
      [{ recallId: 99, option: 'Refund' }]
    );
    expect(details).toHaveLength(1);
    expect(details[0].hazardTexts).toEqual([]);
  });
});

describe('stored URLs that are not http(s)', () => {
  const bad = ['javascript:alert(1)', 'data:image/png;base64,AA', 'file:///a.jpg', '/a.jpg'];

  it.each(bad)('drops %s from the notice link and the photos', url => {
    const row = recallRow(1, { url, imageUrl: url, images: [{ url, caption: null }] });
    expect(recallImages(row)).toEqual([]);
    expect(recallImages({ ...row, images: [] })).toEqual([]);
    expect(assembleRecallDetails([row], [], [])[0]).toMatchObject({ url: null, imageUrl: null });
  });

  it.each(['http://example.com/a', 'https://example.com/a'])('keeps %s', url => {
    const row = recallRow(1, { url, imageUrl: url });
    expect(assembleRecallDetails([row], [], [])[0]).toMatchObject({ url, imageUrl: url });
  });

  it('uses the first usable photo, with its own caption, as the hero', () => {
    const row = recallRow(1, {
      imageUrl: bad[0],
      imageCaption: 'Bad',
      images: [
        { url: bad[0], caption: 'Bad' },
        { url: 'https://example.com/b.jpg', caption: 'Label' },
      ],
    });
    expect(assembleRecallDetails([row], [], [])[0]).toMatchObject({
      imageUrl: 'https://example.com/b.jpg',
      imageCaption: 'Label',
    });
  });
});

describe('lastUpdatedBySource', () => {
  const seen = (source: 'cpsc' | 'nhtsa', day: string) => ({
    source,
    lastSeen: `2026-10-${day}T12:00:00.000Z`,
  });

  it('takes the newest stamp of each source, whether or not they agree', () => {
    expect(
      lastUpdatedBySource([seen('cpsc', '01'), seen('nhtsa', '02'), seen('cpsc', '02')])
    ).toEqual({ cpsc: '2026-10-02T12:00:00.000Z', nhtsa: '2026-10-02T12:00:00.000Z' });
    expect(
      lastUpdatedBySource([seen('cpsc', '05'), seen('nhtsa', '02'), seen('nhtsa', '01')])
    ).toEqual({ cpsc: '2026-10-05T12:00:00.000Z', nhtsa: '2026-10-02T12:00:00.000Z' });
  });

  it('is null for a source with no recalls', () => {
    expect(lastUpdatedBySource([seen('cpsc', '05')])).toEqual({
      cpsc: '2026-10-05T12:00:00.000Z',
      nhtsa: null,
    });
    expect(lastUpdatedBySource([])).toEqual({ cpsc: null, nhtsa: null });
  });
});

describe('recallSlug', () => {
  it('uses the RecallID for CPSC and the campaign number for NHTSA', () => {
    expect(recallSlug(recallRow(10345, { recallNumber: '26-001' }))).toBe('10345');
    expect(
      recallSlug(recallRow(1_024_001_000, { recallNumber: '24C001000', source: 'nhtsa' }))
    ).toBe('nhtsa-24c001000');
  });

  it('carries the slug onto assembled details and list summaries', () => {
    const [detail] = assembleRecallDetails(
      [recallRow(1_024_001_000, { recallNumber: '24C001000', source: 'nhtsa' })],
      [],
      []
    );
    expect(detail.slug).toBe('nhtsa-24c001000');
    expect(toRecallSummary(detail).slug).toBe('nhtsa-24c001000');
  });
});

describe('toRecallSummary', () => {
  it('gives photo-less NHTSA recalls the car seat illustration, with empty alt text', () => {
    const [nhtsa, cpsc] = assembleRecallDetails(
      [
        recallRow(1_024_001_000, { recallNumber: '24C001000', source: 'nhtsa' }),
        recallRow(1, { recallDate: '2025-01-01T00:00:00' }),
      ],
      [],
      []
    );
    expect(toRecallSummary(nhtsa)).toMatchObject({
      imageUrl: '/images/car-seat.webp',
      imageAlt: '',
    });
    expect(toRecallSummary(cpsc)).toMatchObject({ imageUrl: null, imageAlt: 'Recall 1' });
  });

  it('uses the image caption as alt text, falling back to the title', () => {
    const [withCaption, withoutCaption] = assembleRecallDetails(
      [
        recallRow(2, { imageCaption: 'Front view of the stroller' }),
        recallRow(1, { title: 'Acme Stroller Recall', imageCaption: '' }),
      ],
      [],
      []
    );
    expect(toRecallSummary(withCaption).imageAlt).toBe('Front view of the stroller');
    expect(toRecallSummary(withoutCaption).imageAlt).toBe('Acme Stroller Recall');
  });

  it('sends the row heading and model line, not the remedy text or every identifier', () => {
    const productIdentifiers = ['A1', 'B2', 'C3', 'D4', 'E5'].map((model, i) => ({
      name: `Crib ${i + 1}`,
      model,
    }));
    const [detail] = assembleRecallDetails(
      [recallRow(1, { productIdentifiers, remedy: 'Stop using the crib and contact Acme.' })],
      [],
      []
    );
    const summary = toRecallSummary(detail);
    expect(summary.heading).toEqual({ text: 'Crib 1; Crib 2', more: 3 });
    expect(summary.models).toEqual({ text: 'A1, B2, C3', more: 2 });
    expect(summary).not.toHaveProperty('remedy');
    expect(summary).not.toHaveProperty('productIdentifiers');
  });
});

describe('product types on assembled recalls', () => {
  it('derives labelled types from the title and product names', () => {
    const [detail] = assembleRecallDetails(
      [
        recallRow(1, {
          title: 'Acme Recalls Nursery Products',
          productIdentifiers: [{ name: 'Acme Infant Car Seat', model: 'CS-1' }],
        }),
      ],
      [],
      []
    );
    expect(detail.productTypes).toEqual([{ slug: 'car-seat', label: 'Car seats & boosters' }]);
    expect(toRecallSummary(detail).productTypes).toEqual(detail.productTypes);
  });
});

describe('dropDuplicateRecalls', () => {
  it('keeps the most recently seen copy of a recall number', () => {
    const kept = dropDuplicateRecalls([
      recallRow(10, { recallNumber: '26764', lastSeen: '2026-10-02T00:00:00.000Z' }),
      recallRow(11, { recallNumber: '26764', lastSeen: '2026-09-11T00:00:00.000Z' }),
    ]);
    expect(kept.map(r => r.recallId)).toEqual([10]);
  });

  it('falls back to the lower ID when both copies were seen together', () => {
    const kept = dropDuplicateRecalls([
      recallRow(11, { recallNumber: '26764' }),
      recallRow(10, { recallNumber: '26764' }),
    ]);
    expect(kept.map(r => r.recallId)).toEqual([10]);
  });

  it('keeps every row without a recall number', () => {
    expect(dropDuplicateRecalls([recallRow(1), recallRow(2)])).toHaveLength(2);
  });
});

describe('assembleRecallDetails with duplicates', () => {
  it('drops the duplicate and ignores its child rows', () => {
    const details = assembleRecallDetails(
      [
        recallRow(10, { recallNumber: '26764', lastSeen: '2026-10-02T00:00:00.000Z' }),
        recallRow(11, { recallNumber: '26764', lastSeen: '2026-09-11T00:00:00.000Z' }),
      ],
      [{ recallId: 11, name: 'Tip-over hazard' }],
      [{ recallId: 11, option: 'Refund' }]
    );
    expect(details).toHaveLength(1);
    expect(details[0]).toMatchObject({ recallId: 10, hazardTags: [], remedyOptions: [] });
  });
});

describe('assertRecallsLoaded', () => {
  it('refuses an empty result in CI', () => {
    expect(() => assertRecallsLoaded([], true)).toThrow(/no recalls/);
  });

  it('allows an empty result outside CI, where the pages show their empty states', () => {
    expect(assertRecallsLoaded([], false)).toEqual([]);
  });

  it('passes recalls through unchanged', () => {
    const details = [{ recallId: 1 } as RecallDetail];
    expect(assertRecallsLoaded(details, true)).toBe(details);
  });
});

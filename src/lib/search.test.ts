import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecallRow } from '../db/schema';
import { assembleRecallDetails } from './recall-details';
import { prepareSearch } from './search';
import { toSearchEntry } from './search-index';
import { findRecalls, recallRow, searchEntry } from './test-recalls';

describe('prepareSearch', () => {
  afterEach(() => vi.useRealTimers());

  /** Entries that count how often their text is read. */
  const counted = () => {
    const reads = { count: 0 };
    const entries = ['Acme cribs', 'Bobo strollers'].map(title =>
      Object.defineProperty(searchEntry({ title }), 'text', {
        get() {
          reads.count++;
          return 'model AC-123';
        },
      })
    );
    return { reads, entries };
  };

  it('does the work of the first search ahead of it, and only once', () => {
    vi.useFakeTimers();
    const { reads, entries } = counted();
    prepareSearch(entries);
    expect(reads.count).toBe(0); // not while the page is still busy
    vi.runAllTimers();
    expect(reads.count).toBe(2);
    expect(findRecalls(entries, 'crib ac123')).toEqual([entries[0]]);
    expect(reads.count).toBe(2);
  });

  it('stops when told to', () => {
    vi.useFakeTimers();
    const { reads, entries } = counted();
    prepareSearch(entries)();
    vi.runAllTimers();
    expect(reads.count).toBe(0);
  });
});

describe('a search', () => {
  const entries = assembleRecallDetails(
    [
      recallRow(1, { title: 'Acme Recalls Cribs', soldAt: 'Sold at Target' }),
      recallRow(2, { title: 'Bobo Recalls Strollers', description: 'Folding stroller' }),
    ],
    [{ recallId: 2, name: 'The frame can collapse' }],
    [
      { recallId: 1, option: 'Refund' },
      { recallId: 1, option: 'Replace' },
      { recallId: 2, option: 'Repair' },
    ]
  ).map(toSearchEntry);

  it('matches everything for an empty query', () => {
    expect(findRecalls(entries, '  ')).toHaveLength(2);
  });

  it('requires every term, case-insensitively and in any order', () => {
    expect(findRecalls(entries, 'TARGET crib').map(e => e.recallId)).toEqual([1]);
    expect(findRecalls(entries, 'crib stroller')).toEqual([]);
  });

  it('finds model numbers a list row leaves out', () => {
    const [entry] = assembleRecallDetails(
      [
        recallRow(3, {
          productIdentifiers: ['A1', 'B2', 'C3', 'D4'].map(model => ({ name: null, model })),
        }),
      ],
      [],
      []
    ).map(toSearchEntry);
    expect(entry.models.more).toBe(1);
    expect(findRecalls([entry], 'D4').map(e => e.recallId)).toEqual([3]);
  });

  it('searches product names and model numbers', () => {
    const [entry] = assembleRecallDetails(
      [
        recallRow(3, {
          productIdentifiers: [{ name: 'Acme Infant Sleeper', model: 'IS-204' }],
        }),
      ],
      [],
      []
    ).map(toSearchEntry);
    expect(findRecalls([entry], 'Acme IS-204').map(e => e.recallId)).toEqual([3]);
  });

  it('searches hazard labels', () => {
    expect(findRecalls(entries, 'collapse').map(e => e.recallId)).toEqual([2]);
  });

  it('filters by hazard tag', () => {
    expect(findRecalls(entries, '', 'fall').map(e => e.recallId)).toEqual([2]);
    expect(findRecalls(entries, 'crib', 'fall')).toEqual([]);
  });

  it('filters by product type, alone and with a hazard', () => {
    expect(findRecalls(entries, '', null, ['cribs']).map(e => e.recallId)).toEqual([1]);
    expect(findRecalls(entries, '', 'fall', ['stroller']).map(e => e.recallId)).toEqual([2]);
    expect(findRecalls(entries, '', 'fall', ['cribs'])).toEqual([]);
  });

  it('searches product type labels', () => {
    expect(findRecalls(entries, 'bassinets').map(e => e.recallId)).toEqual([1]);
  });

  it('combines remedy with text, type, and hazard filters', () => {
    expect(findRecalls(entries, '', null, null, 'Refund').map(e => e.recallId)).toEqual([1]);
    expect(findRecalls(entries, 'crib', null, ['cribs'], 'Replace').map(e => e.recallId)).toEqual([
      1,
    ]);
    expect(
      findRecalls(entries, 'stroller', 'fall', ['stroller'], 'Repair').map(e => e.recallId)
    ).toEqual([2]);
    expect(findRecalls(entries, '', 'fall', null, 'Refund')).toEqual([]);
    expect(findRecalls(entries, '', null, null, 'Unknown')).toEqual([]);
  });

  it('matches punctuation and model separator variants', () => {
    const [entry] = assembleRecallDetails(
      [
        recallRow(3, {
          title: 'Fisher-Price stroller',
          productIdentifiers: [{ name: 'Seat', model: 'IS-204' }],
        }),
      ],
      [],
      []
    ).map(toSearchEntry);
    for (const query of [
      'fisher price',
      'fisherprice',
      'IS204',
      'IS 204',
      'IS/204',
      'fisher,stroller',
    ]) {
      expect(findRecalls([entry], query)).toEqual([entry]);
    }
    expect(findRecalls([entry], 'IS205')).toEqual([]);
  });

  it('tolerates one typo in longer words without fuzzy matching short words or models', () => {
    for (const query of ['stroler', 'strolller', 'strollar', 'strollre']) {
      expect(findRecalls(entries, query).map(e => e.recallId)).toEqual([2]);
    }
    expect(findRecalls(entries, 'stroler TARGET')).toEqual([]);
    expect(findRecalls(entries, 'strolxr')).toEqual([]);
    expect(findRecalls(entries, 'crab')).toEqual([]);
  });

  describe('on wording from real recalls', () => {
    // Newest first, as the site passes them; the ID is the position.
    const titled = (...rows: (string | Partial<RecallRow>)[]) =>
      rows.map((row, i) => {
        const overrides = typeof row === 'string' ? { title: row } : row;
        const [entry] = assembleRecallDetails([recallRow(i, overrides)], [], []);
        return toSearchEntry(entry!);
      });
    const ids = (rows: ReturnType<typeof titled>, query: string) =>
      findRecalls(rows, query).map(entry => entry.recallId);

    it('matches from the start of a word, not inside one', () => {
      const rows = titled(
        { title: 'Acme Recalls Coolers', description: 'The lid that is described as gray' },
        'Bobo Recalls Sun Hats',
        'Kikea Store Recalls Cribs'
      );
      expect(ids(rows, 'hat')).toEqual([1]);
      expect(ids(rows, 'crib')).toEqual([2]);
      expect(ids(rows, 'ikea')).toEqual([]);
      expect(ids(rows, 'kik')).toEqual([2]);
    });

    it('takes a short word whole, or as the start of one still being typed', () => {
      const rows = titled('Acme Recalls Cartoon Lamps', 'Bobo Recalls Car Seats');
      expect(ids(rows, 'car')).toEqual([1]);
      expect(ids(rows, 'cars')).toEqual([1]);
      expect(ids(rows, 'cart')).toEqual([0]);
      expect(ids(rows, 'lam')).toEqual([0]);
    });

    it('treats singular and plural alike', () => {
      const rows = titled('Acme Recalls Toddler Bed', 'Acme Recalls Batteries', 'A Red Dress');
      expect(ids(rows, 'beds')).toEqual([0]);
      expect(ids(rows, 'battery')).toEqual([1]);
      expect(ids(rows, 'dresses')).toEqual([2]);
      expect(ids(titled('Acme Recalls Dressers', 'Two Dresses'), 'dresses')).toEqual([1]);
    });

    it('ignores how compound words are spaced', () => {
      const rows = titled('Acme Recalls Car Seats', 'Acme Recalls Highchairs');
      expect(ids(rows, 'carseat')).toEqual([0]);
      expect(ids(rows, 'car-seats')).toEqual([0]);
      expect(ids(rows, 'high chair')).toEqual([1]);
      expect(ids(titled('BabyBjörn Recalls Carriers'), 'baby bjorn')).toEqual([0]);
      const model = { productIdentifiers: [{ name: 'Lamp', model: 'AC123' }] };
      // The adapter's "AC" is a whole word, so "AC" alone no longer finds the start of "AC123".
      expect(ids(titled(model, 'AC Adapter'), 'ac 123')).toEqual([0]);
    });

    it('finds products by other names for them', () => {
      const rows = titled(
        'Acme Recalls Play Yards',
        'Acme Recalls Strollers',
        'Acme Recalls Cribs',
        'Acme Recalls Safety Gates in Packages for Play'
      );
      for (const query of [
        'playpen',
        'play pens',
        'playard',
        'pack n play',
        "Pack 'n Play",
        'pack and play',
        'pack & play',
      ])
        // Then the crib, through its category: "Cribs, bassinets & play yards".
        expect(ids(rows, query)).toEqual([0, 2]);
      for (const query of ['pram', 'pushchairs', 'buggy', 'buggies'])
        expect(ids(rows, query)).toEqual([1]);
      // And the other way round.
      expect(ids(rows, 'cot')).toEqual([2, 0]);
      // Only that way round: a dune buggy is no stroller.
      expect(ids(titled('Acme Recalls Dune Buggy Toys'), 'stroller')).toEqual([]);
    });

    it('does not take a known name for a typo of something else', () => {
      const rows = titled('Acme Recalls Swings', 'Acme Recalls Infant Carriers');
      expect(ids(rows, 'sling')).toEqual([1]);
      expect(ids(rows, 'swimg')).toEqual([0]);
    });

    it('does not require filler, or words for who a product is for', () => {
      const rows = titled('Acme Recalls Safety Gates', 'Bobo Recalls Baby Bottles');
      expect(ids(rows, 'baby gate')).toEqual([0]);
      expect(ids(rows, 'a gate for the kids')).toEqual([0]);
      expect(ids(rows, 'baby')).toEqual([1]);
    });

    it('lists names first, then other text, then category names, newest first in each', () => {
      const rows = titled(
        'Acme Recalls Infant Bouncers',
        { title: 'Acme Recalls Toys', description: 'Clips on to walkers' },
        'Bobo Recalls Infant Walkers',
        {
          title: 'Cozy Recalls Seats',
          productIdentifiers: [{ name: 'Cozy Walker', model: null }],
        }
      );
      // Found by its category, "Bouncers, swings & walkers".
      expect(rows[0]!.title).not.toMatch(/walker/i);
      expect(ids(rows, 'walker')).toEqual([2, 3, 1, 0]);
      expect(ids(rows, '')).toEqual([0, 1, 2, 3]);
    });
  });
});

describe('company names in search', () => {
  it('finds a recall by an importer named only in companyNames', () => {
    const details = assembleRecallDetails(
      [
        recallRow(1, { title: 'Bed Rails Recalled', companyNames: ['Papablic, Inc., of Chicago'] }),
        recallRow(2, { title: 'Strollers Recalled' }),
      ],
      [],
      []
    );
    const found = findRecalls(details.map(toSearchEntry), 'papablic');
    expect(found.map(entry => entry.recallId)).toEqual([1]);
  });
});

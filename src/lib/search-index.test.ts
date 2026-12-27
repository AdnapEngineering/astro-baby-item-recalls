import { describe, expect, it } from 'vitest';
import { assembleRecallDetails } from './recall-details';
import { entryShape, searchableProse, searchIndexName, toSearchEntry } from './search-index';
import { findRecalls, recallRow } from './test-recalls';

describe('entryShape', () => {
  it('lists every key path, including those inside array elements', () => {
    expect(
      entryShape([
        { a: 1, b: { c: null }, d: [] },
        { a: 2, b: { c: 'x' }, d: [{ e: true }] },
      ])
    ).toEqual(['a', 'b', 'b.c', 'd', 'd[].e']);
  });
});

describe('searchableProse', () => {
  it('drops the words a query drops, and punctuation around words', () => {
    expect(searchableProse('This recall involves cribs, sold in "white" (and gray) for $35.')).toBe(
      'This recall involves cribs sold white gray 35'
    );
  });

  it('keeps what could be a model number', () => {
    expect(searchableProse('Models IS 204, A 100 and AC-123/B are included.')).toBe(
      'Models IS 204 A 100 AC-123/B included'
    );
  });

  it('is empty without text', () => {
    expect(searchableProse(null)).toBe('');
  });
});

describe('toSearchEntry', () => {
  it('does not repeat what the row already holds, but still finds it', () => {
    const [entry] = assembleRecallDetails(
      [recallRow(1, { title: 'Acme Recalls Cribs Due to Fall Hazard', soldAt: 'Sold at Target' })],
      [],
      []
    ).map(toSearchEntry);
    expect(entry!.text).toBe('sold at target');
    for (const query of ['acme', 'fall', 'collapse', 'cribs from target'])
      expect(findRecalls([entry!], query)).toHaveLength(1);
  });
});

describe('searchIndexName', () => {
  const entry = { recallId: 1, heading: { text: 'Crib', more: 0 }, hazardTags: [] as unknown[] };

  it('keeps the name when only the values change', () => {
    const name = searchIndexName([entry]);
    expect(name).toMatch(/^search-index\.[0-9a-f]{12}$/);
    expect(searchIndexName([{ ...entry, recallId: 2, heading: { text: 'Cot', more: 3 } }])).toBe(
      name
    );
  });

  it('changes the name when a field is added, removed or renamed', () => {
    const name = searchIndexName([entry]);
    const { heading: _, ...withoutHeading } = entry;
    expect(searchIndexName([withoutHeading])).not.toBe(name);
    expect(searchIndexName([{ ...entry, models: { text: '', more: 0 } }])).not.toBe(name);
    expect(searchIndexName([{ ...entry, hazardTags: [{ slug: 'fall', label: 'Fall' }] }])).not.toBe(
      name
    );
  });
});

import { describe, expect, it } from 'vitest';
import { formatRecallDate, productHeading, summarizeModels } from './format';

describe('formatRecallDate', () => {
  it('formats a CPSC timestamp in en-US medium style', () => {
    expect(formatRecallDate('2026-07-30T00:00:00')).toBe('Jul 30, 2026');
  });

  it('returns a malformed value unchanged rather than "Invalid Date"', () => {
    expect(formatRecallDate('not a date')).toBe('not a date');
  });
});

describe('productHeading', () => {
  it('names distinct products and counts the rest', () => {
    expect(
      productHeading([
        { name: 'Crib A' },
        { name: ' Crib A ' },
        { name: null },
        { name: 'Crib B' },
        { name: 'Crib C' },
      ])
    ).toEqual({ text: 'Crib A; Crib B', more: 1 });
  });

  it('is empty when no product is named, so the row can fall back to the title', () => {
    expect(productHeading([{ name: null }, { name: '  ' }])).toEqual({ text: '', more: 0 });
  });
});

describe('summarizeModels', () => {
  it('lists distinct models and counts the rest', () => {
    expect(summarizeModels(['A1', 'A1', null, 'B2', 'C3', 'D4'].map(model => ({ model })))).toEqual(
      { text: 'A1, B2, C3', more: 1 }
    );
  });
});

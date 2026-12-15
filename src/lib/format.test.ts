import { describe, expect, it } from 'vitest';
import { formatRecallDate, metaDescription, productHeading, summarizeModels } from './format';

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

describe('metaDescription', () => {
  it('falls back when the text is missing or blank', () => {
    expect(metaDescription(null, 'Fallback')).toBe('Fallback');
    expect(metaDescription(undefined, 'Fallback')).toBe('Fallback');
    expect(metaDescription('', 'Fallback')).toBe('Fallback');
    expect(metaDescription(' \n ', 'Fallback')).toBe('Fallback');
  });

  it('collapses whitespace and keeps text within the limit unchanged', () => {
    expect(metaDescription('  Acme   cribs\nrecalled ', 'x')).toBe('Acme cribs recalled');
    expect(metaDescription('a'.repeat(160), 'x')).toBe('a'.repeat(160));
  });

  it('shortens long text at a word boundary, without trailing punctuation', () => {
    const result = metaDescription('The crib, sold at stores, can break apart.', 'x', 24);
    expect(result).toBe('The crib, sold at…');
    expect(result.length).toBeLessThanOrEqual(24);
  });

  it('cuts a single word longer than the limit', () => {
    expect(metaDescription('a'.repeat(30), 'x', 10)).toBe(`${'a'.repeat(9)}…`);
  });
});

import { describe, expect, it } from 'vitest';
import { coverageText } from './coverage';

const cpsc = (recallDate: string) => ({ source: 'cpsc' as const, recallDate });
const nhtsa = (recallDate: string) => ({ source: 'nhtsa' as const, recallDate });

describe('coverageText', () => {
  it('names the month of the oldest CPSC recall, whatever the order', () => {
    expect(
      coverageText([cpsc('2026-12-17T00:00:00'), cpsc('2025-04-24T00:00:00'), cpsc('2025-05-01')])
    ).toBe('CPSC recalls since April 2025 and car seat recalls since 2021');
  });

  it('does not slip into the month before for a recall dated the first', () => {
    expect(coverageText([cpsc('2015-01-01T00:00:00')])).toContain('since January 2015');
  });

  it('does not take a car seat recall for the oldest CPSC one', () => {
    expect(coverageText([nhtsa('2021-03-08T00:00:00'), cpsc('2025-04-24T00:00:00')])).toContain(
      'CPSC recalls since April 2025'
    );
  });

  it('claims no CPSC recalls when there are none', () => {
    expect(coverageText([])).toBe('car seat recalls since 2021');
  });
});

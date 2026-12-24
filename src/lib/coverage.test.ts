import { describe, expect, it } from 'vitest';
import { coverageText, cpscSince } from './coverage';

const lastSeen = '2026-12-23T18:25:00.000Z';
const cpsc = (recallDate: string) => ({ source: 'cpsc' as const, recallDate, lastSeen });
const nhtsa = (recallDate: string) => ({ source: 'nhtsa' as const, recallDate, lastSeen });

describe('coverageText', () => {
  it('names the month of the oldest CPSC recall, whatever the order, and the last update', () => {
    expect(
      coverageText([cpsc('2025-06-20T00:00:00'), cpsc('2025-04-24T00:00:00'), cpsc('2025-05-01')])
    ).toBe('CPSC recalls since April 2025 and car seat recalls since 2021, as of Dec 23, 2026');
  });

  it('stops at a gap, so recalls loaded ahead of the years between do not count', () => {
    const loaded = [cpsc('2025-06-20'), cpsc('2025-04-24'), cpsc('2018-03-01'), cpsc('2018-02-01')];
    expect(coverageText(loaded)).toContain('CPSC recalls since April 2025');
    // As long as CPSC itself has gone without one.
    expect(coverageText([cpsc('2020-10-21'), cpsc('2020-08-27')])).toContain('since August 2020');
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
    expect(cpscSince([nhtsa('2021-03-08T00:00:00')])).toBeNull();
  });
});

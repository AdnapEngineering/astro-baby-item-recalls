import { describe, expect, it } from 'vitest';
import { asOf, formatDay, freshness } from './freshness';

const cpsc = (lastSeen: string) => ({ source: 'cpsc' as const, lastSeen });
const nhtsa = (lastSeen: string) => ({ source: 'nhtsa' as const, lastSeen });

describe('formatDay', () => {
  it('gives the day in the US, not the one after for an update that ends past midnight UTC', () => {
    expect(formatDay('2026-12-08T00:58:00.000Z')).toBe('Dec 7, 2026');
  });
});

describe('freshness', () => {
  it('gives one date while both agencies were updated on the same day', () => {
    expect(
      freshness([cpsc('2026-12-23T18:25:00.000Z'), nhtsa('2026-12-23T18:26:00.000Z')])
    ).toEqual([
      {
        what: 'Recall data',
        at: '2026-12-23T18:25:00.000Z',
        day: 'Dec 23, 2026',
        agencies: ['CPSC', 'NHTSA'],
      },
    ]);
  });

  it('gives each agency its own date once they differ', () => {
    const updates = freshness([
      cpsc('2026-12-23T18:25:00.000Z'),
      nhtsa('2026-12-19T18:26:00.000Z'),
    ]);
    expect(updates.map(({ what, day }) => [what, day])).toEqual([
      ['CPSC recalls', 'Dec 23, 2026'],
      ['Car seat recalls', 'Dec 19, 2026'],
    ]);
  });

  it('takes the last time any recall of an agency was seen, as older ones are checked less often', () => {
    const updates = freshness([cpsc('2026-11-01T18:00:00.000Z'), cpsc('2026-12-23T18:25:00.000Z')]);
    expect(updates.map(({ day }) => day)).toEqual(['Dec 23, 2026']);
  });
});

describe('asOf', () => {
  it('names the older date, so that it never claims too much', () => {
    expect(asOf([cpsc('2026-12-23T18:25:00.000Z'), nhtsa('2026-12-19T18:26:00.000Z')])).toBe(
      'as of Dec 19, 2026'
    );
  });

  it('says nothing without recalls', () => {
    expect(asOf([])).toBe('');
  });
});

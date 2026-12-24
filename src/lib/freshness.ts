import { lastUpdatedBySource, type RecallDetail } from './recall-details';

/**
 * How old the data may get before every page says so. The longest gap between two good updates from
 * 2026-10-09 to 2026-12-23 was 53 hours, after one failed run.
 */
export const STALE_AFTER_DAYS = 4;

// In Pacific time: updates often finish after midnight UTC, and in that zone a page would be dated
// tomorrow for someone in the US.
const DAY = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeZone: 'America/Los_Angeles',
});

/** The day of an update, as "Dec 23, 2026". */
export const formatDay = (at: string) => DAY.format(new Date(at));

type Seen = Pick<RecallDetail, 'source' | 'lastSeen'>;
export type Agency = 'CPSC' | 'NHTSA';
export type Freshness = { what: string; at: string; day: string; agencies: Agency[] };

/**
 * When the data was last updated: one entry while the agencies' days agree, else one for each. The
 * NHTSA ingest may fail without stopping the deploy, and the fresher date must not cover for it.
 */
export function freshness(details: Seen[]): Freshness[] {
  const { cpsc, nhtsa } = lastUpdatedBySource(details);
  if (cpsc && nhtsa && formatDay(cpsc) === formatDay(nhtsa)) {
    const at = cpsc < nhtsa ? cpsc : nhtsa;
    return [{ what: 'Recall data', at, day: formatDay(at), agencies: ['CPSC', 'NHTSA'] }];
  }
  const entry = (what: string, at: string | null, agency: Agency): Freshness[] =>
    at ? [{ what, at, day: formatDay(at), agencies: [agency] }] : [];
  return [...entry('CPSC recalls', cpsc, 'CPSC'), ...entry('Car seat recalls', nhtsa, 'NHTSA')];
}

/** "as of Dec 23, 2026", by the older date where the two differ, so it never claims too much. */
export function asOf(details: Seen[]): string {
  const [oldest] = freshness(details).sort((a, b) => a.at.localeCompare(b.at));
  return oldest ? `as of ${oldest.day}` : '';
}

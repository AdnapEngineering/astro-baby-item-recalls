import { asOf } from './freshness';
import { NHTSA_MIN_RECALL_DATE } from './nhtsa';
import type { RecallDetail } from './recall-details';

/**
 * Longer than CPSC goes without recalling a children's product (55 days at most from 2018 to
 * 2020, 21 since April 2025), so a longer gap means recalls that have not been loaded.
 */
const MAX_GAP_DAYS = 75;
const DAY_MS = 24 * 60 * 60 * 1000;

type Dated = Pick<RecallDetail, 'source' | 'recallDate'>;

/**
 * The month the site's CPSC recalls start, "April 2025", or null without any. It is the oldest one
 * reached from the newest without a gap: older years are loaded a slice at a time, and one loaded
 * ahead of its neighbours does not count yet.
 */
export function cpscSince(details: Dated[]): string | null {
  // The date alone, as UTC: with its midnight time a build west of UTC would name the month before.
  const days = details
    .filter(({ source }) => source === 'cpsc')
    .map(({ recallDate }) => Date.parse(`${recallDate.slice(0, 10)}T00:00:00Z`))
    .sort((a, b) => b - a);
  if (!days.length) return null;
  const gap = days.findIndex((day, i) => day - days[i + 1]! > MAX_GAP_DAYS * DAY_MS);
  const oldest = new Date(days.at(gap)!);
  return oldest.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
}

/** The year the site's car seat recalls start: the ingest's cutoff, as it loads them all at once. */
export const CAR_SEATS_SINCE = NHTSA_MIN_RECALL_DATE.slice(0, 4);

/**
 * What the site's recalls cover: "CPSC recalls since April 2025 and car seat recalls since 2021, as
 * of Dec 23, 2026". Shown wherever finding nothing could be read as "never recalled", so it must
 * not claim too much.
 */
export function coverageText(details: (Dated & Pick<RecallDetail, 'lastSeen'>)[]): string {
  const carSeats = `car seat recalls since ${CAR_SEATS_SINCE}`;
  const month = cpscSince(details);
  const what = month ? `CPSC recalls since ${month} and ${carSeats}` : carSeats;
  return [what, asOf(details)].filter(Boolean).join(', ');
}

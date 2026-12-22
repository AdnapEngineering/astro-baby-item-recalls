import { NHTSA_MIN_RECALL_DATE } from './nhtsa';
import type { RecallDetail } from './recall-details';

/**
 * How far back the site's recalls go: "CPSC recalls since April 2025 and car seat recalls since
 * 2021". Shown wherever finding nothing could be read as "never recalled". The CPSC date is that
 * of the oldest recall stored, so it follows a backfill by itself; NHTSA's is the ingest's cutoff.
 */
export function coverageText(details: Pick<RecallDetail, 'source' | 'recallDate'>[]): string {
  const carSeats = `car seat recalls since ${NHTSA_MIN_RECALL_DATE.slice(0, 4)}`;
  const oldest = details
    .filter(({ source }) => source === 'cpsc')
    .reduce<string | null>(
      (min, { recallDate }) => (min === null || recallDate < min ? recallDate : min),
      null
    );
  if (!oldest) return carSeats;
  // The date alone, as UTC: with its midnight time a build west of UTC would name the month before.
  const month = new Date(`${oldest.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  });
  return `CPSC recalls since ${month} and ${carSeats}`;
}

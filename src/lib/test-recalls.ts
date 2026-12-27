import type { RecallRow } from '../db/schema';
import { assembleRecallDetails } from './recall-details';
import { searchRecalls, type SearchEntry } from './search';
import { toSearchEntry } from './search-index';

// For the unit tests only.

/** A recall as the database has it, with nothing but what a test is about. */
export function recallRow(recallId: number, overrides: Partial<RecallRow> = {}): RecallRow {
  return {
    recallId,
    recallNumber: null,
    source: 'cpsc',
    title: `Recall ${recallId}`,
    description: null,
    productIdentifiers: [],
    recallDate: '2026-01-01T00:00:00',
    lastPublishDate: null,
    url: null,
    imageUrl: null,
    imageCaption: null,
    images: [],
    companyNames: [],
    consumerContact: null,
    remedy: null,
    injuries: null,
    unitsText: null,
    soldAt: null,
    country: null,
    listed: null,
    firstSeen: '2026-01-02T00:00:00.000Z',
    lastSeen: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

/** A recall as the search has it, made as the build makes it. */
export function searchEntry(overrides: Partial<RecallRow>, recallId = 1): SearchEntry {
  const [detail] = assembleRecallDetails([recallRow(recallId, overrides)], [], []);
  return toSearchEntry(detail!);
}

/** What a search finds for every word typed, without the closest matches it offers otherwise. */
export function findRecalls(...search: Parameters<typeof searchRecalls>): SearchEntry[] {
  const { match, recalls } = searchRecalls(...search);
  return match === 'some' ? [] : recalls;
}

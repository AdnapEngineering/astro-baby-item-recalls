import { toRecallSummary, type RecallDetail } from './recall-details';
import type { SearchEntry } from './search';

// Build time only. Kept apart from search.ts, which the search island imports: this module
// reaches recall-details.ts and through it recalls.ts, whose zod schemas and keyword tables
// would otherwise be bundled into the browser.

export function toSearchEntry(detail: RecallDetail): SearchEntry {
  // Every entry ships to the browser in search-index.json, so the long prose fields are
  // left out: hazard paragraphs are represented by their labels, and contact text's
  // boilerplate ("call", "email", "online") would match almost any short query anyway.
  // Company names are in: a brand is often named only as the importer, not in the title.
  // Every model number is in, though a list row shows only the first few.
  const haystack = [
    detail.title,
    detail.description,
    ...detail.productIdentifiers.flatMap(product => [product.name, product.model]),
    detail.soldAt,
    ...detail.companyNames,
    detail.recallNumber,
    ...detail.hazardTags.map(tag => tag.label),
    ...detail.productTypes.map(type => type.label),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return { ...toRecallSummary(detail), haystack };
}

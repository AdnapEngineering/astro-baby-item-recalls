import { createHash } from 'node:crypto';
import { toRecallSummary, type RecallDetail } from './recall-details';
import { FILLER, type SearchEntry } from './search';

// Build time only. Kept apart from search.ts, which the search island imports: this module
// reaches recall-details.ts and through it recalls.ts, whose zod schemas and keyword tables
// would otherwise be bundled into the browser.

/**
 * Prose without what no search looks for: words a query drops too, and punctuation around words.
 * Only lowercase words, as "IS 204" and "A 100" are model numbers. Repeated over a thousand
 * recalls, these are a fifth of the index file.
 */
export function searchableProse(text: string | null): string {
  return (text ?? '')
    .replace(/(?<![\p{L}\p{N}])[.,;:!?()"“”'‘’$-]+|[.,;:!?()"“”'‘’-]+(?![\p{L}\p{N}])/gu, ' ')
    .split(/\s+/)
    .filter(word => word && !FILLER.has(word))
    .join(' ');
}

export function toSearchEntry(detail: RecallDetail): SearchEntry {
  // Every entry ships to the browser in the search index file, so what the row already holds
  // (the title, and the hazard and product labels) is not repeated, and the long prose fields
  // are left out: hazard paragraphs are represented by their labels, and contact text's
  // boilerplate ("call", "email", "online") would match almost any short query anyway.
  // Company names are in: a brand is often named only as the importer, not in the title.
  // Every model number is in, though a list row shows only the first few.
  const text = [
    searchableProse(detail.description),
    ...detail.productIdentifiers.flatMap(product => [product.name, product.model]),
    searchableProse(detail.soldAt),
    ...detail.companyNames,
    detail.recallNumber,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return { ...toRecallSummary(detail), text };
}

/**
 * Every key path in the entries, such as "heading.text" or "hazardTags[].slug": the shape the
 * search island reads, apart from the values. Array element paths come from every element,
 * so one recall with a field is enough to record it.
 */
export function entryShape(entries: unknown[]): string[] {
  const paths = new Set<string>();
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, `${path}[]`);
    } else if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        const childPath = path ? `${path}.${key}` : key;
        paths.add(childPath);
        walk(child, childPath);
      }
    }
  };
  for (const entry of entries) walk(entry, '');
  return [...paths].sort();
}

/**
 * The index's file name, with a hash of its entries' shape: `search-index.<12 hex>`.
 *
 * GitHub Pages lets browsers cache pages and the index for ten minutes, so a search page can
 * meet an index from another build. When the entries changed shape (#39 replaced
 * productIdentifiers with heading and models) that crashed the island. Naming the file by
 * shape means a page only finds an index its rows can read: after a shape change, a page cached
 * from the earlier build asks for a file the deploy removed, gets a 404, and shows its "search is
 * unavailable" message. A daily data refresh keeps the name, so cached pages keep working.
 */
export function searchIndexName(entries: unknown[]): string {
  const hash = createHash('sha256').update(entryShape(entries).join('\n')).digest('hex');
  return `search-index.${hash.slice(0, 12)}`;
}

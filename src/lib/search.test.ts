import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { filterRecalls, prepareSearch, type SearchEntry } from './search';

describe('search.ts', () => {
  // The search island bundles this module. A value import would bring its dependencies to the
  // browser too: recall-details.ts reaches recalls.ts, whose zod schemas and keyword tables
  // once made up most of the island's script. Build-time helpers belong in search-index.ts.
  it('imports only types, so nothing else is bundled into the search island', () => {
    const source = readFileSync(new URL('./search.ts', import.meta.url), 'utf8');
    const imports = source.match(/^import\b[^;]*;/gm) ?? [];
    expect(imports.filter(statement => !/^import type\b/.test(statement))).toEqual([]);
  });
});

describe('prepareSearch', () => {
  afterEach(() => vi.useRealTimers());

  /** Entries that count how often their text is read. */
  const counted = () => {
    const reads = { count: 0 };
    const entries = ['Acme cribs', 'Bobo strollers'].map(title => ({
      title,
      heading: { text: '', more: 0 },
      hazardTags: [],
      productTypes: [],
      remedyOptions: [],
      get text() {
        reads.count++;
        return 'model AC-123';
      },
    })) as unknown as SearchEntry[];
    return { reads, entries };
  };

  it('does the work of the first search ahead of it, and only once', () => {
    vi.useFakeTimers();
    const { reads, entries } = counted();
    prepareSearch(entries);
    expect(reads.count).toBe(0); // not while the page is still busy
    vi.runAllTimers();
    expect(reads.count).toBe(2);
    expect(filterRecalls(entries, 'crib ac123')).toEqual([entries[0]]);
    expect(reads.count).toBe(2);
  });

  it('stops when told to', () => {
    vi.useFakeTimers();
    const { reads, entries } = counted();
    prepareSearch(entries)();
    vi.runAllTimers();
    expect(reads.count).toBe(0);
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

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

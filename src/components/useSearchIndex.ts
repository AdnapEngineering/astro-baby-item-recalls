import { useEffect, useState } from 'react';
import type { SearchEntry } from '../lib/search';

/** Fetches the static search index once `enabled`; `entries` is null until it has arrived. */
export function useSearchIndex(indexUrl: string, enabled = true) {
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    fetch(indexUrl)
      .then(response => {
        if (!response.ok) throw new Error(`Search index returned ${response.status}`);
        return response.json() as Promise<SearchEntry[]>;
      })
      .then(data => !cancelled && setEntries(data))
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [indexUrl, enabled]);

  return { entries, loadFailed };
}

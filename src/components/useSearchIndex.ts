import { useEffect, useState } from 'react';
import type { SearchEntry } from '../lib/search';

/**
 * Fetches the static search index once `enabled`, and only once; `entries` is null until it has
 * arrived.
 * After a failure `retry` fetches it again. `loadFailed` stays true until that succeeds, so the
 * message holding the retry button, and keyboard focus with it, does not come and go.
 */
export function useSearchIndex(indexUrl: string, enabled = true) {
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled || entries) return;
    let cancelled = false;
    fetch(indexUrl)
      .then(response => {
        if (!response.ok) throw new Error(`Search index returned ${response.status}`);
        return response.json() as Promise<SearchEntry[]>;
      })
      .then(data => {
        if (cancelled) return;
        setEntries(data);
        setLoadFailed(false);
        setRetrying(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setRetrying(false);
      });
    return () => {
      cancelled = true;
    };
  }, [indexUrl, enabled, attempt]);

  function retry() {
    if (retrying) return;
    setRetrying(true);
    setAttempt(a => a + 1);
  }

  return { entries, loadFailed, retrying, retry };
}

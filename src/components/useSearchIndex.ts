import { useEffect, useRef, useState } from 'react';
import type { SearchEntry } from '../lib/search';

/** How long a download may take before the page offers another try. */
const SLOW_MS = 10_000;

/**
 * Fetches the static search index once `enabled`, and only once; `entries` is null until it has
 * arrived.
 * After a failure `retry` fetches it again. `loadFailed` stays true until that succeeds, so the
 * message holding the retry button, and keyboard focus with it, does not come and go.
 * `slow` is for a download that neither arrives nor fails. It is never cut off, not by `retry`
 * either, as a slow connection may still finish it: whichever arrives first is used.
 */
export function useSearchIndex(indexUrl: string, enabled = true) {
  const [entries, setEntries] = useState<SearchEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(attempt);
  /** Stops the downloads still under way once one has arrived. */
  const [arrived] = useState(() => new AbortController());

  useEffect(() => {
    if (!enabled || entries) return;
    latest.current = attempt;
    const wait = setTimeout(() => {
      setSlow(true);
      setRetrying(false);
    }, SLOW_MS);
    // A second try that used the browser's cache would wait there for the first.
    fetch(indexUrl, { cache: attempt ? 'reload' : 'default', signal: arrived.signal })
      .then(response => {
        if (!response.ok) throw new Error(`Search index returned ${response.status}`);
        return response.json() as Promise<SearchEntry[]>;
      })
      .then(data => {
        if (arrived.signal.aborted) return;
        arrived.abort();
        setEntries(data);
        setLoadFailed(false);
        setRetrying(false);
      })
      .catch(() => {
        // An earlier download that fails says nothing about the one under way.
        if (arrived.signal.aborted || latest.current !== attempt) return;
        setLoadFailed(true);
        setSlow(false);
        setRetrying(false);
      })
      .finally(() => clearTimeout(wait));
    return () => clearTimeout(wait);
  }, [indexUrl, enabled, attempt]);

  function retry() {
    if (retrying) return;
    setRetrying(true);
    setAttempt(a => a + 1);
  }

  return { entries, loadFailed, slow: slow && !entries, retrying, retry };
}

import {
  buildApiUrl,
  CpscUnavailableError,
  parseRecallResponse,
  RecallSchemaError,
  splitWindow,
  type RecallItem,
  type RecallResponse,
  type RecallWindow,
  type RejectedRecord,
} from '../src/lib/recalls';

/**
 * Longest date range requested at once. On 2026-10-08 the API failed every 30-day query
 * with its error record while 7-, 14- and 21-day queries all succeeded — its database
 * appears to time out on larger result sets. 7 leaves a wide margin.
 */
export const MAX_WINDOW_DAYS = 7;

/**
 * Wait between chunks. The daily run asks five times and would not need it, but a backfill asks
 * hundreds of times: on 2026-12-22 about 370 requests in half a minute got the sender refused with
 * a 403 for well over half an hour.
 */
export const CHUNK_PAUSE_MS = 1_000;

/**
 * Past this many unreadable records in one window, CPSC has changed its format rather than left a
 * hole in a record or two, and the run fails so that someone looks.
 */
export const MAX_REJECTED = 3;

type Options = {
  attempts?: number;
  /** Wait before the first retry; doubles after each failed attempt. */
  baseDelayMs?: number;
  // Injectable so tests run without the network or real waits.
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
};

/**
 * Fetches and validates one CPSC response, retrying while CPSC is failing on its side.
 *
 * The defaults wait 10, 20, 40 and 80 seconds between five attempts — about 2.5 minutes at
 * worst, which a scheduled job can afford. Only outages are retried: a schema mismatch or a
 * 4xx means the request or the contract is wrong, and repeating it changes nothing.
 */
export async function fetchRecallsWithRetry(
  url: string,
  {
    attempts = 5,
    baseDelayMs = 10_000,
    fetchImpl = fetch,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    log = console.warn,
  }: Options = {}
): Promise<RecallResponse> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchOnce(url, fetchImpl);
    } catch (err) {
      if (!(err instanceof CpscUnavailableError)) throw err;
      if (attempt >= attempts) {
        throw new CpscUnavailableError(
          `CPSC unavailable after ${attempts} attempts: ${err.message}`
        );
      }
      const delay = baseDelayMs * 2 ** (attempt - 1);
      log(`[ingest] attempt ${attempt} failed (${err.message}); retrying in ${delay / 1000}s`);
      await sleep(delay);
    }
  }
}

async function fetchOnce(url: string, fetchImpl: typeof fetch): Promise<RecallResponse> {
  let res: Response;
  try {
    res = await fetchImpl(url);
  } catch (err) {
    // fetch rejects only on network failure (DNS, reset, timeout), never on HTTP status.
    throw new CpscUnavailableError(`network error: ${(err as Error).message}`);
  }
  if (!res.ok) {
    const message = `HTTP ${res.status} ${res.statusText}`.trim();
    // 403 is how CPSC's network refuses a sender for a while after too many requests.
    if (res.status >= 500 || res.status === 429 || res.status === 403) {
      throw new CpscUnavailableError(message);
    }
    throw new Error(`CPSC request failed: ${message}`);
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    // A 200 with an HTML error page — the same outage, served by a different layer.
    throw new CpscUnavailableError('response was not JSON');
  }
  return parseRecallResponse(json);
}

/**
 * Fetches every recall in `dateWindow`, one chunk at a time, each with its own retries.
 *
 * All or nothing: if any chunk still fails after its retries, this throws rather than
 * returning a partial list — the stale-recall cleanup reads a missing recall as withdrawn. A
 * record that cannot be read is returned as such, up to {@link MAX_REJECTED} of them.
 */
export async function fetchWindowWithRetry(
  dateWindow: RecallWindow,
  options: Options = {}
): Promise<RecallResponse> {
  const { sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = options;
  const byId = new Map<number, RecallItem>();
  const rejected = new Map<number | RejectedRecord, RejectedRecord>();
  for (const [i, chunk] of splitWindow(dateWindow, MAX_WINDOW_DAYS).entries()) {
    if (i) await sleep(CHUNK_PAUSE_MS);
    const response = await fetchRecallsWithRetry(buildApiUrl(chunk), options);
    // By ID, as chunks overlap by a day.
    for (const item of response.items) byId.set(item.RecallID, item);
    for (const record of response.rejected) rejected.set(record.id ?? record, record);
  }
  if (rejected.size > MAX_REJECTED || (rejected.size && !byId.size)) {
    throw new RecallSchemaError([...rejected.values()].flatMap(({ issues }) => issues));
  }
  return { items: [...byId.values()], rejected: [...rejected.values()] };
}

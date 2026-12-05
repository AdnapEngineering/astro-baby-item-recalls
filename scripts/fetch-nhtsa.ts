import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { NHTSA_FLAT_FILE_URL, parseNhtsaLine, type NhtsaRow } from '../src/lib/nhtsa';

/** Keeps the child-seat rows of the flat file's lines, failing on any malformed one. */
export async function readChildSeatRows(lines: AsyncIterable<string>): Promise<NhtsaRow[]> {
  const rows: NhtsaRow[] = [];
  for await (const line of lines) {
    if (!line) continue;
    const row = parseNhtsaLine(line);
    if (row) rows.push(row);
  }
  return rows;
}

type Options = {
  attempts?: number;
  /** Wait before the first retry; doubles after each failed attempt. */
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
};

/**
 * Downloads the zipped flat file (about 15 MB), retrying network failures and 5xx/429
 * responses. Other HTTP errors fail at once: a 404 means the file moved, as FLAT_RCL.zip did.
 */
export async function downloadNhtsaZip(
  url = NHTSA_FLAT_FILE_URL,
  {
    attempts = 4,
    baseDelayMs = 10_000,
    fetchImpl = fetch,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    log = console.warn,
  }: Options = {}
): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    let retryable: string;
    try {
      const res = await fetchImpl(url);
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      const message = `HTTP ${res.status} ${res.statusText}`.trim();
      if (res.status < 500 && res.status !== 429) {
        throw new Error(`NHTSA download failed: ${message} for ${url}`);
      }
      retryable = message;
    } catch (err) {
      if ((err as Error).message.startsWith('NHTSA download failed')) throw err;
      retryable = `network error: ${(err as Error).message}`;
    }
    if (attempt >= attempts) {
      throw new Error(`NHTSA download failed after ${attempts} attempts: ${retryable}`);
    }
    const delay = baseDelayMs * 2 ** (attempt - 1);
    log(`[nhtsa] attempt ${attempt} failed (${retryable}); retrying in ${delay / 1000}s`);
    await sleep(delay);
  }
}

/**
 * Every child-seat row in a zipped flat file. The text inside is over 300 MB, so it is
 * streamed through `unzip -p` (installed on GitHub's Ubuntu runners) a line at a time
 * rather than read into memory.
 */
export async function readZippedChildSeatRows(zip: Buffer): Promise<NhtsaRow[]> {
  const dir = mkdtempSync(join(tmpdir(), 'nhtsa-'));
  try {
    const zipPath = join(dir, 'recalls.zip');
    writeFileSync(zipPath, zip);
    const unzip = spawn('unzip', ['-p', zipPath], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    unzip.stderr.on('data', chunk => (stderr += chunk));
    const exited = new Promise<number | null>((resolve, reject) => {
      unzip.once('error', reject);
      unzip.once('close', resolve);
    });
    const rows = await readChildSeatRows(
      createInterface({ input: unzip.stdout, crlfDelay: Infinity })
    );
    const code = await exited;
    if (code !== 0) throw new Error(`unzip exited with ${code}: ${stderr.trim()}`);
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

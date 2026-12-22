import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { PHOTO_COPIES, photoFileName, type PhotoCopy } from '../src/lib/photos';

export type PhotoCounts = { created: number; kept: number; failed: number; removed: number };

const COPIES = Object.keys(PHOTO_COPIES) as PhotoCopy[];

/**
 * The only hosts photos are downloaded from: where every photo in the CPSC API since 2016 is. The
 * list stops a bad link in agency data from making the deploy fetch something else.
 */
const PHOTO_HOSTS = new Set([
  'www.cpsc.gov',
  'cpsc.gov',
  'cpsc-d8-media-prod.s3.amazonaws.com', // CPSC's own storage, which a few photos link to directly
]);
const MAX_REDIRECTS = 3;

/** The photo at `url`. Throws when it, or anything it redirects to, is on another host or too big. */
async function download(
  url: string,
  { fetchFn, signal, maxBytes }: { fetchFn: typeof fetch; signal: AbortSignal; maxBytes: number }
): Promise<Buffer> {
  let target = url;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const address = new URL(target);
    // Photos from before 2012 have http links, which CPSC redirects to https anyway.
    if (address.protocol === 'http:') address.protocol = 'https:';
    if (address.protocol !== 'https:' || address.port || !PHOTO_HOSTS.has(address.hostname)) {
      throw new Error(`${address.origin} is not a known photo host`);
    }
    // Redirects are followed here rather than by fetch, so each host is checked before it is asked.
    const response = await fetchFn(address.href, { signal, redirect: 'manual' });
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      target = new URL(location, address).href;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel(); // or the connection stays open until the timeout
      throw new Error(`HTTP ${response.status}`);
    }
    // Counted as it arrives: Content-Length can be missing or wrong. Leaving the loop early, as the
    // throw does, also cancels the download.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      if (size > maxBytes) throw new Error(`larger than ${maxBytes} bytes`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw new Error('too many redirects');
}

/**
 * Writes the smaller WebP copies (PHOTO_COPIES) of every photo that is missing one, downloading
 * each photo once, and removes copies no photo needs any more. A photo that fails to download or
 * decode is logged and skipped, never thrown: its page falls back to the original, and one bad
 * CPSC image must not stop the deploy. `created`, `kept` and `failed` count photos; `removed`
 * counts files.
 */
export async function buildPhotos(
  urls: Iterable<string>,
  {
    publicDir,
    fetchFn = fetch,
    concurrency = 6,
    timeoutMs = 15_000,
    budgetMs = 10 * 60_000,
    maxBytes = 30 * 1024 * 1024,
  }: {
    publicDir: string;
    fetchFn?: typeof fetch;
    concurrency?: number;
    timeoutMs?: number;
    /** No download starts after this long, so a stalled CPSC server cannot hold up a deploy. */
    budgetMs?: number;
    /** The largest photo to download. */
    maxBytes?: number;
  }
): Promise<PhotoCounts> {
  for (const copy of COPIES) await mkdir(join(publicDir, copy), { recursive: true });
  const wanted = new Map<string, string>();
  for (const url of urls) {
    const name = photoFileName(url);
    if (name) wanted.set(name, url);
  }

  const counts: PhotoCounts = { created: 0, kept: 0, failed: 0, removed: 0 };
  const missing = (name: string) => COPIES.filter(copy => !existsSync(join(publicDir, copy, name)));
  const queue = [...wanted].filter(([name]) => {
    if (missing(name).length) return true;
    counts.kept++;
    return false;
  });

  const deadline = Date.now() + budgetMs;
  async function worker() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (Date.now() >= deadline) {
        counts.failed++;
        continue;
      }
      const [name, url] = next;
      try {
        const signal = AbortSignal.timeout(timeoutMs);
        const original = await download(url, { fetchFn, signal, maxBytes });
        for (const copy of missing(name)) {
          const { width, height, quality } = PHOTO_COPIES[copy];
          const image = await sharp(original)
            // Applies the camera's orientation tag, which the WebP does not carry over.
            .autoOrient()
            .resize(width, height, { fit: 'inside', withoutEnlargement: true })
            // One photo in five has a see-through background, and dark products vanish on a dark page.
            .flatten({ background: '#fff' })
            .webp({ quality })
            .toBuffer();
          await writeFile(join(publicDir, copy, name), image);
        }
        counts.created++;
      } catch (error) {
        counts.failed++;
        console.warn(`[photos] skipped ${url}: ${(error as Error).message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  if (Date.now() >= deadline) {
    console.warn('[photos] out of time; the photos left over will be tried again next run');
  }

  for (const copy of COPIES) {
    for (const file of await readdir(join(publicDir, copy))) {
      if (file.endsWith('.webp') && !wanted.has(file)) {
        await rm(join(publicDir, copy, file));
        counts.removed++;
      }
    }
  }
  return counts;
}

import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { PHOTO_COPIES, photoFileName, type PhotoCopy } from '../src/lib/photos';

export type PhotoCounts = { created: number; kept: number; failed: number; removed: number };

const COPIES = Object.keys(PHOTO_COPIES) as PhotoCopy[];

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
  }: {
    publicDir: string;
    fetchFn?: typeof fetch;
    concurrency?: number;
    timeoutMs?: number;
    /** No download starts after this long, so a stalled CPSC server cannot hold up a deploy. */
    budgetMs?: number;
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
        const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const original = Buffer.from(await response.arrayBuffer());
        for (const copy of missing(name)) {
          const { width, height, quality } = PHOTO_COPIES[copy];
          const image = await sharp(original)
            // Applies the camera's orientation tag, which the WebP does not carry over.
            .autoOrient()
            .resize(width, height, { fit: 'inside', withoutEnlargement: true })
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

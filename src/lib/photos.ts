import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Build time only (node:fs). CPSC's originals are full-size product shots, several hundred KB
// each. scripts/build-photos.ts saves two smaller WebP copies of every photo under public/
// before the build: one for list rows and the slider's strip, one for the slider itself. A page
// uses a copy when it exists and the original otherwise, so local and fixture builds work
// without running that step.

/** PHOTOS_PUBLIC_DIR overrides it so the browser tests can supply copies for their fixture. */
export const PUBLIC_DIR = process.env.PHOTOS_PUBLIC_DIR || join(process.cwd(), 'public');

/** Each copy's folder under public/, and the box it is scaled to fit inside. */
export const PHOTO_COPIES = {
  // Twice the 80px box a list row draws, for high-density screens.
  thumbs: { width: 160, height: 160, quality: 75 },
  // The slider draws photos at most 384px tall; this stays sharp at twice that, except for
  // shapes wider than 3:2, which are a little softer on high-density screens.
  photos: { width: 1200, height: 800, quality: 80 },
} as const;
export type PhotoCopy = keyof typeof PHOTO_COPIES;

/** The file name of a photo's copies, or null for a URL that is not fetched (data:). */
export function photoFileName(url: string): string | null {
  if (!/^https?:\/\//i.test(url)) return null;
  return `${createHash('sha256').update(url).digest('hex').slice(0, 20)}.webp`;
}

/** Path under the site base of one of this photo's copies, or null if it was not generated. */
export function photoCopyPath(
  copy: PhotoCopy,
  url: string | null,
  publicDir = PUBLIC_DIR,
  exists: (path: string) => boolean = existsSync
): string | null {
  const name = url ? photoFileName(url) : null;
  return name && exists(join(publicDir, copy, name)) ? `/${copy}/${name}` : null;
}

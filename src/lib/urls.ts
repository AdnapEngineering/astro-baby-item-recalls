// Apart from recalls.ts so that callers do not pull in zod.

/**
 * The trimmed URL when it is an absolute http(s) one, else null. The agencies' URLs end up in
 * links and images, where a `javascript:` or `data:` URL would run or show someone else's content.
 */
export function safeHttpUrl(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:' ? url : null;
  } catch {
    return null; // relative or malformed
  }
}

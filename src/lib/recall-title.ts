import type { RecallRow } from '../db/schema';

// CPSC's API sometimes sends a recall under another recall's title, whole or in part: a pool
// recall as "Hobby Lobby Recalls Giraffe and Llama Plush Toys". The link to CPSC's own notice, in
// the same record, has had the right words every time, so it settles which title is wrong.

/** Words many recalls share, which say nothing about which one a title belongs to. */
const COMMON = new Set(
  (
    'the a an and or of in on to by due for from with risk serious injury death hazard hazards ' +
    'recall recalls recalled reannounces expands violates violate violation mandatory standard ' +
    'standards federal sold'
  ).split(' ')
);
const telling = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\p{M}'’&.]/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(word => word && !COMMON.has(word));

/** How many telling words name the product, about, and the fewest a comparison can go by. */
const OPENING = 3;

/** The words of a link to a CPSC recall notice, or null for any other link. */
function linkWords(url: string | null): string | null {
  const path = /^https?:\/\/(?:www\.)?cpsc\.gov\/Recalls\/\d{4}\/([^/?#]+)/i.exec(url ?? '')?.[1];
  if (!path) return null;
  try {
    // A link has no punctuation. This apostrophe is the one that is always missed.
    return decodeURIComponent(path)
      .replace(/-+/g, ' ')
      .replace(/\bChildrens\b/g, "Children's")
      .trim();
  } catch {
    return null; // a stray % in the address
  }
}

/**
 * The recall's title, or the words of its link when the title is plainly another recall's: neither
 * may open with a product the other never names, and the title has at least half the link's words.
 * Of the 1,020 CPSC recalls on 2026-12-22 that changes five, all wrong. A title may say more than
 * its link, or put it differently, and be kept.
 */
export function recallTitle({ title, url }: Pick<RecallRow, 'title' | 'url'>): string {
  const wording = linkWords(url);
  if (!wording) return title;
  const own = telling(title);
  const link = telling(wording);
  if (Math.min(own.length, link.length) < OPENING) return title;
  const shared = (words: string[], others: string[]) =>
    words.filter(word => others.includes(word)).length;
  const isAnothers =
    !shared(own.slice(0, OPENING), link) ||
    !shared(link.slice(0, OPENING), own) ||
    shared(link, own) < link.length / 2;
  return isAnothers ? wording : title;
}

/**
 * The agency's title in two parts, word for word: what was recalled, then why. CPSC's titles run to
 * 267 characters, most of them after "Due to", which would push the page itself off a phone's
 * screen. A title without a reason, as car seat recalls have, stays whole.
 */
export function splitTitle(title: string): { product: string; reason: string } {
  const [, product = title, reason = ''] =
    /^(.+?),? ((?:due|to prevent|after(?! recalls?\b)) .+)$/i.exec(title) ?? [];
  return { product, reason };
}

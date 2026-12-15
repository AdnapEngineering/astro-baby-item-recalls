// CPSC returns dates as full timestamps ("2026-07-30T00:00:00"), which is what the DB
// stores and what sorting relies on — so formatting happens here at render, not at ingest.
// The locale is pinned rather than left to the host: this runs on a GitHub Actions runner,
// and an unpinned locale would let the build machine decide the date format.
const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

/** Renders a stored recall timestamp as e.g. "Jul 30, 2026". */
export function formatRecallDate(value: string) {
  const date = new Date(value);
  // Guard against a malformed timestamp rendering as "Invalid Date" on the page.
  return Number.isNaN(date.getTime()) ? value : DATE_FORMAT.format(date);
}

/** How many model numbers a list row names before summarising the rest as "+N more". */
export const LIST_MODEL_LIMIT = 3;

/** How many product names a list row's heading shows before "+N more". */
export const HEADING_PRODUCT_LIMIT = 2;

/**
 * The heading of a list row: the distinct product names, so a parent scanning the list sees
 * what was recalled rather than CPSC's press-release title, which runs to three or four lines
 * and repeats the hazard the badges already show. Empty when no product is named; the row
 * then falls back to the title.
 */
export function productHeading(
  products: { name: string | null }[],
  limit = HEADING_PRODUCT_LIMIT
): { text: string; more: number } {
  const names = [...new Set(products.map(product => product.name?.trim()).filter(Boolean))];
  return { text: names.slice(0, limit).join('; '), more: Math.max(0, names.length - limit) };
}

/** The model line of a list row: the first few distinct model numbers, plus how many more. */
export function summarizeModels(
  products: { model: string | null }[],
  limit = LIST_MODEL_LIMIT
): { text: string; more: number } {
  const models = [...new Set(products.map(product => product.model?.trim()).filter(Boolean))];
  return { text: models.slice(0, limit).join(', '), more: Math.max(0, models.length - limit) };
}

/** The longest meta description search engines show before cutting it off themselves. */
export const META_DESCRIPTION_LIMIT = 160;

/**
 * A page's meta description: the text with its whitespace collapsed, shortened at a word
 * boundary with an ellipsis when it runs past `limit`. Falls back when the text is missing or
 * blank — CPSC can send an empty Description, which would otherwise publish an empty tag.
 */
export function metaDescription(
  text: string | null | undefined,
  fallback: string,
  limit = META_DESCRIPTION_LIMIT
): string {
  const clean = text?.replace(/\s+/g, ' ').trim();
  if (!clean) return fallback;
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit - 1);
  const lastSpace = cut.lastIndexOf(' ');
  // A single word longer than the limit has no space to break at; cut it instead.
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

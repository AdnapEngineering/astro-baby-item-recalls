/**
 * Recalls per page on the product-type and hazard listings; a longer group continues at
 * /<section>/<slug>/2/ and so on. LIST_PAGE_SIZE overrides it so the browser tests can
 * paginate their two-recall fixture.
 */
export const LIST_PAGE_SIZE = Number(process.env.LIST_PAGE_SIZE) || 50;

export type PageToken = number | 'ellipsis';

/**
 * Returns a compact sequence of page numbers with `'ellipsis'` gaps so large paginated
 * listings never wrap into dozens of buttons. Always includes page 1, the last page,
 * and `siblings` pages on each side of `current`.
 */
export function pageWindow(current: number, last: number, siblings = 1): PageToken[] {
  if (last <= 1) return last === 1 ? [1] : [];
  const totalVisible = siblings * 2 + 5;
  if (last <= totalVisible) {
    return Array.from({ length: last }, (_, i) => i + 1);
  }

  const start = Math.max(2, current - siblings);
  const end = Math.min(last - 1, current + siblings);
  const tokens: PageToken[] = [1];

  if (start > 2) tokens.push('ellipsis');
  for (let n = start; n <= end; n++) tokens.push(n);
  if (end < last - 1) tokens.push('ellipsis');
  tokens.push(last);

  return tokens;
}

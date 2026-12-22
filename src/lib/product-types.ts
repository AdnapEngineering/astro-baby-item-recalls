import { groupByTag, LONG_GROUP, longGroups, type TagGroup } from './hazard-groups';
import { getRecallDetails } from './recall-data';
import { toRecallSummary, type RecallSummary } from './recall-details';
import { PRODUCT_GROUPS, PRODUCT_TYPES, productTypeLabel } from './recalls';

export type ProductTypeRecallGroup = TagGroup<RecallSummary>;

export type ProductFamilyGroup = {
  slug: string;
  name: string;
  /** Recalls in any of its types, each counted once. */
  count: number;
  /** Whether it is split into narrower types; if not, `types` holds only itself. */
  split: boolean;
  types: ProductTypeRecallGroup[];
};

/** The product families that have recalls, each with the types that do, in PRODUCT_GROUPS order. */
export async function getProductFamilies(): Promise<ProductFamilyGroup[]> {
  const groups = await getProductTypeGroups();
  return PRODUCT_GROUPS.map(({ tag, label, types }) => {
    const found = groups.filter(group => types.some(type => type.tag === group.slug));
    return {
      slug: tag,
      name: label,
      count: new Set(found.flatMap(group => group.recalls.map(recall => recall.recallId))).size,
      split: types.some(type => type.tag !== tag),
      types: found,
    };
  }).filter(family => family.count > 0);
}

let cached: Promise<ProductTypeRecallGroup[]> | undefined;

/**
 * Groups every stored recall by product type, in PRODUCT_TYPES order — the order parents
 * scan in (sleep, car seats, strollers…), rather than the largest-first order hazards use.
 *
 * Build time only, on the same memoised load as every other page, so it costs no queries.
 * Recalls that match no type are absent here but still appear in search and on hazard pages.
 * Memoised per build like getRecallDetails: three pages ask, and the log should print once.
 */
export function getProductTypeGroups(): Promise<ProductTypeRecallGroup[]> {
  cached ??= buildProductTypeGroups();
  return cached;
}

async function buildProductTypeGroups(): Promise<ProductTypeRecallGroup[]> {
  const details = await getRecallDetails();
  const order: string[] = PRODUCT_TYPES.map(p => p.tag);
  const groups = groupByTag(
    details.flatMap(detail => {
      const summary = toRecallSummary(detail);
      return detail.productTypes.map(({ slug }) => ({ ...summary, tag: slug }));
    }),
    productTypeLabel
  ).sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug));

  // The keyword table is the only thing deciding coverage, so report it on every build:
  // a rising untyped count is the cue to tune PRODUCT_FAMILIES.
  const untyped = details.filter(detail => detail.productTypes.length === 0).length;
  if (details.length) {
    console.info(
      `[product-types] ${details.length - untyped}/${details.length} recalls typed; ${untyped} untyped`
    );
  }
  // A workflow annotation, so it shows on the deploy's run page instead of passing silently.
  for (const { name, slug, recalls } of longGroups(groups)) {
    console.info(
      `::warning title=Product type to split::"${name}" lists ${recalls.length} recalls, ` +
        `${LONG_GROUP} or more. Split "${slug}" in PRODUCT_FAMILIES (src/lib/recalls.ts).`
    );
  }
  return groups;
}

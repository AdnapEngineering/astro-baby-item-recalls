import type { APIRoute, GetStaticPaths } from 'astro';
import { recallFeed } from '../../../lib/feed';
import { getProductTypeGroups } from '../../../lib/product-types';
import { getRecallDetails } from '../../../lib/recall-data';

// One feed beside each product type's page, so a parent can follow only what they own.
export const getStaticPaths = (async () =>
  (await getProductTypeGroups()).map(group => ({
    params: { type: group.slug },
    props: { name: group.name },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params, props, site, url }) => {
  const type = params.type!;
  const details = (await getRecallDetails()).filter(recall =>
    recall.productTypes.some(t => t.slug === type)
  );
  return recallFeed(
    {
      title: `Baby Safety Site: ${props.name} recalls`,
      description: `The newest U.S. children's product recalls for ${props.name.toLowerCase()}.`,
      details,
      type,
    },
    site ?? url
  );
};

import type { APIRoute, GetStaticPaths } from 'astro';
import { recallFeed } from '../../../lib/feed';
import { getProductFamilies } from '../../../lib/product-types';
import { getRecallDetails } from '../../../lib/recall-data';

// One feed beside each product type's page, so a parent can follow only what they own, and one for
// each split family, covering all its types.
export const getStaticPaths = (async () => {
  const feed = (slug: string, name: string, slugs: string[]) => ({
    params: { type: slug },
    props: { name, slugs },
  });
  return (await getProductFamilies()).flatMap(({ slug, name, split, types }) => [
    ...(split
      ? [
          feed(
            slug,
            name,
            types.map(type => type.slug)
          ),
        ]
      : []),
    ...types.map(type => feed(type.slug, type.name, [type.slug])),
  ]);
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params, props, site, url }) => {
  const type = params.type!;
  const details = (await getRecallDetails()).filter(recall =>
    recall.productTypes.some(t => props.slugs.includes(t.slug))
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

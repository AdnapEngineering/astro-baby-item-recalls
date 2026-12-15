import type { APIRoute, GetStaticPaths } from 'astro';
import { getSearchIndex } from '../../lib/recall-data';

// Built to one static file, /recalls/search-index.<hash>.json, that the search island fetches
// after the page loads. A separate file can be cached across visits, which inline props
// cannot; the hash in its name (see searchIndexName) keeps a page from pairing with an index
// whose entries its rows cannot read.
export const getStaticPaths = (async () => {
  const { name } = await getSearchIndex();
  return [{ params: { index: name } }];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async () =>
  new Response((await getSearchIndex()).json, {
    headers: { 'Content-Type': 'application/json' },
  });

import type { APIRoute } from 'astro';
import { recallFeed } from '../lib/feed';
import { getRecallDetails } from '../lib/recall-data';

export const GET: APIRoute = async ({ site, url }) =>
  recallFeed(
    {
      title: "Baby Safety Site: children's product recalls",
      description: "The newest U.S. recalls of children's products, from the CPSC and NHTSA.",
      details: await getRecallDetails(),
    },
    site ?? url
  );

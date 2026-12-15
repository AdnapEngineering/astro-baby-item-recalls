import 'dotenv/config';
import { db } from '../src/db/client';
import { recalls } from '../src/db/schema';
import { PUBLIC_DIR } from '../src/lib/photos';
import { recallImages } from '../src/lib/recall-images';
import { buildPhotos } from './photos';

// Run before `astro build` in the deploy workflow, which caches the copies between runs, so a
// daily build only downloads the photos of recalls it has not seen before.
const rows = await db
  .select({
    images: recalls.images,
    imageUrl: recalls.imageUrl,
    imageCaption: recalls.imageCaption,
  })
  .from(recalls);
const counts = await buildPhotos(
  rows.flatMap(row => recallImages(row).map(photo => photo.url)),
  { publicDir: PUBLIC_DIR }
);
console.log(
  `[photos] ${counts.created} created, ${counts.kept} kept, ` +
    `${counts.failed} skipped, ${counts.removed} removed`
);

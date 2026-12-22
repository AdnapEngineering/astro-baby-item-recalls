import 'dotenv/config';
import { db } from '../src/db/client';
import { findNonChildRecalls, pruneRecalls } from './prune-non-child';

// Run after tightening isChildProduct or a pattern in PRODUCT_FAMILIES: lists the stored recalls the new
// rule rejects and, with --apply, deletes them. A dry run by default, because unlike the
// daily stale-recall cleanup this has no removal cap: read the list before applying it.
//   npm run prune             # list only
//   npm run prune -- --apply  # delete the listed recalls
const apply = process.argv.includes('--apply');

async function main() {
  const rejected = await findNonChildRecalls(db);
  for (const r of rejected) console.log(`${r.recallId}\t${r.title}`);
  if (!apply) {
    console.log(
      `\n${rejected.length} stored recalls fail the current filter. Dry run: nothing deleted.`
    );
    console.log('Re-run with --apply to delete them.');
    return;
  }
  await pruneRecalls(
    db,
    rejected.map(r => r.recallId)
  );
  console.log(`\nDeleted ${rejected.length} recalls that fail the current filter.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

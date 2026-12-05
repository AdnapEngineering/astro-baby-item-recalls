import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { db } from '../src/db/client';
import { groupNhtsaCampaigns, NHTSA_MIN_RECALL_DATE, recentNhtsaRecalls } from '../src/lib/nhtsa';
import { downloadNhtsaZip, readZippedChildSeatRows } from './fetch-nhtsa';
import { removeWithdrawnNhtsa } from './remove-stale';
import { upsertRecall } from './upsert-recall';

// Car seat recalls from NHTSA, which the CPSC API never carries. The flat file holds every
// campaign since 2010; the site keeps those dated from NHTSA_MIN_RECALL_DATE (2021) on. They
// are only a few dozen, so every run reloads them all: there is no date window to choose, and
// a correction to an older campaign is picked up on the next run. Rows upsert on the synthetic RecallID, so re-running is safe.
//
// NHTSA_ZIP points at a local copy of FLAT_RCL_POST_2010.zip instead of downloading it, for
// trying a change without fetching 15 MB each time.

async function main() {
  const localZip = process.env.NHTSA_ZIP?.trim();
  const zip = localZip ? readFileSync(localZip) : await downloadNhtsaZip();
  const campaigns = groupNhtsaCampaigns(await readZippedChildSeatRows(zip));
  // The file has held dozens of car seat campaigns since 2010; none means it changed shape.
  if (!campaigns.length) throw new Error('The NHTSA flat file held no car seat recalls.');
  const items = recentNhtsaRecalls(campaigns);

  const now = new Date().toISOString();
  const counts = { inserted: 0, updated: 0 };
  // One transaction per campaign, as in the CPSC ingest: a failure part-way leaves earlier
  // campaigns written and the rest for the next run.
  for (const item of items) {
    counts[await upsertRecall(db, item, now, 'nhtsa')]++;
  }
  console.log(
    `Ingested ${items.length} NHTSA car seat recalls from ${NHTSA_MIN_RECALL_DATE} on ` +
      `(${counts.inserted} new, ${counts.updated} updated; ` +
      `${campaigns.length - items.length} older ones skipped).`
  );

  const removal = await removeWithdrawnNhtsa(
    db,
    items.map(item => item.RecallID)
  );
  if (removal.status === 'skipped') {
    console.log(
      `::warning::NHTSA cleanup skipped: ${removal.reason}. ` +
        `Candidates: ${removal.recallIds.join(', ')}`
    );
  } else if (removal.recallIds.length) {
    console.log(
      `Removed ${removal.recallIds.length} NHTSA recalls no longer in the flat file or older than the cutoff: ` +
        removal.recallIds.join(', ')
    );
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

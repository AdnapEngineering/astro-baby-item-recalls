import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { groupNhtsaCampaigns } from '../src/lib/nhtsa';
import { buildPhotos } from './photos';
import { storeRecallList } from './recall-list';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

const ORIGINALS = ['https://www.cpsc.gov/fixture-1.jpg', 'https://www.cpsc.gov/fixture-2.jpg'];
const CRIB_PHOTOS = [1, 2, 3].map(n => `https://www.cpsc.gov/fixture-crib-${n}.jpg`);

const LOT_CODES = Array.from({ length: 60 }, (_, i) => `L${1001 + i}`).join(' ');

const { db, cleanup } = await createTestDb();
const copiesDir = mkdtempSync(join(tmpdir(), 'photo-copies-'));
let server: ReturnType<typeof spawn> | undefined;

try {
  await upsertRecall(
    db,
    {
      RecallID: 1,
      RecallNumber: '26-001',
      Title: 'Acme recalls infant cribs due to entrapment hazard',
      // Something for each part of "Is yours included?": two sentences to compare, a limit whose
      // number is not one to look for, a table sent as text, and a plain description.
      Description: [
        'The crib is white and folds flat.',
        'Compare the model number on the crib label with AC-123 before use.',
        'Only cribs without a QC2026 sticker are included in this recall.',
        `The lot codes are: ${LOT_CODES}`,
      ].join(' '),
      RecallDate: '2026-10-01T00:00:00',
      Products: [{ Name: 'Acme Convertible Crib', Model: 'AC-123' }],
      // The fall hazard pairs with recall 2's, so the fall hazard spans two pages as well.
      Hazards: [
        { Name: 'Children can become trapped, posing an entrapment hazard.' },
        { Name: 'The side rail can detach, posing a fall hazard.' },
      ],
      RemedyOptions: [{ Option: 'Refund' }],
      Remedies: [{ Name: 'Stop using the crib and contact Acme for a refund.' }],
      Retailers: [{ Name: 'Acme stores nationwide from May 2025 to June 2026 for about $200.' }],
      Importers: [{ Name: 'Acme Imports, Inc., of Springfield, Ohio' }],
      ConsumerContact: `Contact Acme at https://example.com/${'contact'.repeat(30)}`,
      Images: [
        {
          URL: CRIB_PHOTOS[0],
          Caption: 'Front view of the recalled crib',
        },
        {
          URL: CRIB_PHOTOS[1],
          Caption: 'Label on the crib headboard showing the model number',
        },
        {
          URL: CRIB_PHOTOS[2],
        },
      ],
    },
    '2026-10-02T12:00:00.000Z'
  );
  await upsertRecall(
    db,
    {
      RecallID: 2,
      // One whose refund has ended, by RECALL_NOTES, so its page and rows are checked with the note.
      RecallNumber: '26181',
      // Also a bassinet, so with LIST_PAGE_SIZE=1 below the sleep type spans two pages.
      Title: 'Bobo recalls stroller and bassinet sets due to fall hazard',
      // Blank, as CPSC sometimes sends it, so the page must fall back to a default description.
      Description: '',
      RecallDate: '2026-09-01T00:00:00',
      // A model and no name, so its list rows keep the title as their heading.
      Products: [{ Model: 'BB-7' }],
      // Served with the smaller copies made below; the tests answer for the originals.
      Images: ORIGINALS.map(URL => ({ URL })),
      Hazards: [{ Name: 'The frame can collapse, posing a fall hazard.' }],
      RemedyOptions: [{ Option: 'Refund' }],
      Remedies: [{ Name: 'Stop using the stroller and contact Bobo for a full refund.' }],
      ConsumerContact: 'Bobo at 800-555-0199.',
    },
    '2026-10-02T12:00:00.000Z'
  );

  // A feeding recall, for the notice on that page. The oldest, and its hazard is its own, so the
  // other lists keep their order and length.
  await upsertRecall(
    db,
    {
      RecallID: 3,
      RecallNumber: '24001',
      Title: 'Cozy recalls high chairs due to laceration hazard',
      // CPSC sends some notices without the list of numbers that they announce.
      Description: 'The following model numbers are included in the recall:',
      RecallDate: '2024-01-01T00:00:00',
      Hazards: [{ Name: 'The tray edge is sharp, posing a laceration hazard.' }],
      RemedyOptions: [{ Option: 'Refund' }],
      Remedies: [{ Name: 'Contact Cozy for a full refund.' }],
      Retailers: [{ Name: 'FidgetThings.com for about $10.' }],
      ConsumerContact: 'Cozy at 800-555-0123.',
    },
    '2026-10-02T12:00:00.000Z'
  );
  // Since then CPSC's own list has caught up with it, where the API above has not.
  await storeRecallList(
    db,
    new Map([
      [
        '24001',
        {
          remedyOptions: ['Dispose', 'No Remedy Available'],
          remedy: 'The firm is no longer in business. Dispose of the recalled product.',
          hazard: null,
          soldAt: 'Target stores nationwide for about $70.',
          injuries: null,
        },
      ],
    ])
  );

  // An NHTSA car seat recall: no photos, its page at /recalls/nhtsa-24c001000/.
  const [carSeat] = groupNhtsaCampaigns([
    {
      campaign: '24C001000',
      make: 'ACME',
      model: 'RIDE SAFE',
      manufacturer: 'Acme Child Safety, Inc.',
      recalledManufacturer: 'Acme Child Safety, Inc.',
      beginManufacture: '20240301',
      endManufacture: '20240501',
      unitsAffected: '1286',
      reportReceived: '20240815',
      defect:
        "Please refer to Acme's recall report for specific model numbers. The labels incorrectly state the maximum rear-facing weight.",
      consequence: 'An incorrectly installed seat increases the risk of injury in a crash.',
      correctiveAction:
        'Acme will mail owners new labels, free of charge. Owners may call Acme at 1-800-555-0142.',
    },
  ]);
  // Last seen two days before the CPSC recalls, as after an NHTSA outage.
  await upsertRecall(db, carSeat!, '2026-09-30T12:00:00.000Z', 'nhtsa');

  // The crib's second photo is upright, so the slider is checked with mixed shapes.
  const picture = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: 'gray' } })
      .jpeg()
      .toBuffer();
  const wide = await picture(1800, 1200);
  const tall = await picture(1200, 1600);
  await buildPhotos([...ORIGINALS, ...CRIB_PHOTOS], {
    publicDir: copiesDir,
    fetchFn: async url => new Response(new Uint8Array(url === CRIB_PHOTOS[1] ? tall : wide)),
  });

  const database = await db.run('PRAGMA database_list');
  const file = database.rows[0]?.file;
  if (typeof file !== 'string' || !file) throw new Error('Test database file not found');
  const build = spawnSync('npm', ['run', 'build'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: `file:${file}`,
      DATABASE_AUTH_TOKEN: '',
      LIST_PAGE_SIZE: '1',
      PHOTOS_PUBLIC_DIR: copiesDir,
    },
  });
  if (build.status !== 0) throw new Error('Accessibility fixture build failed');
  // The build only looks the copies up; a real one serves them from public/.
  cpSync(copiesDir, 'dist', { recursive: true });

  // --ignore-lock keeps the server in the foreground. Astro backgrounds `astro preview` when it
  // detects an AI coding agent, which made Playwright report the server as exited and left
  // it running on the port after the tests.
  server = spawn(
    'npm',
    [
      'run',
      'preview',
      '--',
      '--host',
      '127.0.0.1',
      '--port',
      process.env.E2E_PORT || '4322',
      '--ignore-lock',
    ],
    { stdio: 'inherit' }
  );
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server?.kill(signal));
  }
  const code = await new Promise<number | null>((resolve, reject) => {
    server!.once('error', reject);
    server!.once('exit', resolve);
  });
  if (code !== null && code !== 0) process.exitCode = code;
} finally {
  server?.kill();
  cleanup();
  rmSync(copiesDir, { recursive: true, force: true });
}

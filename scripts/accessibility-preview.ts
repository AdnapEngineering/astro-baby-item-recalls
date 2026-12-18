import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { groupNhtsaCampaigns } from '../src/lib/nhtsa';
import { buildPhotos } from './photos';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

const ORIGINALS = ['https://www.cpsc.gov/fixture-1.jpg', 'https://www.cpsc.gov/fixture-2.jpg'];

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
      Description: 'Compare the model number on the crib label with AC-123 before use.',
      RecallDate: '2026-10-01T00:00:00',
      Products: [{ Name: 'Acme Convertible Crib', Model: 'AC-123' }],
      // The fall hazard pairs with recall 2's, so the fall hazard spans two pages as well.
      Hazards: [
        { Name: 'Children can become trapped, posing an entrapment hazard.' },
        { Name: 'The side rail can detach, posing a fall hazard.' },
      ],
      RemedyOptions: [{ Option: 'Refund' }],
      Remedies: [{ Name: 'Stop using the crib and contact Acme for a refund.' }],
      Importers: [{ Name: 'Acme Imports, Inc., of Springfield, Ohio' }],
      ConsumerContact: `Contact Acme at https://example.com/${'contact'.repeat(30)}`,
      Images: [
        {
          URL: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="800" height="600"%3E%3Crect width="800" height="600" fill="gray"/%3E%3C/svg%3E',
          Caption: 'Front view of the recalled crib',
        },
        {
          URL: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="600" height="800"%3E%3Crect width="600" height="800" fill="silver"/%3E%3C/svg%3E',
          Caption: 'Label on the crib headboard showing the model number',
        },
        {
          URL: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="800" height="400"%3E%3Crect width="800" height="400" fill="gray"/%3E%3C/svg%3E',
        },
      ],
    },
    '2026-10-02T12:00:00.000Z'
  );
  await upsertRecall(
    db,
    {
      RecallID: 2,
      // Also a bassinet, so with LIST_PAGE_SIZE=1 below the sleep type spans two pages.
      Title: 'Bobo recalls stroller and bassinet sets due to fall hazard',
      // Blank, as CPSC sometimes sends it, so the page must fall back to a default description.
      Description: '',
      RecallDate: '2026-09-01T00:00:00',
      // Served with the smaller copies made below; the tests answer for the originals.
      Images: ORIGINALS.map(URL => ({ URL })),
      Hazards: [{ Name: 'The frame can collapse, posing a fall hazard.' }],
    },
    '2026-10-02T12:00:00.000Z'
  );

  // A feeding recall, for the notice on that page. The oldest, and its hazard is its own, so the
  // other lists keep their order and length.
  await upsertRecall(
    db,
    {
      RecallID: 3,
      Title: 'Cozy recalls high chairs due to laceration hazard',
      RecallDate: '2024-01-01T00:00:00',
      Hazards: [{ Name: 'The tray edge is sharp, posing a laceration hazard.' }],
    },
    '2026-10-02T12:00:00.000Z'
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
      defect: 'The labels incorrectly state the maximum rear-facing weight.',
      consequence: 'An incorrectly installed seat increases the risk of injury in a crash.',
      correctiveAction: 'Acme will mail owners new labels, free of charge.',
    },
  ]);
  await upsertRecall(db, carSeat!, '2026-10-02T12:00:00.000Z', 'nhtsa');

  const picture = await sharp({
    create: { width: 1800, height: 1200, channels: 3, background: 'gray' },
  })
    .jpeg()
    .toBuffer();
  await buildPhotos(ORIGINALS, {
    publicDir: copiesDir,
    fetchFn: async () => new Response(new Uint8Array(picture)),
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
    ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4322', '--ignore-lock'],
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

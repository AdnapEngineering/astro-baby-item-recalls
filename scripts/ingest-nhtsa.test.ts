import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { recalls } from '../src/db/schema';
import { NHTSA_FIELD_COUNT } from '../src/lib/nhtsa';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

let db: LibSQLDatabase;
let cleanup: () => void;
let dir: string;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
  dir = mkdtempSync(join(tmpdir(), 'ingest-nhtsa-'));
});
afterEach(() => {
  cleanup();
  rmSync(dir, { recursive: true, force: true });
});

/** A line of NHTSA's file, by the numbers its description gives the fields. */
function line(campaign: string, date: string, type = 'C') {
  const fields: Record<number, string> = {
    2: campaign,
    3: 'ACME',
    4: 'RIDE SAFE',
    8: 'Acme Child Safety, Inc.',
    11: type,
    15: 'Acme Child Safety, Inc.',
    16: date,
    22: 'Acme will mail owners new labels, free of charge.',
  };
  return Array.from({ length: NHTSA_FIELD_COUNT }, (_, i) => fields[i + 1] ?? '').join('\t');
}

/** Runs the script as the daily job does, on a file with these lines. */
async function run(...lines: string[]) {
  const text = join(dir, 'FLAT_RCL_POST_2010.txt');
  const zip = join(dir, 'recalls.zip');
  rmSync(zip, { force: true });
  writeFileSync(text, lines.join('\r\n'));
  spawnSync('zip', ['-jq', zip, text]);
  const file = (await db.run('PRAGMA database_list')).rows[0]!.file as string;
  const root = join(import.meta.dirname, '..');
  return promisify(execFile)(
    join(root, 'node_modules/.bin/tsx'),
    [join(root, 'scripts/ingest-nhtsa.ts')],
    {
      // Away from the repository, so that its .env is not read.
      cwd: dir,
      env: {
        ...process.env,
        DATABASE_URL: `file:${file}`,
        DATABASE_AUTH_TOKEN: '',
        NHTSA_ZIP: zip,
      },
    }
  );
}
const stored = async () =>
  (await db.select().from(recalls).orderBy(recalls.recallId)).map(row => row.recallNumber);

// Without zip there is no file to read. CI has it, so there this fails instead of being skipped.
const hasZip = !spawnSync('zip', ['-v']).error;

it.skipIf(!hasZip && !process.env.CI)(
  'keeps car seat recalls in step with the file, and leaves the others alone',
  async () => {
    await upsertRecall(
      db,
      {
        RecallID: 1,
        RecallNumber: '26001',
        Title: 'Acme Recalls Cribs',
        RecallDate: '2026-09-10',
      },
      'run-1'
    );

    const first = await run(
      line('24C001000', '20240815'),
      line('25C002000', '20250110'),
      line('19C003000', '20190601'), // from before the years the site keeps
      line('24V004000', '20240815', 'V') // a car
    );
    expect(first.stdout).toContain('Ingested 2 NHTSA car seat recalls');
    expect(await stored()).toEqual(['26001', '24C001000', '25C002000']);

    // NHTSA has withdrawn one since.
    const second = await run(line('25C002000', '20250110'));
    expect(second.stdout).toContain('(0 new, 1 updated;');
    expect(second.stdout).toContain('Removed 1 NHTSA recalls');
    expect(await stored()).toEqual(['26001', '25C002000']);

    // A file without car seats is a broken one: the job fails, and removes nothing.
    await expect(run(line('24V004000', '20240815', 'V'))).rejects.toThrow(
      /held no car seat recalls/
    );
    expect(await stored()).toEqual(['26001', '25C002000']);
  },
  30_000
);

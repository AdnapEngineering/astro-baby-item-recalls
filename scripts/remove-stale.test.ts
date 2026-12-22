import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hazards, recalls, remedyOptions } from '../src/db/schema';
import { CpscUnavailableError, type RecallItem, type RejectedRecord } from '../src/lib/recalls';
import { MAX_REMOVALS, removeStaleRecalls, removeWithdrawnNhtsa } from './remove-stale';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

let db: LibSQLDatabase;
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});

afterEach(() => cleanup());

const dateWindow = { start: '2026-09-01', end: '2026-09-30' };

function item(id: number, date = '2026-09-10T00:00:00', number = `N${id}`): RecallItem {
  return {
    RecallID: id,
    RecallNumber: number,
    Title: `Recall ${id}`,
    RecallDate: date,
    Hazards: [{ Name: 'Tip-over hazard' }],
    RemedyOptions: [{ Option: 'Refund' }],
  };
}

async function seed(...items: RecallItem[]) {
  for (const i of items) await upsertRecall(db, i, 'run-1');
}

const storedIds = async () =>
  (await db.select({ id: recalls.recallId }).from(recalls)).map(r => r.id).sort();

/** The cleanup after CPSC returned `items`. Asked for one recall, it answers with `now` if given. */
const cleanUp = (items: RecallItem[], rejected: RejectedRecord[] = [], ...now: RecallItem[]) =>
  removeStaleRecalls(db, dateWindow, { items, rejected }, async id => ({
    items: now.filter(({ RecallID }) => RecallID === id),
    rejected: [],
  }));

describe('removeStaleRecalls', () => {
  it('removes a recall CPSC stopped returning, with its child rows', async () => {
    await seed(item(1), item(2));

    expect(await cleanUp([item(1)])).toEqual({
      status: 'removed',
      recallIds: [2],
    });
    expect(await storedIds()).toEqual([1]);
    expect((await db.select().from(hazards)).map(h => h.recallId)).toEqual([1]);
    expect((await db.select().from(remedyOptions)).map(o => o.recallId)).toEqual([1]);
  });

  it('leaves recalls dated outside the fetched window alone', async () => {
    await seed(item(1), item(2, '2026-08-15T00:00:00'), item(3, '2026-10-01T00:00:00'));

    await cleanUp([item(1)]);
    expect(await storedIds()).toEqual([1, 2, 3]);
  });

  it('treats timestamps on the last day as inside the window', async () => {
    await seed(item(1), item(2, '2026-09-30T00:00:00'));

    await cleanUp([item(1)]);
    expect(await storedIds()).toEqual([1]);
  });

  it('skips the cleanup when CPSC returned nothing', async () => {
    await seed(item(1));

    expect(await cleanUp([])).toMatchObject({
      status: 'skipped',
      recallIds: [1],
    });
    expect(await storedIds()).toEqual([1]);
  });

  it(`skips the cleanup past ${MAX_REMOVALS} removals`, async () => {
    const many = Array.from({ length: MAX_REMOVALS + 1 }, (_, i) => item(i + 2));
    await seed(item(1), ...many);

    expect(await cleanUp([item(1)])).toMatchObject({
      status: 'skipped',
    });
    expect(await storedIds()).toHaveLength(MAX_REMOVALS + 2);
  });

  it('removes a row whose ID CPSC reused for another recall, whatever its date', async () => {
    // Stored as a copy of N1, dated before the window; CPSC now uses ID 2 for N9.
    await seed(item(1), item(2, '2026-08-15T00:00:00', 'N1'));

    const result = await cleanUp([item(1), item(2, '2026-09-17T00:00:00', 'N9')]);
    expect(result).toEqual({ status: 'removed', recallIds: [2] });
    expect(await storedIds()).toEqual([1]);
  });

  it('keeps a recall whose date CPSC moved out of the window, and hands it back', async () => {
    await seed(item(1), item(2));
    const moved = item(2, '2026-08-15T00:00:00');

    expect(await cleanUp([item(1)], [], moved)).toEqual({
      status: 'removed',
      recallIds: [],
      moved: [moved],
    });
    expect(await storedIds()).toEqual([1, 2]);
  });

  it('removes a recall whose ID CPSC now has for another one outside the window', async () => {
    await seed(item(1), item(2));
    expect(await cleanUp([item(1)], [], item(2, '2026-08-15T00:00:00', 'N9'))).toEqual({
      status: 'removed',
      recallIds: [2],
    });
  });

  it('keeps a recall whose record could not be read', async () => {
    await seed(item(1), item(2));
    await cleanUp([item(1)], [{ id: 2, issues: [] }]);
    expect(await storedIds()).toEqual([1, 2]);
  });

  it('removes nothing when a record has no ID, as any recall could be the one', async () => {
    await seed(item(1), item(2));
    expect(await cleanUp([item(1)], [{ id: null, issues: [] }])).toMatchObject({
      status: 'skipped',
    });
    expect(await storedIds()).toEqual([1, 2]);
  });

  it('removes nothing when CPSC cannot say whether a recall is gone', async () => {
    await seed(item(1), item(2));
    const result = await removeStaleRecalls(
      db,
      dateWindow,
      { items: [item(1)], rejected: [] },
      async () => {
        throw new CpscUnavailableError('HTTP 503');
      }
    );
    expect(result).toMatchObject({ status: 'skipped', recallIds: [2] });
    expect(await storedIds()).toEqual([1, 2]);
  });

  it('keeps a row whose recall number still matches', async () => {
    await seed(item(1), item(2, '2026-08-15T00:00:00'));

    await cleanUp([item(1), item(2)]);
    expect(await storedIds()).toEqual([1, 2]);
  });
});

describe('CPSC cleanup and NHTSA rows', () => {
  it('never treats a stored NHTSA recall as withdrawn by CPSC', async () => {
    await seed(item(1));
    await upsertRecall(
      db,
      item(1_024_001_000, '2026-09-10T00:00:00', '24C001000'),
      'run-1',
      'nhtsa'
    );

    expect(await cleanUp([item(1)])).toEqual({
      status: 'removed',
      recallIds: [],
    });
    expect(await storedIds()).toEqual([1, 1_024_001_000]);
  });
});

describe('removeWithdrawnNhtsa', () => {
  async function seedNhtsa(...ids: number[]) {
    for (const id of ids) await upsertRecall(db, item(id), 'run-1', 'nhtsa');
  }

  it('removes NHTSA campaigns missing from the file, with their child rows, and no CPSC rows', async () => {
    await seed(item(1));
    await seedNhtsa(1_024_001_000, 1_024_002_000);

    expect(await removeWithdrawnNhtsa(db, [1_024_001_000])).toEqual({
      status: 'removed',
      recallIds: [1_024_002_000],
    });
    expect(await storedIds()).toEqual([1, 1_024_001_000]);
    expect((await db.select().from(hazards)).map(h => h.recallId).sort()).toEqual([
      1, 1_024_001_000,
    ]);
  });

  it('skips the cleanup when the file held no car seat recalls', async () => {
    await seedNhtsa(1_024_001_000);

    expect(await removeWithdrawnNhtsa(db, [])).toEqual({
      status: 'skipped',
      reason: 'the NHTSA file held no car seat recalls',
      recallIds: [1_024_001_000],
    });
    expect(await storedIds()).toEqual([1_024_001_000]);
  });

  it('skips the cleanup when more than the limit would go', async () => {
    const ids = Array.from({ length: MAX_REMOVALS + 1 }, (_, i) => 1_020_001_000 + i * 1000);
    await seedNhtsa(...ids, 1_026_001_000);

    const result = await removeWithdrawnNhtsa(db, [1_026_001_000]);
    expect(result.status).toBe('skipped');
    expect(await storedIds()).toHaveLength(MAX_REMOVALS + 2);
  });
});

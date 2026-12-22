import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hazards, recalls, remedyOptions } from '../src/db/schema';
import type { RecallItem } from '../src/lib/recalls';
import { findNonChildRecalls, pruneRecalls } from './prune-non-child';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

let db: LibSQLDatabase;
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});

afterEach(() => cleanup());

function item(id: number, overrides: Partial<RecallItem>): RecallItem {
  return {
    RecallID: id,
    RecallNumber: `N${id}`,
    Title: `Recall ${id}`,
    RecallDate: '2026-09-10T00:00:00',
    Hazards: [{ Name: 'Poses a burn hazard to children' }],
    RemedyOptions: [{ Option: 'Refund' }],
    ...overrides,
  };
}

const storedIds = async () =>
  (await db.select({ id: recalls.recallId }).from(recalls)).map(r => r.id).sort();

describe('findNonChildRecalls', () => {
  it('finds a recall settled by hand as not for children', async () => {
    const title = 'H&M Recalls Bracelets for Children';
    await upsertRecall(db, item(1, { Title: title, RecallNumber: '23293' }), '2026-09-11');
    await upsertRecall(db, item(2, { Title: title }), '2026-09-11');
    expect(await findNonChildRecalls(db)).toEqual([{ recallId: 1, title }]);
  });

  it('finds stored recalls the current filter rejects, judged on stored fields', async () => {
    for (const i of [
      item(1, { Title: 'Acme Recalls Cribs' }),
      item(2, { Title: 'Topkay Lighters Recalled' }),
      item(3, { Title: 'Acme Recall', Products: [{ Name: 'Infant Swing' }] }),
      item(4, { Title: 'Acme Recall', Description: 'A dresser that can tip over.' }),
    ]) {
      await upsertRecall(db, i, 'run-1');
    }

    expect(await findNonChildRecalls(db)).toEqual([
      { recallId: 2, title: 'Topkay Lighters Recalled' },
    ]);
  });

  it('keeps a recall whose stored hazard text cites a child-only rule', async () => {
    await upsertRecall(
      db,
      item(1, {
        Title: 'Party Favors Lite-Up Torches Recalled',
        Hazards: [
          { Name: 'Button cell batteries in violation of the mandatory standard for toys' },
        ],
      }),
      'run-1'
    );

    expect(await findNonChildRecalls(db)).toEqual([]);
  });

  it('never selects NHTSA car seat recalls', async () => {
    await upsertRecall(db, item(1_000_000_001, { Title: 'Campaign 24C001000' }), 'run-1');
    await db.update(recalls).set({ source: 'nhtsa' });

    expect(await findNonChildRecalls(db)).toEqual([]);
  });
});

describe('pruneRecalls', () => {
  it('deletes the given recalls with their hazard and remedy rows', async () => {
    await upsertRecall(db, item(1, { Title: 'Acme Recalls Cribs' }), 'run-1');
    await upsertRecall(db, item(2, { Title: 'Topkay Lighters Recalled' }), 'run-1');

    await pruneRecalls(db, [2]);
    expect(await storedIds()).toEqual([1]);
    expect((await db.select().from(hazards)).map(h => h.recallId)).toEqual([1]);
    expect((await db.select().from(remedyOptions)).map(o => o.recallId)).toEqual([1]);
  });

  it('does nothing for an empty list', async () => {
    await upsertRecall(db, item(1, { Title: 'Acme Recalls Cribs' }), 'run-1');
    await pruneRecalls(db, []);
    expect(await storedIds()).toEqual([1]);
  });
});

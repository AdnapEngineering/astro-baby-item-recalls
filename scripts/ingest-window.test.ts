import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recalls } from '../src/db/schema';
import { CpscUnavailableError, type RecallItem, type RecallResponse } from '../src/lib/recalls';
import { ingestWindow } from './ingest-window';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

let db: LibSQLDatabase;
let cleanup: () => void;
let log: string[];

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
  log = [];
  vi.spyOn(console, 'log').mockImplementation(line => void log.push(line));
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const september = { start: '2026-09-01', end: '2026-09-30' };
const crib = (id: number, overrides: Partial<RecallItem> = {}): RecallItem => ({
  RecallID: id,
  RecallNumber: `2600${id}`,
  Title: `Acme Recalls Cribs ${id}`,
  RecallDate: '2026-09-10T00:00:00',
  ...overrides,
});
const seed = async (...items: RecallItem[]) => {
  for (const item of items) await upsertRecall(db, item, 'run-1');
};

/** Runs the job on what CPSC answers for the window, and for each recall it is asked about after. */
const ingest = (window: Partial<RecallResponse>, ...lookedUp: RecallItem[]) =>
  ingestWindow(db, september, {
    fetchWindow: async () => ({ items: [], rejected: [], ...window }),
    lookUp: async id => ({
      items: lookedUp.filter(({ RecallID }) => RecallID === id),
      rejected: [],
    }),
  });
const stored = () =>
  db
    .select({ id: recalls.recallId, title: recalls.title, date: recalls.recallDate })
    .from(recalls)
    .orderBy(recalls.recallId);

describe('ingestWindow', () => {
  it("stores the children's recalls, and hands back all of them for the review of the rest", async () => {
    const mower = crib(2, { Title: 'Acme Recalls Lawn Mowers' });
    expect(await ingest({ items: [crib(1), mower] })).toEqual([crib(1), mower]);
    expect((await stored()).map(({ id }) => id)).toEqual([1]);
    expect(log).toEqual([
      'Ingested 1 child-product recalls from 2026-09-01 to 2026-09-30 (1 new, 0 updated).',
    ]);
  });

  it('saves before it cleans up, so an ID that CPSC reuses is updated and not removed', async () => {
    await seed(crib(1), crib(2));
    const reused = crib(2, { RecallNumber: '26999', Title: 'Bobo Recalls Strollers' });
    await ingest({ items: [crib(1), reused] });
    expect((await stored()).map(({ title }) => title)).toEqual([
      'Acme Recalls Cribs 1',
      'Bobo Recalls Strollers',
    ]);
    expect(log).toEqual([expect.stringContaining('(0 new, 2 updated)')]);
  });

  it('removes a recall that CPSC no longer has, and says which', async () => {
    await seed(crib(1), crib(2));
    await ingest({ items: [crib(1)] });
    expect((await stored()).map(({ id }) => id)).toEqual([1]);
    expect(log.at(-1)).toMatch(/^Removed 1 stale recalls .*: 2$/);
  });

  it('keeps a recall that CPSC only dated differently, with its new date', async () => {
    await seed(crib(1), crib(2));
    await ingest({ items: [crib(1)] }, crib(2, { RecallDate: '2026-08-15T00:00:00' }));
    expect((await stored()).map(({ id, date }) => [id, date])).toEqual([
      [1, '2026-09-10T00:00:00'],
      [2, '2026-08-15T00:00:00'],
    ]);
    expect(log.at(-1)).toBe('Recall 2 is dated 2026-08-15 by CPSC now.');
  });

  it('warns about a record it cannot read, and keeps what it had for it', async () => {
    await seed(crib(1), crib(2));
    const issues = [{ path: ['Title'] }] as RecallResponse['rejected'][number]['issues'];
    await ingest({ items: [crib(1)], rejected: [{ id: 2, issues }] });
    expect((await stored()).map(({ id }) => id)).toEqual([1, 2]);
    expect(log[0]).toMatch(/^::warning title=CPSC record not read::Recall 2 .* in: Title\./);
  });

  it('warns when it leaves the cleanup out', async () => {
    await seed(crib(1));
    await ingest({});
    expect((await stored()).map(({ id }) => id)).toEqual([1]);
    expect(log.at(-1)).toMatch(/^::warning::Stale-recall cleanup skipped: .*Candidates: 1$/);
  });

  it('changes nothing when CPSC cannot be reached', async () => {
    await seed(crib(1));
    const before = await db.select().from(recalls);
    await expect(
      ingestWindow(db, september, {
        fetchWindow: async () => {
          throw new CpscUnavailableError('HTTP 503');
        },
      })
    ).rejects.toThrow(CpscUnavailableError);
    expect(await db.select().from(recalls)).toEqual(before);
  });
});

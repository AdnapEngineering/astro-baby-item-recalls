import { eq, sql } from 'drizzle-orm';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hazards, recalls, remedyOptions } from '../src/db/schema';
import type { RecallItem } from '../src/lib/recalls';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

let db: LibSQLDatabase;
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});

afterEach(() => cleanup());

const item: RecallItem = {
  RecallID: 1,
  Title: 'Acme Recalls Cribs',
  RecallDate: '2026-07-30T00:00:00',
  Products: [{ Name: 'Acme Convertible Crib', Model: 'AC-123' }, { Name: 'Acme Crib Mattress' }],
  Hazards: [{ Name: 'Entrapment hazard' }],
  RemedyOptions: [{ Option: 'Refund' }],
  Images: [
    { URL: 'https://example.com/crib.jpg', Caption: 'Recalled crib' },
    { URL: 'https://example.com/label.jpg' },
  ],
  Manufacturers: [{ Name: 'Acme Co., of China' }],
  Importers: [{ Name: ' Acme USA, of Ohio ' }, { Name: null }],
  Distributors: [{ Name: 'Acme USA, of Ohio' }],
};

describe('upsertRecall', () => {
  it('stores the source, defaulting to CPSC', async () => {
    await upsertRecall(db, item, 'run-1');
    await upsertRecall(db, { ...item, RecallID: 1_024_001_000 }, 'run-1', 'nhtsa');

    const rows = await db.select({ id: recalls.recallId, source: recalls.source }).from(recalls);
    expect(rows.sort((a, b) => a.id - b.id)).toEqual([
      { id: 1, source: 'cpsc' },
      { id: 1_024_001_000, source: 'nhtsa' },
    ]);
  });

  it('inserts a new recall with its child rows', async () => {
    expect(await upsertRecall(db, item, 'run-1')).toBe('inserted');

    const [row] = await db.select().from(recalls);
    expect(row).toMatchObject({
      title: 'Acme Recalls Cribs',
      imageUrl: 'https://example.com/crib.jpg',
      imageCaption: 'Recalled crib',
      images: [
        { url: 'https://example.com/crib.jpg', caption: 'Recalled crib' },
        { url: 'https://example.com/label.jpg', caption: null },
      ],
      // Trimmed, null skipped, and the importer that is also the distributor listed once.
      companyNames: ['Acme Co., of China', 'Acme USA, of Ohio'],
      productIdentifiers: [
        { name: 'Acme Convertible Crib', model: 'AC-123' },
        { name: 'Acme Crib Mattress', model: null },
      ],
    });
    expect(await db.select().from(hazards)).toEqual([
      { recallId: 1, name: 'Entrapment hazard', tag: 'entrapment' },
    ]);
    expect(await db.select().from(remedyOptions)).toEqual([{ recallId: 1, option: 'Refund' }]);
  });

  it('drops URLs that are not http(s), taking the hero from the first photo left', async () => {
    const Images = [
      { URL: 'javascript:alert(1)', Caption: 'Bad' },
      { URL: 'data:image/png;base64,AA' },
      { URL: 'file:///etc/passwd' },
      { URL: '/relative.jpg' },
      { URL: 'http://example.com/ok.jpg', Caption: 'Good' },
    ];
    await upsertRecall(db, { ...item, URL: 'javascript:alert(1)', Images }, 'run-1');
    await upsertRecall(db, { ...item, RecallID: 2, URL: 'https://www.cpsc.gov/a' }, 'run-1');

    const rows = await db.select().from(recalls).orderBy(recalls.recallId);
    expect(rows[0]).toMatchObject({
      url: null,
      imageUrl: 'http://example.com/ok.jpg',
      imageCaption: 'Good',
      images: [{ url: 'http://example.com/ok.jpg', caption: 'Good' }],
    });
    expect(rows[1].url).toBe('https://www.cpsc.gov/a');
  });

  it('updates an existing recall, keeping firstSeen and replacing child rows', async () => {
    await upsertRecall(db, item, 'run-1');
    const changed = {
      ...item,
      Products: [{ Name: 'Updated Crib', Model: 'AC-456' }],
      Hazards: [{ Name: 'Fall hazard' }],
      RemedyOptions: [],
    };
    expect(await upsertRecall(db, changed, 'run-2')).toBe('updated');

    const [row] = await db.select().from(recalls);
    expect(row).toMatchObject({
      firstSeen: 'run-1',
      lastSeen: 'run-2',
      productIdentifiers: [{ name: 'Updated Crib', model: 'AC-456' }],
    });
    expect(await db.select().from(hazards)).toEqual([
      { recallId: 1, name: 'Fall hazard', tag: 'fall' },
    ]);
    expect(await db.select().from(remedyOptions)).toEqual([]);
  });

  it('rolls back every write when one fails', async () => {
    await upsertRecall(db, item, 'run-1');
    // Make the final statement of the batch fail.
    await db.run(sql`DROP TABLE remedy_options`);

    const changed = { ...item, Title: 'Changed', Hazards: [{ Name: 'Fall hazard' }] };
    await expect(upsertRecall(db, changed, 'run-2')).rejects.toThrow();

    const [row] = await db.select().from(recalls).where(eq(recalls.recallId, 1));
    expect(row).toMatchObject({ title: 'Acme Recalls Cribs', lastSeen: 'run-1' });
    expect(await db.select().from(hazards)).toEqual([
      { recallId: 1, name: 'Entrapment hazard', tag: 'entrapment' },
    ]);
  });
});

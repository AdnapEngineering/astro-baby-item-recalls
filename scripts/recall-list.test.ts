import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recalls } from '../src/db/schema';
import type { Listed } from '../src/lib/cpsc-file';
import type { RecallItem } from '../src/lib/recalls';
import { downloadCpscFile, refreshRecallList, storeRecallList } from './recall-list';
import { createTestDb } from './test-db';
import { upsertRecall } from './upsert-recall';

let db: LibSQLDatabase;
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = await createTestDb());
});

afterEach(() => cleanup());

const crib: RecallItem = {
  RecallID: 9293,
  RecallNumber: '22126',
  Title: 'Acme Recalls Cribs',
  RecallDate: '2022-04-28T00:00:00',
  Remedies: [{ Name: 'Contact Acme for a full refund.' }],
};

const says = (remedy: string): Listed => ({
  remedyOptions: ['Dispose'],
  remedy,
  hazard: null,
  soldAt: null,
  injuries: null,
});

const listed = async () => {
  const rows = await db.select().from(recalls).orderBy(recalls.recallId);
  return rows.map(row => row.listed?.remedy ?? null);
};

describe('storeRecallList', () => {
  it("saves CPSC's words beside the API's, by recall number", async () => {
    await upsertRecall(db, crib, 'run-1');
    const list = new Map([['22126', says('Discard this product.')]]);

    expect(await storeRecallList(db, list)).toEqual({ stored: 1, changed: 1, missing: [] });

    const [row] = await db.select().from(recalls);
    expect(row).toMatchObject({
      remedy: 'Contact Acme for a full refund.',
      listed: says('Discard this product.'),
      lastSeen: 'run-1',
    });
  });

  it('writes nothing on a second run, and only what changed on a third', async () => {
    await upsertRecall(db, crib, 'run-1');
    await upsertRecall(db, { ...crib, RecallID: 9294, RecallNumber: '22127' }, 'run-1');
    const list = new Map([
      ['22126', says('A')],
      ['22127', says('B')],
    ]);
    expect((await storeRecallList(db, list)).changed).toBe(2);

    const batch = vi.spyOn(db, 'batch');
    expect((await storeRecallList(db, list)).changed).toBe(0);
    expect(batch).not.toHaveBeenCalled();

    expect((await storeRecallList(db, list.set('22127', says('C')))).changed).toBe(1);
    expect(await listed()).toEqual(['A', 'C']);
  });

  it('writes more recalls than fit in one batch', async () => {
    const ids = Array.from({ length: 101 }, (_, i) => i + 1);
    for (const id of ids) {
      await upsertRecall(db, { ...crib, RecallID: id, RecallNumber: `${20_000 + id}` }, 'run-1');
    }
    const list = new Map(ids.map(id => [`${20_000 + id}`, says(`Text ${id}`)]));
    expect((await storeRecallList(db, list)).changed).toBe(101);
    expect(await listed()).toEqual(ids.map(id => `Text ${id}`));
  });

  it('leaves alone a recall that is not in the list, and every car seat', async () => {
    await upsertRecall(db, crib, 'run-1');
    await storeRecallList(db, new Map([['22126', says('A')]]));
    await upsertRecall(db, { ...crib, RecallID: 9999, RecallNumber: '27160' }, 'run-1');
    await upsertRecall(db, { ...crib, RecallID: 1_022_126_000 }, 'run-1', 'nhtsa');

    const result = await storeRecallList(db, new Map([['27161', says('B')]]));
    expect(result).toEqual({ stored: 2, changed: 0, missing: ['22126', '27160'] });
    expect(await listed()).toEqual(['A', null, null]);
  });
});

describe('upsertRecall and the list', () => {
  it('keeps what the list said when the API sends the recall again', async () => {
    await upsertRecall(db, crib, 'run-1');
    await storeRecallList(db, new Map([['22126', says('A')]]));
    await upsertRecall(db, crib, 'run-2');
    expect(await listed()).toEqual(['A']);
  });

  it('drops it when CPSC reuses the ID for another recall', async () => {
    await upsertRecall(db, crib, 'run-1');
    await storeRecallList(db, new Map([['22126', says('A')]]));
    await upsertRecall(db, { ...crib, RecallNumber: '27160', Title: 'Bobo Recalls Toys' }, 'run-2');
    expect(await listed()).toEqual([null]);
  });
});

const HEADER =
  'Recall Number,Remedy Type,Remedy,Hazard Description,Sold At Label,Sold At,Incidents';
const csv = (remedy: string) =>
  [
    HEADER,
    `22-126,Dispose,${remedy},,,,`,
    ...Array.from({ length: 10_000 }, (_, i) => `a${100_000 + i},,,,,,`),
  ].join('\n');

/** Answers each request with the next response, the last one from then on. */
function answers(...responses: (string | Response | Error)[]) {
  const fetchImpl = vi.fn(async () => {
    const next = responses.length > 1 ? responses.shift()! : responses[0]!;
    if (next instanceof Error) throw next;
    return typeof next === 'string' ? new Response(next) : next.clone();
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: vi.fn(async () => {}) };
}

describe('downloadCpscFile', () => {
  it('tries again after an error page or a dropped connection', async () => {
    const options = answers(new Response('busy', { status: 503 }), new Error('terminated'), 'a,b');
    expect(await downloadCpscFile('https://example.test/list.csv', options)).toBe('a,b');
    expect(options.sleep.mock.calls).toEqual([[10_000], [20_000]]);
  });

  it('gives up after three tries', async () => {
    const options = answers(new Response('gone', { status: 404 }));
    await expect(downloadCpscFile('https://example.test/list.csv', options)).rejects.toThrow(
      'HTTP 404'
    );
    expect(options.fetchImpl).toHaveBeenCalledTimes(3);
  });
});

describe('refreshRecallList', () => {
  const refresh = async (...responses: Parameters<typeof answers>) => {
    const messages: string[] = [];
    await refreshRecallList(db, { ...answers(...responses), log: line => messages.push(line) });
    return messages.join('\n');
  };

  it("stores the list, and says how many recalls changed and which it doesn't have", async () => {
    await upsertRecall(db, crib, 'run-1');
    await upsertRecall(db, { ...crib, RecallID: 9999, RecallNumber: '27160' }, 'run-1');
    expect(await refresh(csv('Discard it.'))).toBe(
      "CPSC's list: 1 of 2 recalls changed. Not in it yet: 27160."
    );
    expect(await listed()).toEqual(['Discard it.', null]);
  });

  it.each([
    ['a failed download', new Error('terminated')],
    ['an error page', new Response('Access Denied', { status: 403 })],
    ['a web page in its place', '<html>\n<body>Sorry</body>\n</html>'],
    ['a download that stopped partway', csv('Changed').slice(0, -3)],
    ['a list with few rows', csv('Changed').slice(0, csv('Changed').indexOf('a105000'))],
    ['a list without a column', csv('Changed').replace('Remedy Type', 'Remedies')],
  ])('changes nothing after %s, and warns', async (_, response) => {
    await upsertRecall(db, crib, 'run-1');
    await refresh(csv('Discard it.'));

    expect(await refresh(response)).toMatch(/^::warning title=CPSC recall list not read::/);
    expect(await listed()).toEqual(['Discard it.']);
  });

  it('warns when it lacks so many recalls that the numbers must have changed', async () => {
    for (let id = 1; id <= 60; id++) {
      await upsertRecall(db, { ...crib, RecallID: id, RecallNumber: `${27_000 + id}` }, 'run-1');
    }
    expect(await refresh(csv('Discard it.'))).toMatch(/^::warning title=.*60 of 60 recalls/);
  });
});

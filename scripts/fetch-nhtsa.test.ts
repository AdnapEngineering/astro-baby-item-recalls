import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NHTSA_FIELD_COUNT, NhtsaFormatError } from '../src/lib/nhtsa';
import { downloadNhtsaZip, readChildSeatRows, readZippedChildSeatRows } from './fetch-nhtsa';

function line(type: string, campaign: string, count = NHTSA_FIELD_COUNT) {
  const fields = Array.from({ length: count }, () => '');
  fields[1] = campaign;
  fields[10] = type;
  fields[15] = '20241119';
  return fields.join('\t');
}

async function* lines(...values: string[]) {
  yield* values;
}

describe('readChildSeatRows', () => {
  it('keeps child-seat rows and skips blank lines and other recall types', async () => {
    const rows = await readChildSeatRows(
      lines(line('V', '24V001000', 3), '', line('C', '24C001000'), line('E', '24E001000', 3))
    );
    expect(rows.map(r => r.campaign)).toEqual(['24C001000']);
  });

  it('fails on a malformed child-seat row', async () => {
    await expect(readChildSeatRows(lines(line('C', '24C001000', 12)))).rejects.toThrow(
      NhtsaFormatError
    );
  });
});

describe('readZippedChildSeatRows', () => {
  // CI has zip, so there this fails instead of being skipped without a word.
  const noZip = Boolean(spawnSync('zip', ['-v']).error);
  it.skipIf(noZip && !process.env.CI)('streams child-seat rows out of a zip', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nhtsa-test-'));
    try {
      const text = join(dir, 'FLAT_RCL_POST_2010.txt');
      writeFileSync(text, [line('V', '24V001000', 3), line('C', '24C001000')].join('\r\n'));
      spawnSync('zip', ['-jq', join(dir, 'recalls.zip'), text]);
      const rows = await readZippedChildSeatRows(readFileSync(join(dir, 'recalls.zip')));
      expect(rows.map(r => r.campaign)).toEqual(['24C001000']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails when the download is not a zip', async () => {
    await expect(readZippedChildSeatRows(Buffer.from('<html>not found</html>'))).rejects.toThrow(
      /unzip exited/
    );
  });
});

describe('downloadNhtsaZip', () => {
  const noWait = { sleep: async () => {}, log: () => {} };

  it('retries outages and returns the body', async () => {
    const responses = [
      () => Promise.reject(new Error('socket hang up')),
      () => Promise.resolve(new Response('busy', { status: 503 })),
      () => Promise.resolve(new Response('zip-bytes')),
    ];
    const fetchImpl = (() => responses.shift()!()) as typeof fetch;
    const body = await downloadNhtsaZip('https://example.test/f.zip', { fetchImpl, ...noWait });
    expect(body.toString()).toBe('zip-bytes');
    expect(responses).toHaveLength(0);
  });

  it('fails at once on a 404, which means the file moved', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      return new Response('', { status: 404, statusText: 'Not Found' });
    }) as typeof fetch;
    await expect(
      downloadNhtsaZip('https://example.test/f.zip', { fetchImpl, ...noWait })
    ).rejects.toThrow(/404 Not Found/);
    expect(calls).toBe(1);
  });

  it('gives up after the last attempt', async () => {
    const fetchImpl = (async () => new Response('', { status: 500 })) as typeof fetch;
    await expect(
      downloadNhtsaZip('https://example.test/f.zip', { fetchImpl, attempts: 2, ...noWait })
    ).rejects.toThrow(/after 2 attempts: HTTP 500/);
  });
});

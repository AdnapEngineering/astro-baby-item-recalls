import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { photoCopyPath, photoFileName } from '../src/lib/photos';
import { buildPhotos } from './photos';
import { createTestDb } from './test-db';

let publicDir: string;
beforeEach(() => {
  publicDir = mkdtempSync(join(tmpdir(), 'photos-test-'));
  for (const copy of ['thumbs', 'photos']) mkdirSync(join(publicDir, copy));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  rmSync(publicDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const picture = (width = 2400, height = 1200) =>
  sharp({ create: { width, height, channels: 3, background: '#888' } });
const size = async (copy: string, url: string) => {
  const meta = await sharp(join(publicDir, copy, photoFileName(url)!)).metadata();
  return [meta.format, meta.width, meta.height];
};

describe('photoFileName and photoCopyPath', () => {
  const url = 'https://www.cpsc.gov/a.jpg';

  it('names http(s) photos by a hash and ignores data: URLs', () => {
    expect(photoFileName(url)).toMatch(/^[0-9a-f]{20}\.webp$/);
    expect(photoFileName(url)).toBe(photoFileName(url));
    expect(photoFileName('data:image/svg+xml,<svg/>')).toBeNull();
  });

  it('points to a copy only when its file exists', () => {
    expect(photoCopyPath('thumbs', url, publicDir, () => true)).toBe(
      `/thumbs/${photoFileName(url)}`
    );
    expect(photoCopyPath('photos', url, publicDir, () => true)).toBe(
      `/photos/${photoFileName(url)}`
    );
    expect(photoCopyPath('photos', url, publicDir)).toBeNull();
    expect(photoCopyPath('photos', null, publicDir, () => true)).toBeNull();
  });
});

describe('buildPhotos', () => {
  it('makes both copies of new photos, keeps complete ones, and removes unused ones', async () => {
    const body = await picture().png().toBuffer();
    const fetchFn = vi.fn(async () => new Response(body)) as unknown as typeof fetch;
    const fresh = 'https://www.cpsc.gov/new.jpg';
    const kept = 'https://www.cpsc.gov/kept.jpg';
    for (const copy of ['thumbs', 'photos']) {
      writeFileSync(join(publicDir, copy, photoFileName(kept)!), 'old');
      writeFileSync(join(publicDir, copy, 'orphan.webp'), 'old');
    }

    const counts = await buildPhotos([fresh, kept, 'data:x'], { publicDir, fetchFn });

    expect(counts).toEqual({ created: 1, kept: 1, failed: 0, removed: 2 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(await size('thumbs', fresh)).toEqual(['webp', 160, 80]);
    expect(await size('photos', fresh)).toEqual(['webp', 1200, 600]);
    expect(existsSync(join(publicDir, 'photos', 'orphan.webp'))).toBe(false);
  });

  it('fills in only the copy that is missing', async () => {
    const url = 'https://www.cpsc.gov/a.jpg';
    writeFileSync(join(publicDir, 'thumbs', photoFileName(url)!), 'old');
    const body = await picture().png().toBuffer();
    const fetchFn = (async () => new Response(body)) as unknown as typeof fetch;

    expect((await buildPhotos([url], { publicDir, fetchFn })).created).toBe(1);
    expect(await size('photos', url)).toEqual(['webp', 1200, 600]);
    await expect(size('thumbs', url)).rejects.toThrow(); // still the untouched placeholder
  });

  it('puts a see-through photo on white', async () => {
    const url = 'https://www.cpsc.gov/cutout.png';
    const body = await sharp({
      create: { width: 40, height: 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const fetchFn = (async () => new Response(body)) as unknown as typeof fetch;

    await buildPhotos([url], { publicDir, fetchFn });
    for (const copy of ['thumbs', 'photos']) {
      const { channels } = await sharp(join(publicDir, copy, photoFileName(url)!)).stats();
      expect(channels.map(channel => channel.min)).toEqual([255, 255, 255]);
    }
  });

  it('turns a photo the way its orientation tag says, as browsers do', async () => {
    const url = 'https://www.cpsc.gov/sideways.jpg';
    const body = await picture(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const fetchFn = (async () => new Response(body)) as unknown as typeof fetch;

    await buildPhotos([url], { publicDir, fetchFn });
    expect(await size('photos', url)).toEqual(['webp', 200, 400]);
  });

  it('starts no downloads once its time is up, and leaves those photos for the next run', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch;
    const counts = await buildPhotos(['https://www.cpsc.gov/a.jpg'], {
      publicDir,
      fetchFn,
      budgetMs: 0,
    });
    expect(counts).toEqual({ created: 0, kept: 0, failed: 1, removed: 0 });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('downloads only from known photo hosts', async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch;
    const urls = [
      'https://example.com/a.jpg',
      'http://169.254.169.254/latest/meta-data',
      'https://www.cpsc.gov.example.com/a.jpg',
      'https://www.cpsc.gov@example.com/a.jpg',
      'https://www.cpsc.gov:8443/a.jpg',
    ];
    expect((await buildPhotos(urls, { publicDir, fetchFn })).failed).toBe(urls.length);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('follows a redirect to a known photo host, and no other', async () => {
    const body = await picture().png().toBuffer();
    const redirects: Record<string, string> = {
      'https://cpsc.gov/good.jpg': 'https://www.cpsc.gov/good.jpg',
      'https://www.cpsc.gov/relative.jpg': '/good.jpg',
      'https://www.cpsc.gov/away.jpg': 'http://localhost/secret',
      'https://www.cpsc.gov/loop.jpg': 'https://www.cpsc.gov/loop.jpg',
    };
    const fetchFn = vi.fn(async (url: string) =>
      redirects[url]
        ? new Response(null, { status: 302, headers: { location: redirects[url] } })
        : new Response(body)
    );

    const counts = await buildPhotos(Object.keys(redirects), {
      publicDir,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    expect(counts).toMatchObject({ created: 2, failed: 2 });
    expect(fetchFn).not.toHaveBeenCalledWith('http://localhost/secret', expect.anything());
    // fetch must not follow redirects by itself, or the host it lands on is never checked.
    expect(fetchFn).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ redirect: 'manual' })
    );
  });

  it('asks for http photos over https', async () => {
    const body = await picture().png().toBuffer();
    const fetchFn = vi.fn(async () => new Response(body));
    const counts = await buildPhotos(['http://www.cpsc.gov/old.jpg'], {
      publicDir,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(counts.created).toBe(1);
    expect(fetchFn).toHaveBeenCalledWith('https://www.cpsc.gov/old.jpg', expect.anything());
  });

  it('follows three redirects and no more', async () => {
    const body = await picture().png().toBuffer();
    // /3.jpg redirects to /2.jpg and so on down to /0.jpg, the photo.
    const fetchFn = (async (url: string) => {
      const left = Number(/(\d+)\.jpg$/.exec(url)![1]);
      return left
        ? new Response(null, { status: 302, headers: { location: `/${left - 1}.jpg` } })
        : new Response(body);
    }) as unknown as typeof fetch;
    const build = (url: string) => buildPhotos([url], { publicDir, fetchFn });

    expect((await build('https://www.cpsc.gov/3.jpg')).created).toBe(1);
    expect((await build('https://www.cpsc.gov/4.jpg')).failed).toBe(1);
  });

  it('closes the connection of a failed or redirected download', async () => {
    const cancel = vi.fn();
    const fetchFn = (async (url: string) =>
      new Response(new ReadableStream({ cancel }), {
        status: url.endsWith('moved.jpg') ? 302 : 404,
        headers: { location: '/gone.jpg' },
      })) as unknown as typeof fetch;

    await buildPhotos(['https://www.cpsc.gov/moved.jpg'], { publicDir, fetchFn });
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('stops a download that is too big, whatever length it claims', async () => {
    const cancel = vi.fn();
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(1000));
        // Ends at some point, so that without a limit this test fails instead of running forever.
        if (++sent === 1000) controller.close();
      },
      cancel,
    });
    const fetchFn = (async () =>
      new Response(endless, { headers: { 'content-length': '10' } })) as unknown as typeof fetch;

    const counts = await buildPhotos(['https://www.cpsc.gov/huge.jpg'], {
      publicDir,
      fetchFn,
      maxBytes: 5000,
    });
    expect(counts.failed).toBe(1);
    expect(cancel).toHaveBeenCalled();
  });

  it('skips photos that fail to download or decode instead of throwing', async () => {
    const fetchFn = vi.fn(async (url: string) =>
      url.endsWith('404.jpg') ? new Response('', { status: 404 }) : new Response('not an image')
    ) as unknown as typeof fetch;

    const counts = await buildPhotos(
      ['https://www.cpsc.gov/404.jpg', 'https://www.cpsc.gov/broken.jpg'],
      { publicDir, fetchFn }
    );

    expect(counts).toEqual({ created: 0, kept: 0, failed: 2, removed: 0 });
    expect(readdirSync(join(publicDir, 'photos'))).toEqual([]);
    expect(readdirSync(join(publicDir, 'thumbs'))).toEqual([]);
  });
});

describe('npm run photos', () => {
  // The deploy runs this script outside Astro and Vite, where a module that reads
  // import.meta.env.BASE_URL throws as it loads. Importing it here would not show that.
  it('runs under plain tsx', async () => {
    const { db, cleanup } = await createTestDb();
    try {
      const file = (await db.run('PRAGMA database_list')).rows[0]!.file as string;
      const root = join(import.meta.dirname, '..');
      const { stdout } = await promisify(execFile)(
        join(root, 'node_modules/.bin/tsx'),
        [join(root, 'scripts/build-photos.ts')],
        // The working folder is where public/ is looked for, so the repo's own is untouched.
        {
          cwd: publicDir,
          env: { ...process.env, DATABASE_URL: `file:${file}`, DATABASE_AUTH_TOKEN: '' },
        }
      );
      expect(stdout).toContain('[photos] 0 created, 0 kept, 0 skipped, 0 removed');
    } finally {
      cleanup();
    }
  }, 20_000);
});

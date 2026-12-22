import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { difference, photoLook, pickVaried } from './varied-photos';

/** A 160px photo of a plain product on a backdrop. */
const photo = (
  product: string,
  { width = 100, height = 100, backdrop = '#fff' } = {}
): Promise<Buffer> =>
  sharp({ create: { width: 160, height: 160, channels: 3, background: backdrop } })
    .composite([
      { input: { create: { width, height, channels: 3, background: product } }, gravity: 'centre' },
    ])
    .webp({ quality: 75 })
    .toBuffer();
const pictured = async (name: string, ...args: Parameters<typeof photo>) => ({
  name,
  look: await photoLook(await photo(...args)),
});
const names = (picks: { name: string }[]) => picks.map(({ name }) => name);

describe('photoLook', () => {
  it('compares the product, not the backdrop around it', async () => {
    const small = await photoLook(await photo('#c22', { width: 60, height: 60 }));
    const large = await photoLook(await photo('#c22', { width: 140, height: 140 }));
    expect(difference(small, large)).toBeLessThan(0.05);
    const blue = await photoLook(await photo('#22c', { width: 60, height: 60 }));
    expect(difference(small, blue)).toBeGreaterThan(0.3);
  });

  it('sees a pale product on a white backdrop', async () => {
    const { fill, ratio } = await photoLook(await photo('#e4e4e4', { width: 120, height: 60 }));
    expect(fill).toBeCloseTo((120 * 60) / 160 ** 2, 1);
    expect(ratio).toBeCloseTo(2, 0);
  });

  it('tells a photo on white from one on a floor', async () => {
    expect((await photoLook(await photo('#c22'))).clean).toBe(1);
    expect((await photoLook(await photo('#c22', { backdrop: '#765' }))).clean).toBe(0);
  });

  it('reads a photo that is one colour all over', async () => {
    expect((await photoLook(await photo('#fff'))).fill).toBe(0);
  });
});

describe('pickVaried', () => {
  it('skips a product that looks like one already picked, taking the next that does not', async () => {
    const items = await Promise.all([
      pictured('Acme robot', '#c22'),
      pictured('Bobo train', '#c42222'),
      pictured('Cozy kite', '#22c'),
      pictured('Dodo drum', '#2a2'),
    ]);
    expect(names(pickVaried(items, 3))).toEqual(['Acme robot', 'Cozy kite', 'Dodo drum']);
  });

  it('skips a product called the same, whatever its colour', async () => {
    const items = await Promise.all([
      pictured('LED finger lights', '#c22'),
      pictured('Glowing finger light toys', '#22c'),
      pictured('Laser pointers', '#2a2'),
      pictured('Party headbands', '#dd2'),
      pictured('Bubble wands', '#a2a'),
      pictured('Star torches', '#2aa'),
    ]);
    const picks = names(pickVaried(items, 3));
    expect(picks).toHaveLength(3);
    expect(picks[0]).toBe('LED finger lights');
    expect(picks).not.toContain('Glowing finger light toys');
  });

  it('prefers a clear photo to a newer snapshot or a chart of tiny pictures', async () => {
    const items = await Promise.all([
      pictured('Acme robot', '#c22', { backdrop: '#765' }),
      pictured('Bobo train', '#22c', { width: 30, height: 30 }),
      pictured('Cozy kite', '#2a2'),
    ]);
    expect(names(pickVaried(items, 1))).toEqual(['Cozy kite']);
    // A snapshot is still better than no photo.
    expect(names(pickVaried(items.slice(0, 1), 1))).toEqual(['Acme robot']);
  });

  it('gives fewer rather than repeat one, or one already on the page', async () => {
    const [robot, copy, kite] = await Promise.all([
      pictured('Acme robot', '#c22'),
      pictured('Bobo train', '#c22'),
      pictured('Cozy kite', '#22c'),
    ]);
    expect(names(pickVaried([robot, copy], 3))).toEqual(['Acme robot']);
    expect(names(pickVaried([robot, kite], 3, [copy]))).toEqual(['Cozy kite']);
    expect(pickVaried([], 3)).toEqual([]);
  });
});

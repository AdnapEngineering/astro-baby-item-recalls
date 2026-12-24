import { describe, expect, it } from 'vitest';
import {
  formatGear,
  gearItem,
  localDay,
  matchGear,
  MAX_FIELD,
  MAX_ITEMS,
  newSince,
  parseGear,
  visit,
} from './gear';
import type { SearchEntry } from './search';

const entry = (title: string) =>
  ({ title, text: '', hazardTags: [], productTypes: [] }) as unknown as SearchEntry;

const SNUGRIDE = entry("Graco Children's Products, Inc. recalls Graco Snugride car seats AC-123");
const GRACO_SWING = entry('Graco recalls Glider infant swings, sold for $35');
const SHAPED = entry('Acme recalls toys shaped like a baby animal, following a trend');
const BJORN = entry('BabyBjörn recalls bouncers');
const ALL = [SNUGRIDE, GRACO_SWING, SHAPED, BJORN];

/** Which group each recall landed in for an item. */
const find = (brand: string, product = '', model = '') =>
  matchGear(ALL, gearItem(brand, product, model));

describe('matchGear', () => {
  it('checks an item once for the same recalls, and again for others', () => {
    const item = gearItem('Graco', 'car seat', '');
    const first = matchGear(ALL, item);
    expect(matchGear(ALL, gearItem('graco', 'Car Seat', ''))).toBe(first);
    expect(matchGear([GRACO_SWING], item)).not.toEqual(first);
  });

  it('finds a brand whose small words the index leaves out', () => {
    const recall = { ...SHAPED, text: 'sold by out box co' };
    expect(matchGear([recall], gearItem('Out of the Box', '', '')).possible).toEqual([recall]);
  });

  it('separates a model match from a similar product, and counts the rest of the brand', () => {
    expect(find('Graco', 'car seat', 'SnugRide')).toEqual({
      likely: [SNUGRIDE],
      possible: [],
      otherFromBrand: 1,
    });
    expect(find('Graco', 'car seat')).toEqual({
      likely: [],
      possible: [SNUGRIDE],
      otherFromBrand: 1,
    });
  });

  it('lists every recall of the brand when only the brand is given', () => {
    expect(find('graco').possible).toEqual([SNUGRIDE, GRACO_SWING]);
  });

  it.each([
    ['a colour in the product', 'Graco', 'blue car seat', 'SnugRide'],
    ['a year in the model', 'Graco', 'car seat', 'SnugRide 2019'],
    ['a colour in the brand', 'Graco Black', 'car seat', 'SnugRide'],
    ['different spacing', 'Graco', '', 'Snug Ride'],
    ['a model number without its dash', 'Graco', '', 'AC123'],
    ['a model number with its dash', 'Graco', '', 'ac-123'],
  ])('still finds the model match with %s', (_, brand, product, model) => {
    expect(find(brand, product, model).likely).toEqual([SNUGRIDE]);
  });

  it.each(['bouncy seat', 'Bouncy chairs', 'baby bouncers'])('knows a product as %j', product => {
    expect(matchGear(ALL, gearItem('BabyBjörn', product, '')).possible).toEqual([BJORN]);
  });

  it('knows names that mean the same, but not those that only might', () => {
    const [yard, carrier] = [entry('Acme recalls play yards'), entry('Acme recalls baby carriers')];
    const possible = (product: string) =>
      matchGear([yard, carrier], gearItem('Acme', product, '')).possible;
    expect(possible('Pack and Play')).toEqual([yard]);
    expect(possible('ring sling')).toEqual([]);
  });

  it('keeps a recall as possible when the model has more than the notice says', () => {
    expect(find('Graco', '', 'SnugRide Click Connect 35').possible).toEqual([SNUGRIDE]);
  });

  it('does not match on a short number, which could be a price', () => {
    expect(find('Graco', 'car seat', '35').possible).toEqual([SNUGRIDE]);
  });

  it.each([
    ['Hape', 'inside "shaped"'],
    ['Baby Trend', 'when its words are apart'],
  ])('does not find the brand %s %s', brand => {
    expect(find(brand)).toEqual({ likely: [], possible: [], otherFromBrand: 0 });
  });

  it.each(['Baby Bjorn', 'BabyBjorn', 'babybjörn', 'Babybjron'])('finds the brand as %j', brand => {
    expect(find(brand).possible).toEqual([BJORN]);
  });
});

describe('the list in the address', () => {
  it('survives a round trip, punctuation and all', () => {
    const items = [
      gearItem('Melissa & Doug', 'toy #1', '50% off=no'),
      gearItem('BabyBjörn', '', 'Bliss'),
    ];
    expect(parseGear(`#${formatGear(items)}`)).toEqual(items);
  });

  it('returns null for an address with no list, such as the skip link', () => {
    for (const hash of ['', '#', '#main', '#gear=', '#gear=|car seat|']) {
      expect(parseGear(hash)).toBeNull();
    }
  });

  it('limits what a link can hold and drops repeats', () => {
    const many = Array.from({ length: MAX_ITEMS + 5 }, (_, i) => gearItem(`Brand ${i}`, '', ''));
    expect(parseGear(formatGear(many))).toHaveLength(MAX_ITEMS);
    expect(parseGear('gear=Graco&gear=GRACO||')).toHaveLength(1);
    expect(parseGear(`gear=${'x'.repeat(500)}`)![0]!.brand).toHaveLength(MAX_FIELD);
  });
});

describe('what counts as new', () => {
  it('uses the last 90 days on a first visit', () => {
    expect(newSince(visit(null, '2026-12-18'))).toBe('2026-09-19');
  });

  it('uses the last visit after that, allowing for recalls that had not arrived yet', () => {
    const later = visit({ current: '2026-12-01', previous: '2026-11-01' }, '2026-12-18');
    expect(later).toEqual({ current: '2026-12-18', previous: '2026-12-01' });
    expect(newSince(later)).toBe('2026-11-29');
  });

  it('keeps marking the same recalls new when the page is reloaded that day', () => {
    const first = visit({ current: '2026-12-01', previous: null }, '2026-12-18');
    expect(visit(first, '2026-12-18')).toEqual(first);
  });

  it('reads the day in local time', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });
});

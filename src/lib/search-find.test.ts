import { describe, expect, it } from 'vitest';
import { PRODUCT_TYPES, productTypes } from './recalls';
import { ALSO_FINDS, filterRecalls, SAME_PRODUCT, searchRecalls, type SearchEntry } from './search';

const typesOf = (title: string, name: string) =>
  productTypes({ title, productNames: [name], description: null });
const entry = (name: string, title = `${name} Recalled Due to Fall Hazard`, text = '') =>
  ({
    title,
    heading: { text: name, more: 0 },
    text,
    hazardTags: [{ slug: 'fall', label: 'Fall or collapse' }],
    productTypes: typesOf(title, name).map(slug => ({
      slug,
      label: PRODUCT_TYPES.find(type => type.tag === slug)!.label,
    })),
    remedyOptions: [],
  }) as unknown as SearchEntry;
const names = (entries: SearchEntry[]) => entries.map(({ heading }) => heading.text);

const SKI_BOOT = entry('Fischer RC4 Junior Ski Boots');
const FISHER_PRICE = ['Swings', 'Gliders', 'Sleepers', 'Gyms'].map(kind =>
  entry(`Fisher-Price ${kind}`)
);
const GRACO = entry('Table2Table High Chairs', 'Graco Recalls High Chairs Due to Fall Hazard');

describe('a typo', () => {
  // Typos were once only looked for in words that no recall has, and one ski boot is by Fischer.
  it('is seen though another recall has that very word', () => {
    const all = [SKI_BOOT, ...FISHER_PRICE];
    expect(filterRecalls(all, 'fischer price')).toEqual(FISHER_PRICE);
    expect(filterRecalls(all, 'fischer')).toEqual([SKI_BOOT]);
  });

  it('is reported with the spelling used instead', () => {
    const all = [SKI_BOOT, ...FISHER_PRICE];
    const found = { match: 'spelling', words: 'fisher price', total: 4, missing: [], others: [] };
    expect(searchRecalls(all, 'Fischer-Price')).toMatchObject(found);
    expect(searchRecalls(all, 'fisherr pricee')).toMatchObject(found);
    expect(searchRecalls(all, 'glidrs')).toMatchObject({ match: 'spelling', words: 'gliders' });
    expect(searchRecalls(all, 'glidr')).toMatchObject({ match: 'spelling', total: 1 });
  });

  it('is taken for the word recalls are named by, and that fits the others typed', () => {
    const fiber = [1, 2, 3, 4, 5].map(n => entry(`Rug ${n}`, undefined, 'fiber at any price'));
    expect(searchRecalls([...fiber, ...FISHER_PRICE], 'fiher price').words).toBe('fisher price');
    const all = [...FISHER_PRICE, entry('Fishel Cribs')];
    expect(searchRecalls(all, 'fishet crib').words).toBe('fishel crib');
  });

  it('may be two letters in a long word, but not in a short one', () => {
    const all = [entry('Acme Trampolines'), entry('Acme Cribs')];
    expect(searchRecalls(all, 'tranpolenes').words).toBe('trampolines');
    expect(searchRecalls(all, 'crobz').total).toBe(0);
  });

  it('is not seen in a rare brand near a word that is no commoner', () => {
    const all = [entry('Joolz Strollers'), ...[1, 2].map(n => entry(`Jool Swings ${n}`))];
    expect(searchRecalls(all, 'joolz swing')).toMatchObject({ match: 'some', words: 'joolz' });
  });
});

describe('the closest matches', () => {
  const swings = [1, 2, 3].map(n => entry(`Bobo Swings ${n}`));
  const all = [...swings, GRACO, entry('Acme Bassinets')];

  it('are the maker’s when no recall has every word, and the other words are offered', () => {
    expect(searchRecalls(all, 'graco swing')).toMatchObject({
      match: 'some',
      words: 'graco',
      recalls: [GRACO],
      missing: [],
      others: [{ word: 'swing', count: 3 }],
    });
  });

  it('are the kind of product when no recall has the brand', () => {
    const found = searchRecalls(all, 'snoo bassinet');
    expect(found).toMatchObject({ match: 'some', words: 'bassinet', missing: ['snoo'], total: 1 });
  });

  it('offer the likely spelling of a brand that does not fit the product', () => {
    const { words, missing, others } = searchRecalls(all, 'gracco swing');
    expect({ words, missing }).toEqual({ words: 'swing', missing: ['gracco'] });
    expect(others).toEqual([{ word: 'graco', count: 1 }]);
  });

  it('take two words for one maker or product where recalls do', () => {
    const { others } = searchRecalls([GRACO, ...swings], 'bobo high chair');
    expect(others).toEqual([{ word: 'high chair', count: 1 }]);
    const found = searchRecalls([...FISHER_PRICE, ...swings], 'fisher price crib');
    expect(found).toMatchObject({ words: 'fisher price', total: 4, missing: ['crib'] });
  });

  it('are found for the whole name of a product, as pasted from a shop', () => {
    const pasted = 'Graco Table2Table High Chair, Portable, with Bobo Swing, Gray';
    const portable = entry('Portable Gray Rugs');
    expect(searchRecalls([...all, portable], pasted).recalls).toEqual([GRACO]);
  });

  it('are of a kind that names say, not only categories, but not of whatever a text mentions', () => {
    const gate = entry('Acme Safety Gates', undefined, 'blue');
    expect(gate.productTypes.map(({ label }) => label).join()).not.toMatch(/gate/i);
    expect(searchRecalls([...all, gate], 'zzbrand gate').recalls).toEqual([gate]);
    expect(searchRecalls([...all, gate], 'zzbrand blue').recalls).toEqual([]);
  });

  it('are none when no word is a maker or product, and any other word is still offered', () => {
    const rug = entry('Rugs', undefined, 'for the floor');
    const none = { match: 'some', recalls: [], total: 0 };
    expect(searchRecalls(all, 'dockatot')).toMatchObject({ ...none, missing: ['dockatot'] });
    expect(searchRecalls([...all, rug], 'bumbo floor')).toMatchObject({
      ...none,
      missing: ['bumbo'],
      others: [{ word: 'floor', count: 1 }],
    });
  });

  it('do not depend on the filters, which only shorten the list', () => {
    const shown = { recalls: [], total: 1 };
    expect(searchRecalls(all, 'graco', 'fire')).toMatchObject({ match: 'every', ...shown });
    expect(searchRecalls(all, 'graco swing', 'fire')).toMatchObject({
      match: 'some',
      words: 'graco',
      ...shown,
    });
    expect(filterRecalls(all, 'graco swing')).toEqual([]);
  });
});

it('finds a plural ending in -ies by its singular, after what says it as typed', () => {
  const all = ['Tony Helmets', 'Tonies Blocks', 'Acme Cribs'].map(name => entry(name));
  expect(names(filterRecalls(all, 'tonies'))).toEqual(['Tonies Blocks', 'Tony Helmets']);
});

describe('the order of results', () => {
  it('starts with the product itself, not what goes with it', () => {
    const all = ['Crib Mattresses', 'Fans for Cribs', 'Acme Cribs'].map(name => entry(name));
    expect(names(filterRecalls(all, 'crib'))[0]).toBe('Acme Cribs');
    // By its title, where the name is only a brand and model.
    const seats = [entry('Car Seat Toys'), entry('Acme One', 'Acme recalls Acme One car seats')];
    expect(names(filterRecalls(seats, 'car seat'))[0]).toBe('Acme One');
  });

  it('is then its name, the start of a word there, its text, and last only its category', () => {
    const all = [
      entry('Acme Bassinets'),
      entry('Acme Blankets', undefined, 'fits a crib'),
      entry('Criblike Tents'),
      entry('Crib Mattresses'),
      entry('Bobo Cribs (2 pack)'),
      entry('Acme Crib'),
    ];
    const order = [5, 4, 3, 2, 1, 0].map(at => all[at]!);
    // Newest first in each, which is the order of the entries.
    [order[0], order[1]] = [order[1]!, order[0]!];
    const { recalls, named } = searchRecalls(all, 'crib');
    expect(names(recalls)).toEqual(names(order));
    expect(named).toBe(5);
  });

  it('lifts what is for a baby when that was typed', () => {
    const all = [entry('Acme Swing Sets'), entry('Acme Infant Swings')];
    expect(names(filterRecalls(all, 'swing'))[0]).toBe('Acme Swing Sets');
    expect(names(filterRecalls(all, 'baby swing'))[0]).toBe('Acme Infant Swings');
  });
});

describe('other names for products', () => {
  const lists = [...SAME_PRODUCT, ...ALSO_FINDS].map(names => [names[0]!, names] as const);

  // Words for products that no type is named for.
  const UNTYPED = ['diaper', 'footed', 'bed'];
  it.each(lists)('%s is a product, not a brand', (first, names) => {
    expect(UNTYPED.includes(first) || names.some(name => typesOf(name, name).length)).toBe(true);
  });

  it.each(lists)('%s finds recalls by each of its other names', (first, names) => {
    const all = names.map(name => entry(`Acme ${name}`));
    expect(filterRecalls(all, first)).toHaveLength(names.length);
  });

  it.each(SAME_PRODUCT.map(names => [names.join(', '), names] as const))(
    'any of %s finds all of them',
    (_, names) => {
      const all = names.map(name => entry(`Acme ${name}`));
      for (const name of names) expect(filterRecalls(all, name)).toHaveLength(names.length);
    }
  );
});

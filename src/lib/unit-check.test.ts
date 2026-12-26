import { describe, expect, it } from 'vitest';
import { firstContact, unitCheck } from './unit-check';

const check = (description: string | null, more: Partial<Parameters<typeof unitCheck>[0]> = {}) =>
  unitCheck({ description, productIdentifiers: [], soldAt: null, source: 'cpsc', ...more });

describe('unitCheck', () => {
  it('shows every word of the description once', () => {
    const description =
      'This recall involves rockers. They are gray. Model RC-01 is on a label. Any chair without a label is included.';
    const { sentences, rest } = check(description);
    expect(sentences).toEqual([
      'Model RC-01 is on a label.',
      'Any chair without a label is included.',
    ]);
    expect(rest).toBe('This recall involves rockers. They are gray.');
  });

  it.each([
    ['none', 'This recall involves strollers. They were sold in blue.'],
    ['none', 'This recall involves strollers. "Blue Bird" is printed on the frame.'],
    ['none', null],
    ['missing-list', 'Garments with the following item numbers are included on this recall.'],
    ['found', 'The robes were made from May 2022 to June 2023.'],
    ['found', 'Model A123 is included.'],
    ['long', 'Model A123 is included. '.repeat(50)],
  ] as const)('is "%s" for %s', (state, description) => {
    expect(check(description).state).toBe(state);
  });

  it('knows a car seat notice that leaves the models to a report', () => {
    const description = "Please refer to Evenflo's recall report for specific model numbers.";
    expect(check(description, { source: 'nhtsa' }).state).toBe('report');
  });

  it('does not say there is no number when the product has a model', () => {
    const productIdentifiers = [{ name: 'Rocker', model: 'RC-01' }];
    expect(check('This recall involves rockers.', { productIdentifiers }).state).toBe('found');
  });

  // Recalls 26272 and 26302.
  it.each([
    '"Magnetic Sticks" and "Model:20A-13" are printed on the box.',
    '"Magnetism Ball Game" is printed on the front of the game\'s box and "Number 999-9" on the back.',
  ])('does not say there is no number above one: %s', description => {
    expect(check(description).state).toBe('found');
  });

  it('puts a table sent as one long sentence apart', () => {
    const table = `The following models are included: ${Array.from({ length: 70 }, (_, i) => `AB${1000 + i}`).join(' ')}`;
    expect(check(table)).toMatchObject({ sentences: [], lists: [table], state: 'found' });
  });

  it('prints a long notice whole, in its own order', () => {
    const description = `The toys are red. ${'Model A123 is included. '.repeat(50)}They are soft.`;
    expect(check(description)).toMatchObject({ sentences: [], lists: [description], rest: '' });
  });

  it('leaves where it was sold to the details when that is a long list of shops', () => {
    const soldAt = 'Walmart stores nationwide in 2017 for about $100.';
    expect(check(null, { soldAt }).sold).toBe(soldAt);
    expect(check(null, { soldAt: 'Small Toys, of Salem, Oregon; '.repeat(20) }).sold).toBeNull();
    expect(check(null).sold).toBeNull();
  });
});

describe('firstContact', () => {
  it('prefers a phone number', () => {
    expect(firstContact('Email a@b.com or call 800-555-0142.')).toMatchObject({ type: 'phone' });
    expect(firstContact(null, 'Email a@b.com.')).toMatchObject({ type: 'email' });
    expect(firstContact(null)).toBeUndefined();
  });
});

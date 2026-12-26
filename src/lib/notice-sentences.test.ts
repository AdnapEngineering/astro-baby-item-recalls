import { describe, expect, it } from 'vitest';
import judged from '../../scripts/fixtures/judged-notices.json';
import {
  codes,
  markCodes,
  markKeys,
  missingList,
  sentenceUses,
  splitSentences,
  splitWhole,
} from './notice-sentences';

// Every sentence here is from a real notice.
describe('splitSentences', () => {
  it.each([
    [
      'abbreviations',
      'Made by Clek, Inc. (Clek) in the U.S. and Canada. The cups hold 8 oz. and 12 oz. each.',
      2,
    ],
    [
      'inch marks',
      'The bicycle is 105" in length and 28" wide. "Urban Arrow" is imprinted on the cargo box.',
      2,
    ],
    [
      'a full stop inside a quotation',
      'The side seam label states: "Fabric:100% Polyester, Washing Instructions. Wash by hand, and Made in China." It is white.',
      2,
    ],
    [
      'a model number',
      'This recall involves the Nova Series 5-Drawer Chest, Model B1428-10., manufactured from August 2009.',
      1,
    ],
    [
      'a stray quotation mark',
      'They weigh 102 pounds. SKU: AJ-DJ502571_1" is printed on the box.',
      2,
    ],
    ['a missing space', 'They have two pockets.The pajamas are red.', 2],
  ])('survives %s', (_, text, count) => {
    expect(splitSentences(text)).toHaveLength(count);
  });

  it('keeps every word, in order', () => {
    for (const { description } of judged)
      expect(splitSentences(description).join(' ')).toBe(description.replace(/\s+/g, ' ').trim());
  });
});

describe('sentenceUses', () => {
  it.each([
    'Only strollers without a QC2020 sticker are included in this recall.',
    'Any chair without a product label is included.',
    'The youth ATVs do not have any distinguishing labels.',
    'The recalled spoons and forks are distinct from the other Herobility spoons and forks sold in the U.S.',
    'Affected units will have one arrow pointing to the number 25.',
    'Consumers can continue to use the other items contained in the Sloosh water toys package.',
    'This recall covers bunk beds with a ladder that extends fully to the floor and a lower bed.',
  ])('takes a limit: %s', sentence => {
    expect(sentenceUses(sentence)).toContain('limit');
  });

  it.each([
    'They measure about 23 inches long by 22 inches wide and 7 inches high.',
    'The dressers were sold in black, white, gray, and mixed colors.',
    'As such, these child seats fail to comply with the requirements of Federal Motor Vehicle Safety Standard number 213, "Child Restraint Systems."',
  ])('leaves a description: %s', sentence => {
    expect(sentenceUses(sentence)).toEqual([]);
  });

  // The judge read each notice and noted the sentences that help to compare a unit with it, and
  // which of those narrow or widen the recall. A missed one only sits lower on the page, but these
  // counts may not grow: a new word in the rules must not cost more than it finds.
  it('agrees with a person on 180 notices', () => {
    const missed: string[] = [];
    const missedLimits: string[] = [];
    const extra: string[] = [];
    for (const { slug, description, identifies, limits } of judged) {
      const picked = splitSentences(description).filter(sentence => sentenceUses(sentence).length);
      const not = (list: string[]) => (sentence: string) => !list.includes(sentence);
      missed.push(...identifies.filter(not(picked)).map(sentence => `${slug}: ${sentence}`));
      missedLimits.push(...limits.filter(not(picked)).map(sentence => `${slug}: ${sentence}`));
      extra.push(...picked.filter(not(identifies)).map(sentence => `${slug}: ${sentence}`));
    }
    expect(judged).toHaveLength(180);
    expect(missedLimits).toEqual([]);
    expect(missed.length, missed.join('\n')).toBeLessThanOrEqual(3);
    expect(extra.length, extra.join('\n')).toBeLessThanOrEqual(30);
  });
});

describe('codes', () => {
  it('tells codes from sizes, ages and dates', () => {
    expect(codes('Model SH20.006D, DPCI 234-17-8556 and lot 25138')).toEqual([
      'SH20.006D',
      '234-17-8556',
      '25138',
    ]);
    expect(
      codes('16-inch wheels, 12-18 months, 100%, 3-in-1, 110cc, 6-PCS, 2T, CR2032, 2019, 2023-10')
    ).toEqual([]);
    expect(codes('Call Baby Trend at 1-800-328-7363.')).toEqual([]);
  });
});

describe('markCodes', () => {
  const marked = (sentence: string) =>
    markCodes(sentence).flatMap(({ text, isNumber }) => (isNumber ? [text] : []));

  it.each([
    [
      'the number, without its full stop',
      'This recall involves Graco Table2Table™ 6-in-1 highchairs with model number 1969721.',
      ['1969721'],
    ],
    [
      'no names',
      'This recall involves Evenflo Revolve180 seats and Step2 slides, lot Kx012.',
      ['Kx012'],
    ],
    [
      'up to four, each time they appear',
      'Lots A10-8, A10-9, B20-1 and B20-2 are included: A10-8 is blue.',
      ['A10-8', 'A10-9', 'B20-1', 'B20-2', 'A10-8'],
    ],
    [
      'none of many',
      'UPC code 091021978485, 091021883703, 091021460256, 091021761773 or 091021079779',
      [],
    ],
    [
      'no ZIP code or street number',
      'A label with Model TJ75B12A, Baby Trend, Inc. 13048 Valley Blvd, Fontana, CA 92335, is on the frame.',
      ['TJ75B12A'],
    ],
    ['an RN, which is not a ZIP code', 'It says "Made in China", RN 15741.', ['15741']],
    [
      'nothing in a sentence that leaves units out',
      'Only strollers without a QC2020 sticker are included in this recall.',
      [],
    ],
    [
      'nothing in a sentence that leaves units out',
      'Model AC-124 is not included in the recall.',
      [],
    ],
  ])('marks %s: %s', (_, sentence, expected) => {
    expect(marked(sentence)).toEqual(expected);
  });

  it('keeps the sentence word for word', () => {
    for (const { description } of judged)
      expect(
        markCodes(description)
          .map(({ text }) => text)
          .join('')
      ).toBe(description);
  });
});

describe('markKeys', () => {
  const paragraph = (...sentences: string[]) =>
    markKeys(sentences)
      .map(({ text, isKey }) => (isKey ? `[${text}]` : text))
      .join('');

  it('is the sentences as one paragraph, word for word, with the numbers marked', () => {
    expect(
      paragraph('They are blue.', 'The model number is 1969721.', 'Made between May 2020 and 2021.')
    ).toBe('They are blue. The model number is [1969721]. Made between May 2020 and 2021.');
  });

  it.each([
    [
      'the first dates made',
      [
        'Strollers manufactured between July 2020 and December 2021.',
        'Not those made in May 2022.',
      ],
      'Strollers manufactured between [July 2020] and [December 2021]. Not those made in May 2022.',
    ],
    [
      'dates written as numbers or with a day',
      ['It was made from 12/15/2018 to April 30, 2019.'],
      'It was made from [12/15/2018] to [April 30, 2019].',
    ],
    [
      'a range that names the year once',
      ['Beds manufactured between May and September 2018.'],
      'Beds manufactured between [May and September 2018].',
    ],
    [
      'dates in capitals',
      ['"MANUFACTURING DATE: JUNE 20, 2023" is printed on the bag.'],
      '"MANUFACTURING DATE: [JUNE 20, 2023]" is printed on the bag.',
    ],
    [
      'no date of something else',
      ['They were given out in the August 2019 recall.', 'Sold in May 2020.'],
      'They were given out in the August 2019 recall. Sold in May 2020.',
    ],
    [
      'no date in a sentence that leaves units out',
      ['Units manufactured after May 2020 are not included.'],
      'Units manufactured after May 2020 are not included.',
    ],
    [
      'nothing among many dates',
      ['Made in May 2020, June 2020, July 2020, May 2021 or June 2021.'],
      'Made in May 2020, June 2020, July 2020, May 2021 or June 2021.',
    ],
  ])('without a number, marks %s', (_, sentences, expected) => {
    expect(paragraph(...sentences)).toBe(expected);
  });
});

describe('splitWhole', () => {
  it('sets apart what a line should not break, and changes nothing else', () => {
    const text = 'Made July 2020 to April 30, 2021: the 6-in-1 highchair of 2019.';
    const parts = splitWhole(text);
    expect(parts.filter(({ isWhole }) => isWhole).map(part => part.text)).toEqual([
      'July 2020',
      'April 30, 2021',
      '6-in-1',
    ]);
    expect(parts.map(part => part.text).join('')).toBe(text);
  });
});

describe('missingList', () => {
  it('notices a list that did not come with the notice', () => {
    expect(
      missingList(['The following model numbers and date codes are included in the recall:'])
    ).toBe(true);
    expect(missingList(['The following model numbers are included: A10-8 and B20-9.'])).toBe(false);
  });
});

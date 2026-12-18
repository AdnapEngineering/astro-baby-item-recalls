import { describe, expect, it } from 'vitest';
import { mentionsFood } from './food';

describe('mentionsFood', () => {
  it.each([
    'formula',
    'Baby Food',
    'apple puree',
    'food pouches',
    'rice cereal',
    'Similac 360',
    'ByHeart',
    'Beech-Nut',
    'Earth’s Best',
  ])('recognises %j', query => {
    expect(mentionsFood(query)).toBe(true);
  });

  it.each(['', 'crib', 'high chair', 'baby bottle', 'snack cup', 'Formulary', 'footed pajamas'])(
    'ignores %j',
    query => {
      expect(mentionsFood(query)).toBe(false);
    }
  );
});

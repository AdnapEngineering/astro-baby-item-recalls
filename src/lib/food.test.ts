import { describe, expect, it } from 'vitest';
import { fdaKind, mentionsFood } from './food';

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
    'babyfood',
    'applesauce',
    'infant milk',
    'baby snacks',
    'teething crackers',
    'yogurt melts',
    'WanaBana',
    'EleCare',
    'Little Spoon',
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

describe('fdaKind', () => {
  it.each([
    'medicine',
    'Vitamin D drops',
    'gripe water',
    'teething gel',
    'baby sunscreen',
    'diaper rash cream',
    'baby oil',
    'baby wipes',
    'breast pump',
    'breastpump',
  ])('takes %j for something the FDA handles', query => {
    expect(fdaKind(query)).toBe('health');
  });

  it('says food where a search is for food', () => {
    expect(fdaKind('formula with vitamins')).toBe('food');
  });

  it.each(['', 'crib', 'bath seat', 'oil lamp', 'cream dress', 'rain drops', 'wash cloth'])(
    'ignores %j',
    query => {
      expect(fdaKind(query)).toBeNull();
    }
  );
});

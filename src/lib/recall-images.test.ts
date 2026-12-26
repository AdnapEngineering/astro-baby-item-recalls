import { describe, expect, it } from 'vitest';
import { labelPhoto } from './recall-images';

const photos = (...captions: (string | null)[]) => captions.map(caption => ({ caption }));

// Captions as CPSC wrote them.
describe('labelPhoto', () => {
  it.each([
    'Label on back of the booster seat',
    'Hangtag on Recalled Baby Blanket',
    'Recalled Youth Sweatshirt Neck Tag',
    'Serial Number sticker located on front left side of the deck',
  ])('finds the label: %s', caption => {
    expect(labelPhoto(photos('Recalled product', null, caption))).toEqual({
      index: 2,
      shows: 'label',
    });
  });

  it('takes a photo of the number when none shows a label', () => {
    expect(labelPhoto(photos('Recalled ATV', 'Location of model number', 'Side view'))).toEqual({
      index: 1,
      shows: 'number',
    });
    expect(labelPhoto(photos('Recalled crib', 'Location of model number', 'Label'))).toEqual({
      index: 2,
      shows: 'label',
    });
  });

  it('passes over the first photo, which only shows the product', () => {
    expect(
      labelPhoto(photos('Recalled Baby Jumper (Model Number jumper-01)', 'Side view'))
    ).toBeUndefined();
    expect(labelPhoto([])).toBeUndefined();
  });

  it('does not take a dresser with a vintage look, or stage lights, for a tag', () => {
    expect(labelPhoto(photos('Front', 'Recalled Vintage dresser', 'Stage lights'))).toBeUndefined();
  });
});

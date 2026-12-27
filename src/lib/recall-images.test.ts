import { describe, expect, it } from 'vitest';
import { assembleRecallDetails } from './recall-details';
import { labelPhoto, recallImages } from './recall-images';
import { recallRow } from './test-recalls';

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

describe('recallImages', () => {
  it('returns every stored image, hero first', () => {
    const images = [
      { url: 'https://example.com/front.jpg', caption: 'Front' },
      { url: 'https://example.com/label.jpg', caption: null },
    ];
    expect(
      recallImages(recallRow(1, { images, imageUrl: images[0].url, imageCaption: 'Front' }))
    ).toEqual(images);
  });

  it('falls back to the hero image on a row ingested before images were stored', () => {
    expect(
      recallImages(recallRow(1, { imageUrl: 'https://example.com/a.jpg', imageCaption: 'A' }))
    ).toEqual([{ url: 'https://example.com/a.jpg', caption: 'A' }]);
  });

  it('links cpsc.gov photos to www.cpsc.gov, which the bare host only redirects to', () => {
    const row = recallRow(1, {
      imageUrl: 'https://cpsc.gov/s3fs-public/a.jpg?VersionId=x',
      images: [
        { url: 'https://cpsc.gov/s3fs-public/a.jpg?VersionId=x', caption: null },
        { url: 'https://www.cpsc.gov/s3fs-public/b.jpg', caption: null },
      ],
    });
    expect(recallImages(row).map(image => image.url)).toEqual([
      'https://www.cpsc.gov/s3fs-public/a.jpg?VersionId=x',
      'https://www.cpsc.gov/s3fs-public/b.jpg',
    ]);
    // The list row's thumbnail is looked up by this URL, so it has to match the one above.
    expect(assembleRecallDetails([row], [], [])[0]!.imageUrl).toBe(recallImages(row)[0]!.url);
  });

  it('returns nothing for a recall with no image at all', () => {
    expect(recallImages(recallRow(1))).toEqual([]);
  });
});

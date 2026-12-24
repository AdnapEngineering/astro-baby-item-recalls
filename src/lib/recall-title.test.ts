import { describe, expect, it } from 'vitest';
import { recallTitle, splitTitle } from './recall-title';

const link = (words: string) => `https://www.cpsc.gov/Recalls/2026/${words}`;

// Titles and links as CPSC sent them on 2026-12-22.
describe('recallTitle', () => {
  it.each([
    [
      "another recall's product",
      'Joolz Recalls Aer2 Car Seat Adapters for Strollers Due to Risk of Serious Injury or Death from Suffocation and Fall Hazards; Violates Mandatory Standard for Infant Sleep Products',
      'CooCooBaby-Baby-Loungers-Recalled-Due-to-Risk-of-Serious-Injury-or-Death-from-Suffocation-and-Fall-Hazards-Violates-Mandatory-Standard-for-Infant-Sleep-Products',
      'CooCooBaby Baby Loungers Recalled Due to Risk of Serious Injury or Death from Suffocation and Fall Hazards Violates Mandatory Standard for Infant Sleep Products',
    ],
    [
      "another recall's title run into the front of its own",
      'F&F Fine Wines Recalls Kirkland Signature Valdobbiadene Prosecco Entrapment or Suffocation; Violates Mandatory Standards for Mattresses; Sold on Amazon by Mengna Criblike Mattresses Recalled Due to Risk of Serious Injury or Death from Entrapment',
      'Criblike-Mattresses-Recalled-Due-to-Risk-of-Serious-Injury-or-Death-from-Entrapment-or-Suffocation-Violates-Mandatory-Standards-for-Mattresses-Sold-on-Amazon-by-Mengna',
      'Criblike Mattresses Recalled Due to Risk of Serious Injury or Death from Entrapment or Suffocation Violates Mandatory Standards for Mattresses Sold on Amazon by Mengna',
    ],
    [
      "its own product with another recall's hazard",
      'BBWOO Baby Loungers Recalled Due to Risk of Serious Injury or Death from Head Injury; Violates Mandatory Standard for Bicycle Helmets',
      'BBWOO-Baby-Loungers-Recalled-Due-to-Risk-of-Serious-Injury-or-Death-from-Entrapment-and-Fall-Hazards-Violate-Mandatory-Standard-for-Infant-Sleep-Products-Sold-on-Amazon-by-LSY-Direct',
      'BBWOO Baby Loungers Recalled Due to Risk of Serious Injury or Death from Entrapment and Fall Hazards Violate Mandatory Standard for Infant Sleep Products Sold on Amazon by LSY Direct',
    ],
  ])('takes the words of the link when the title has %s', (_, title, path, expected) => {
    expect(recallTitle({ title, url: link(path) })).toBe(expected);
  });

  it("puts back the apostrophe a link drops from children's", () => {
    const title =
      "Arctic Zone Titan Pro Coolers Recalled Due to Risk of Serious Injury or Death from Burn Hazard; Violates Mandatory Flammability Standards for Children's Sleepwear";
    const url = link(
      'The-Black-Sheep-Fam-Recalls-Childrens-Pajamas-Due-to-Risk-of-Serious-Injury-or-Death-from-Burn-Hazard-Violates-Mandatory-Flammability-Standards-for-Childrens-Sleepwear'
    );
    expect(recallTitle({ title, url })).toMatch(
      /^The Black Sheep Fam Recalls Children's Pajamas .* for Children's Sleepwear$/
    );
  });

  it.each([
    [
      'initials',
      'E&E Recalls Bedroom Dressers Due to Tip-Over and Entrapment Hazards',
      'E-E-Recalls-Bedroom-Dressers-Due-to-Tip-Over-and-Entrapment-Hazards',
    ],
    [
      'accents, which a link drops',
      'LÍLLÉbaby Recalls Baby Carriers Due to Fall Hazard (Recall Alert)',
      'LLLbaby-Recalls-Baby-Carriers-Due-to-Fall-Hazard-Recall-Alert',
    ],
    [
      'more to say than the link',
      'Sivan Dressers Recalled Due to Risk of Serious Injury or Death from Tip-Over and Entrapment Hazards; Multiple Violations of Federal Regulations for Clothing Storage Units; Sold on Wayfair.com by Anji Guyou Furniture',
      'Sivan-Dressers-Recalled-Due-to-Risk-of-Serious-Injury-or-Death-from-Tip-Over-and-Entrapment-Hazards',
    ],
    [
      'less to say than the link',
      "Sant and Abel Recalls Children's Pajamas Due to Burn Hazards",
      'Sant-and-Abel-Recalls-Childrens-Pajamas-Due-to-Burn-Hazard-Violation-of-Federal-Regulations-for-Childrens-Sleepwear',
    ],
    ['too few words to judge', 'Thule Recalls Strollers Due to Injury Hazard', 'Bugaboo-Strollers'],
  ])('keeps a title that has %s', (_, title, path) => {
    expect(recallTitle({ title, url: link(path) })).toBe(title);
  });

  it.each([
    null,
    'https://www.cpsc.gov/Recalls',
    'https://www.nhtsa.gov/recalls?nhtsaId=24C001',
    'https://www.cpsc.gov/Recalls/2026/%E0%A4%A',
  ])('keeps the title when the link has no words to compare: %s', url => {
    expect(recallTitle({ title: 'Acme recalls infant cribs', url })).toBe(
      'Acme recalls infant cribs'
    );
  });
});

describe('splitTitle', () => {
  it.each([
    [
      'Zeno Recalls Infant Walkers Due to Fall and Entrapment Hazards (Recall Alert)',
      'Zeno Recalls Infant Walkers',
      'Due to Fall and Entrapment Hazards (Recall Alert)',
    ],
    [
      'Epoch Everlasting Play Recalls All Calico Critters Animal Figures and Sets Sold with Bottle and Pacifier Accessories, More than 3.2 Million, Due to Choking Hazard; Two Deaths Reported',
      'Epoch Everlasting Play Recalls All Calico Critters Animal Figures and Sets Sold with Bottle and Pacifier Accessories, More than 3.2 Million',
      'Due to Choking Hazard; Two Deaths Reported',
    ],
    [
      'Zinus Recalls Bunk Beds Due Fall and Injury Hazards (Recall Alert)',
      'Zinus Recalls Bunk Beds',
      'Due Fall and Injury Hazards (Recall Alert)',
    ],
    [
      'Graco Recalls Little Lounger Rocking Seats to Prevent Risk of Suffocation',
      'Graco Recalls Little Lounger Rocking Seats',
      'to Prevent Risk of Suffocation',
    ],
    [
      'Peloton Recalls Tread+ Treadmills After One Child Died and More than 70 Incidents Reported',
      'Peloton Recalls Tread+ Treadmills',
      'After One Child Died and More than 70 Incidents Reported',
    ],
  ])('splits %s', (title, product, reason) => {
    expect(splitTitle(title)).toEqual({ product, reason });
  });

  it.each([
    'Evenflo Company, Inc. recalls 20 models of car seats',
    'Kids2 Reannounces Recall of 694,000 Rocking Sleepers; Four Additional Deaths After Recall',
    'Recalled Products Sold by T.J. Maxx, Marshalls and HomeGoods After Recalls Were Announced',
  ])('keeps a title that gives no reason whole: %s', title => {
    expect(splitTitle(title)).toEqual({ product: title, reason: '' });
  });
});

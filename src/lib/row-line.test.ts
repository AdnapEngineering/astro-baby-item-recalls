import { describe, expect, it } from 'vitest';
import { rowLine } from './row-line';

describe('rowLine', () => {
  it.each([
    [
      'stops before the hazard, which the row has as a label',
      'Right Way Light Recalls Funride Youth All-Terrain Vehicles (ATVs) Due to Risk of Serious Injury or Death from Crash Hazard; Violate Mandatory Standard for ATVs',
      'Funride Youth All-Terrain Vehicles (ATVs)',
      'Right Way Light Recalls Funride Youth All-Terrain Vehicles (ATVs)',
    ],
    [
      'keeps who sold it, from after the hazard',
      'Convertible High Chairs Recalled Due to Risk of Serious Injury or Death from Fall and Entrapment Hazards; Violate Mandatory Standard for High Chairs; Sold on Amazon by Rotinyard',
      'Baby High Chairs (convertible)',
      'Convertible High Chairs Recalled; Sold on Amazon by Rotinyard',
    ],
    [
      'keeps a death, and leaves out a hazard that comes second',
      'Dream On Me Recalls Bassinets Due to Violation of the Federal Standard; Fall and Suffocation Hazards; One Death Reported',
      'Karley Bassinet',
      'Dream On Me Recalls Bassinets; One Death Reported',
    ],
    [
      'keeps a title without a hazard whole',
      "Graco Children's Products, Inc. recalls Graco Snugride Turn & Slide car seats",
      'Graco Snugride Turn & Slide',
      "Graco Children's Products, Inc. recalls Graco Snugride Turn & Slide car seats",
    ],
    [
      'is empty when the heading says it all',
      'NIOIIKIT Recalls Rocking Chairs Due to Risk of Serious Injury or Death from Fall Hazard',
      'NIOIIKIT Rocking Chairs',
      '',
    ],
    [
      'is empty when the title is the heading',
      'Bobo recalls stroller and bassinet sets due to fall hazard',
      '',
      '',
    ],
  ])('%s', (_, title, heading, expected) => {
    expect(rowLine(title, heading)).toBe(expected);
  });
});

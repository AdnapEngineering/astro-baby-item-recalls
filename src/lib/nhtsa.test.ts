import { describe, expect, it } from 'vitest';
import {
  groupNhtsaCampaigns,
  NHTSA_FIELD_COUNT,
  NhtsaFormatError,
  nhtsaRecallId,
  nhtsaRecallUrl,
  nhtsaRemedyOptions,
  nhtsaTimestamp,
  parseNhtsaLine,
  recentNhtsaRecalls,
  titleCaseName,
  type NhtsaRow,
} from './nhtsa';
import { hazardTag, productTypes } from './recalls';

/** A flat-file line with the given 1-based RCL.txt fields set and the rest empty. */
function nhtsaLine(fields: Record<number, string>, count = NHTSA_FIELD_COUNT): string {
  return Array.from({ length: count }, (_, i) => fields[i + 1] ?? '').join('\t');
}

// Fields from campaign 24C001000, a Britax car seat recall in the real file.
const britax = {
  2: '24C001000',
  3: 'BRITAX',
  4: 'ONE4LIFE SLIM',
  5: '9999',
  7: 'CHILD SEAT',
  8: 'Britax Child Safety, Inc.',
  9: '-',
  10: '-',
  11: 'C',
  12: '1286',
  15: 'Britax Child Safety, Inc.',
  16: '20241119',
  20: 'Britax is recalling certain One4Life Slim ClickTight All-in-One car seats with model numbers E1D197A and E1D197B.',
  21: 'An incorrect label and user guide may result in an improperly installed child seat, increasing the risk of injury in a crash.',
  22: 'Britax will mail owners new labels, free of charge.',
};

function row(overrides: Partial<NhtsaRow> = {}): NhtsaRow {
  return { ...parseNhtsaLine(nhtsaLine(britax))!, ...overrides };
}

describe('parseNhtsaLine', () => {
  it('reads the fields of a child-seat row, ignoring a trailing carriage return', () => {
    expect(parseNhtsaLine(`${nhtsaLine(britax)}\r`)).toMatchObject({
      campaign: '24C001000',
      make: 'BRITAX',
      model: 'ONE4LIFE SLIM',
      unitsAffected: '1286',
      reportReceived: '20241119',
      correctiveAction: 'Britax will mail owners new labels, free of charge.',
    });
  });

  it('skips vehicle, equipment and tire rows without checking their shape', () => {
    for (const type of ['V', 'E', 'T']) {
      expect(parseNhtsaLine(nhtsaLine({ ...britax, 11: type }, 5))).toBeNull();
    }
  });

  it('fails on a child-seat row with a different number of fields', () => {
    expect(() => parseNhtsaLine(nhtsaLine(britax, NHTSA_FIELD_COUNT + 1))).toThrow(
      NhtsaFormatError
    );
  });

  it('fails on an unexpected campaign number or report date', () => {
    expect(() => parseNhtsaLine(nhtsaLine({ ...britax, 2: '24V001000' }))).toThrow(
      /campaign number/
    );
    expect(() => parseNhtsaLine(nhtsaLine({ ...britax, 16: '2024-11-19' }))).toThrow(/report date/);
  });
});

describe('campaign identity', () => {
  it('maps campaigns to IDs far above CPSC RecallIDs, without collisions', () => {
    expect(nhtsaRecallId('24C001000')).toBe(1_024_001_000);
    expect(nhtsaRecallId('10C012000')).toBe(1_010_012_000);
    expect(nhtsaRecallId('24C001000')).not.toBe(nhtsaRecallId('24C002000'));
  });

  it('links to the campaign on nhtsa.gov by its six-character ID', () => {
    expect(nhtsaRecallUrl('24C001000')).toBe('https://www.nhtsa.gov/recalls?nhtsaId=24C001');
  });

  it('converts report dates to the stored timestamp form', () => {
    expect(nhtsaTimestamp('20241119')).toBe('2024-11-19T00:00:00');
    expect(nhtsaTimestamp('-')).toBeNull();
  });
});

describe('titleCaseName', () => {
  it('title-cases capitals, keeping initials and possessives readable', () => {
    expect(titleCaseName('SAFETY 1ST  BOOST & GO')).toBe('Safety 1st Boost & Go');
    expect(titleCaseName('MODES NEST W/SNUGRIDE TURN&SLIDE')).toBe(
      'Modes Nest W/Snugride Turn&Slide'
    );
    expect(titleCaseName("GB CHILDREN'S PRODUCTS")).toBe("GB Children's Products");
  });
});

describe('nhtsaRemedyOptions', () => {
  // Wording from corrective-action summaries in the real file.
  it.each([
    ['Britax will mail owners new labels, free of charge.', ['Repair']],
    ['Evenflo will provide a remedy kit, free of charge.', ['Repair']],
    ['Britax will provide a replacement chest clip marked "PC", free of charge.', ['Repair']],
    ['WAYB will replace the headrest component with a new, redesigned headrest.', ['Repair']],
    ['Baby Jogger will provide a free replacement infant car seat.', ['Replace']],
    ['4moms will replace the infant carrier portion, free of charge.', ['Replace']],
    ['Kiddy will reimburse owners the full purchase price of the car seat.', ['Refund']],
    ['No remedy has been established at this time.', []],
  ])('%s', (text, expected) => {
    expect(nhtsaRemedyOptions(text)).toEqual(expected);
  });
});

describe('groupNhtsaCampaigns', () => {
  it('turns a campaign into a CPSC-shaped recall', () => {
    const [recall] = groupNhtsaCampaigns([row(), row()]);
    expect(recall).toEqual({
      RecallID: 1_024_001_000,
      RecallNumber: '24C001000',
      Title: 'Britax Child Safety, Inc. recalls Britax One4life Slim car seats',
      Description: britax[20],
      RecallDate: '2024-11-19T00:00:00',
      URL: 'https://www.nhtsa.gov/recalls?nhtsaId=24C001',
      Products: [{ Name: 'Britax One4life Slim', NumberOfUnits: '1,286' }],
      Manufacturers: [{ Name: 'Britax Child Safety, Inc.' }],
      Hazards: [{ Name: britax[21] }],
      Remedies: [{ Name: britax[22] }],
      RemedyOptions: [{ Option: 'Repair' }],
    });
  });

  it('lands on the car seat product page and the crash hazard page', () => {
    const [recall] = groupNhtsaCampaigns([row()]);
    expect(
      productTypes({
        title: recall!.Title,
        productNames: recall!.Products!.map(p => p.Name ?? null),
        description: recall!.Description ?? null,
      })
    ).toEqual(['car-seat']);
    expect(hazardTag(recall!.Hazards![0]!.Name!)).toBe('crash');
  });

  it('groups rows by campaign and lists each make and model once', () => {
    const recalls = groupNhtsaCampaigns([
      row({ make: 'SAFETY 1ST', model: 'BOOST & GO' }),
      row({ make: 'SAFETY 1ST', model: 'BOOST & GO' }),
      row({ make: 'DISNEY BABY', model: 'MAGICSQUAD' }),
      row({ make: 'SAFETY 1ST', model: 'COMFORT RIDE' }),
      row({ campaign: '25C001000', reportReceived: '20250110' }),
    ]);
    expect(recalls.map(r => r.RecallNumber)).toEqual(['24C001000', '25C001000']);
    expect(recalls[0]!.Products!.map(p => p.Name)).toEqual([
      'Safety 1st Boost & Go',
      'Disney Baby Magicsquad',
      'Safety 1st Comfort Ride',
    ]);
    // Past two models the title gives a count; the page lists them all.
    expect(recalls[0]!.Title).toBe('Britax Child Safety, Inc. recalls 3 models of car seats');
  });

  it('names up to two models in the title', () => {
    const [recall] = groupNhtsaCampaigns([
      row({ make: 'GRACO', model: 'SNUGRIDE' }),
      row({ make: 'GRACO', model: 'MODES NEST' }),
    ]);
    expect(recall!.Title).toBe(
      'Britax Child Safety, Inc. recalls Graco Snugride and Graco Modes Nest car seats'
    );
  });

  it('adds the manufacturing dates to the description when both are known', () => {
    const [recall] = groupNhtsaCampaigns([
      row({ beginManufacture: '20250317', endManufacture: '20250501' }),
    ]);
    expect(recall!.Description).toBe(`${britax[20]} Made between March 17, 2025 and May 1, 2025.`);
  });

  it('leaves out manufacturing dates that are out of order', () => {
    const [recall] = groupNhtsaCampaigns([
      row({ beginManufacture: '20260820', endManufacture: '20201113' }),
    ]);
    expect(recall!.Description).toBe(britax[20]);
  });

  it('leaves out unit counts and summaries NHTSA did not supply', () => {
    const [recall] = groupNhtsaCampaigns([
      row({ unitsAffected: '', consequence: '', correctiveAction: '', defect: '' }),
    ]);
    expect(recall).toMatchObject({
      Description: undefined,
      Products: [{ Name: 'Britax One4life Slim', NumberOfUnits: undefined }],
      Hazards: [],
      Remedies: [],
      RemedyOptions: [],
    });
  });

  it('falls back to the filing manufacturer when the recalled maker is blank', () => {
    const [recall] = groupNhtsaCampaigns([
      row({ recalledManufacturer: '', manufacturer: 'Dorel Juvenile Group' }),
    ]);
    expect(recall!.Title).toMatch(/^Dorel Juvenile Group recalls/);
    expect(recall!.Manufacturers).toEqual([{ Name: 'Dorel Juvenile Group' }]);
  });
});

describe('recentNhtsaRecalls', () => {
  it('keeps recalls from 2021 on and drops 2020 and earlier', () => {
    const dated = (RecallDate: string) => ({ RecallDate });
    expect(
      recentNhtsaRecalls([
        dated('2019-06-01T00:00:00'),
        dated('2020-12-31T00:00:00'),
        dated('2021-01-01T00:00:00'),
        dated('2025-03-14T00:00:00'),
      ]).map(item => item.RecallDate)
    ).toEqual(['2021-01-01T00:00:00', '2025-03-14T00:00:00']);
  });
});

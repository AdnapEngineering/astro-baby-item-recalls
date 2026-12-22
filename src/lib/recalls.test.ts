import { describe, expect, it } from 'vitest';
import {
  buildApiUrl,
  clipWindow,
  CPSC_MIN_RECALL_DATE,
  CpscUnavailableError,
  HAZARD_TAGS,
  hazardLabel,
  hazardMentionsChildren,
  hazardTag,
  hazardTags,
  isChildProduct,
  parseRecallResponse,
  PRODUCT_GROUPS,
  PRODUCT_TYPES,
  productTypeLabel,
  productTypes,
  RecallSchemaError,
  recallWindow,
  refreshWindow,
  splitWindow,
  type RecallItem,
} from './recalls';

function recall(overrides: Partial<RecallItem> = {}): RecallItem {
  return { RecallID: 1, Title: 'Recall', RecallDate: '2026-07-30T00:00:00', ...overrides };
}

describe('hazardTag', () => {
  it.each([
    ['Infants can suffocate: suffocation hazard', 'suffocation'],
    ['The dresser can tip over, posing an entrapment hazard', 'tip-over'],
    ['The crib slats can cause entrapment', 'entrapment'],
    ['Small parts can detach, posing a choking hazard', 'choking'],
    ['The high chair can collapse', 'fall'],
    ['The charger can overheat, posing a burn hazard', 'fire'],
    ['Risk of drowning in the bath seat', 'drowning'],
    ['The cubes can liberate loose high-powered magnets, posing an ingestion hazard', 'magnet'],
    ['The drawstrings can cause death or serious injury from strangulation', 'strangulation'],
    ['The zipper contains levels of lead that exceed the federal lead paint ban', 'chemical'],
    ['The coin purses contain higher phthalate concentration levels', 'chemical'],
    ['The wipes contain lidocaine, which must be in child-resistant packaging', 'poisoning'],
    ['The helmets can fail to protect the user in the event of a crash', 'crash'],
    ['The dive sticks exceed the compress limit, posing an impalement hazard', 'laceration'],
    ['The containers lack flame mitigation devices', 'fire'],
    ['The front wheel can detach, posing fall and injury hazards to children', 'fall'],
    ['The window can open, posing fall and serious injury hazards', 'fall'],
    ['The frame can crack, posing a fall risk to children in the stroller', 'fall'],
    ["A child's head can become entrapped at the neck", 'entrapment'],
    [
      'A child can unzip and enter the blanket, posing a risk of death by asphyxiation',
      'suffocation',
    ],
    [
      'Infant fatalities have occurred in the sleepers, after the infants rolled from their back to their stomach',
      'suffocation',
    ],
    ['The necklaces have high levels of cadmium', 'chemical'],
  ])('tags %j as %s', (text, tag) => {
    expect(hazardTag(text)).toBe(tag);
  });

  it('prefers battery over choking for button-cell ingestion', () => {
    expect(
      hazardTag('The button cell battery can be accessed and swallowed, posing a choking hazard')
    ).toBe('battery');
  });

  it('prefers tip-over over fall for dresser recalls', () => {
    expect(hazardTag('The dresser is unstable and can tip over, posing a fall hazard')).toBe(
      'tip-over'
    );
  });

  it('prefers magnet over choking for high-powered magnets', () => {
    expect(
      hazardTag('The high-powered magnets fit within the small parts cylinder, posing a hazard')
    ).toBe('magnet');
  });

  it('leaves a magnet that is only a choking-size part under choking', () => {
    expect(hazardTag("The cooler's latch magnet can detach, posing a choking hazard")).toBe(
      'choking'
    );
  });

  it('files lead poisoning under chemical exposure, not poisoning', () => {
    expect(hazardTag('The cup has high lead content, posing a lead poisoning hazard')).toBe(
      'chemical'
    );
  });

  it('does not read the verb "lead" as the metal', () => {
    expect(hazardTag('The strap can detach, which can lead to serious injury')).toBeNull();
  });

  it('returns null when no pattern matches', () => {
    expect(hazardTag('The poles can shed fibers, posing a risk of skin irritation')).toBeNull();
  });
});

describe('hazardTags', () => {
  it.each([
    [
      'Baby Loungers Recalled Due to Risk of Serious Injury or Death from Suffocation, Entrapment and Fall Hazards',
      ['The opening can entrap a child: entrapment hazard'],
      ['entrapment', 'suffocation', 'fall'],
    ],
    // CPSC's paragraph on bath seats says they are unstable; the danger is in the title.
    [
      'Acme Recalls Infant Bath Seats Due to Drowning Hazard',
      ['The bath seats are unstable and can tip over while in use'],
      ['tip-over', 'drowning'],
    ],
    ['Acme Recalls Inclined Sleepers to Prevent Risk of Suffocation', [], ['suffocation']],
    [
      'Acme Recalls Youth ATVs Due to Laceration and Collision Hazards',
      [],
      ['laceration', 'crash'],
    ],
    // One category from two paragraphs and the title is listed once.
    ['Acme Recalls Heaters Due to Fire Hazard', ['Can overheat', 'Can burn'], ['fire']],
  ])('finds every hazard named in %j', (title, paragraphs, tags) => {
    expect(hazardTags(title, paragraphs).toSorted()).toEqual(tags.toSorted());
  });

  it('puts the main hazard of the paragraph first', () => {
    expect(
      hazardTags('Dressers Recalled Due to Entrapment and Tip-Over Hazards', ['Can tip over'])[0]
    ).toBe('tip-over');
  });

  it('does not take the product, before "Due to", for a hazard', () => {
    expect(
      hazardTags('Acme Recalls Toy Fire Trucks and Fall Wreaths Due to Injury Hazard', [])
    ).toEqual([]);
  });
});

describe('HAZARD_TAGS', () => {
  it('uses unique, URL-safe tags', () => {
    const tags = HAZARD_TAGS.map(h => h.tag);
    expect(new Set(tags).size).toBe(tags.length);
    for (const tag of tags) expect(tag).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});

describe('hazardLabel', () => {
  it('maps a known tag to its heading', () => {
    expect(hazardLabel('battery')).toBe('Button battery ingestion');
  });

  it('falls back to the raw slug for an unknown tag', () => {
    expect(hazardLabel('retired-tag')).toBe('retired-tag');
  });
});

describe('productTypes', () => {
  const typesOf = (title: string, productNames: string[] = [], description: string | null = null) =>
    productTypes({ title, productNames, description });

  it.each([
    ['Acme Recalls Convertible Cribs Due to Entrapment Hazard', 'cribs'],
    ['Bobo Recalls Infant Loungers', 'loungers'],
    ['Graco Recalls Infant Car Seats', 'car-seat'],
    ['Evenflo Recalls Belt-Positioning Boosters', 'car-seat'],
    ['Bugaboo Recalls Strollers Due to Fall Hazard', 'stroller'],
    ['Ergo Recalls Soft Baby Carriers', 'stroller'],
    ['Stokke Recalls High Chairs', 'feeding'],
    ['Philips Recalls Breast Pumps', 'feeding'],
    ['Summer Recalls Infant Bath Seats', 'bath'],
    ['Acme Recalls Potty Training Seats', 'bath'],
    ['IKEA Recalls Chests of Drawers Due to Tip-Over Hazard', 'dressers'],
    ['Delta Recalls Toddler Beds', 'beds-stools'],
    ['Fisher-Price Recalls Infant Swings', 'gear'],
    ['Acme Recalls Baby Walkers', 'gear'],
    ['Regalo Recalls Baby Gates', 'home-safety'],
    ['Acme Recalls Video Baby Monitors', 'home-safety'],
    ['Safety 1st Recalls Cabinet Locks', 'home-safety'],
    ['Melissa & Doug Recalls Wooden Toys', 'other-toys'],
    ['Acme Recalls Plush Rattles', 'baby-toys'],
    ["Carter's Recalls Children's Pajamas", 'pajamas'],
    ['Acme Recalls Hoodies with Drawstrings', 'clothes'],
    ["Acme Children's LED Tutu Skirts Recalled", 'clothes'],
    ['Pillani Recalls Nursing Pillows', 'feeding'],
    ["Wiifo Children's Tower Stools Recalled", 'beds-stools'],
    ['Woodure Toddler Kitchen Step Stools Recalled', 'beds-stools'],
    ["Little Partners Recalls Children's Grow 'N Stow Folding Learning Towers", 'beds-stools'],
    ['Goody King Magnetic Building Cubes and Blocks Recalled', 'magnetic-toys'],
    ["Tiny Land Children's Play Tents Recalled", 'other-toys'],
    ['Cobelae Busy Books Recalled', 'crafts-games'],
    ['Favoto Bicycle Helmets Recalled', 'helmets'],
    ["Semfri Children's Helmets Recalled", 'helmets'],
    ['Yamazuki Recalls Youth All-Terrain Vehicles (ATVs)', 'ride-ons'],
    ['Pacific Cycle Recalls Schwinn Bicycle Child Carriers', 'bikes'],
    ['Gazelle Recalls Urban Arrow Cargo E-Bikes', 'bikes'],
    ['Acme Recalls Balance Bikes', 'bikes'],
    ['SereneLife Recalls Above-Ground Pools', 'playground'],
    ['Acme Recalls Baby Bottles', 'feeding'],
    ['4our Kiddies Tip Restraint Kits Recalled Due to Tip-Over Hazard', 'home-safety'],
    ['ChrisDowa Roller Window Shades Recalled Due to Strangulation Hazards', 'home-safety'],
    ['Thy Trading Company Recalls Roll Up Window Blinds', 'home-safety'],
    ['Persilux Brand Zebra Blinds Recalled', 'home-safety'],
    ['Autoez Brand Bamboo Shades Recalled', 'home-safety'],
    ['6-in-1 Pounding Games Recalled Due to Ingestion Hazard', 'baby-toys'],
  ])('types %j as %s', (title, type) => {
    expect(typesOf(title)).toContain(type);
  });

  it('applies every matching type, in table order', () => {
    expect(typesOf('Acme Recalls Crib and Dresser Combos')).toEqual(['cribs', 'dressers']);
  });

  it('matches product names as well as the title', () => {
    expect(typesOf('Acme Recalls Nursery Items', ['Acme Glider Stroller'])).toEqual(['stroller']);
  });

  it.each([
    // Without the company's name, or the hazard and rule at the end.
    ['The T-Shirt Guys Recalls Squishy Toys Due to Ingestion Hazard', ['squishy-toys']],
    [
      'SOOWERY 6-Drawer Dressers Recalled Due to Tip-Over Hazard; Violation of Federal Regulation for Clothing Storage Units',
      ['dressers'],
    ],
    [
      'AMASKY Nursing Pillows Recalled Due to Suffocation; Violate Standards for Infant Support Cushions',
      ['feeding'],
    ],
    // The rule is still used when the product alone says nothing, or when only a toy can break it.
    [
      'Forias Portable Pads Recalled Due to Suffocation; Violates Regulation for Crib Mattresses',
      ['bedding'],
    ],
    [
      'CIYTI Light-Up Princess Costumes Recalled Due to Battery Ingestion; Violate Mandatory Standard for Toys',
      ['light-up-toys', 'clothes'],
    ],
  ])('types %j by the product it names', (title, types) => {
    expect(typesOf(title)).toEqual(types);
  });

  it('lists a recall under every kind it names, or the one for the rest', () => {
    expect(typesOf('Joules Recalls Pajamas and Robes')).toEqual(['pajamas', 'robes']);
    expect(typesOf('Acme Recalls Pajamas and Hats')).toEqual(['clothes', 'pajamas']);
    expect(typesOf('Acme Recalls Loungers and Bassinets')).toEqual(['cribs', 'loungers']);
    expect(typesOf('Acme Recalls Crib Bumpers')).toEqual(['bedding']);
    expect(typesOf('Acme Recalls Toy Trucks')).toEqual(['other-toys']);
  });

  it.each([
    ['SPPTTY Kids Bicycles Recalled', 'bikes'],
    ["Tiblue Stainless Steel Children's Cups Recalled", 'feeding'],
    ["Target Recalls Children's Pillowfort Weighted Blankets", 'bedding'],
    ['Ricky Joy Recalls Sour Crush Candy Bottles', 'other-toys'],
    ['KTM and Husqvarna Motorcycles Recall Motorcycles Due to Crash Hazard', 'ride-ons'],
    ['Home Depot Recalls 4-Drawer Whitewash Chests Due to Tip-Over', 'dressers'],
    ['Michaels Recalls Spin Art Kits Due to Fire and Burn Hazards', 'crafts-games'],
  ])('sorts %j by a word that does not make a product a child’s', (title, type) => {
    expect(typesOf(title)).toEqual([type]);
    // The word alone must not let an adult's product onto the site; candy is let in on its own.
    if (type !== 'other-toys') {
      const adults = title.replace(/Kids |Children's |Target Recalls|Pillowfort /g, '');
      expect(isChildProduct(recall({ Title: adults }))).toBe(false);
    }
  });

  it('falls back to the description only when the title and names match nothing', () => {
    expect(typesOf('Acme Recalls Model 5', [], 'This high chair can tip over.')).toEqual([
      'feeding',
    ]);
    expect(typesOf('Acme Recalls Cribs', [], 'Fits most strollers and car seats.')).toEqual([
      'cribs',
    ]);
  });

  it('returns no types when nothing matches', () => {
    expect(typesOf('Acme Recalls Lighters', [], null)).toEqual([]);
  });

  it.each([
    'Dollar Tree Recalls Lamps',
    'Toyota Recalls Accessories',
    'Acme Recalls Swing-Arm Lamps',
    'Acme Recalls Tubular Frames',
    'Acme Recalls Products Sold at Addresses Nationwide',
    'Acme Recalls Booster Pumps',
    'Acme Recalls Jogger Strings',
    'Golden Link Recalls Popcorn Helmet Containers',
    'Giant Bicycle Recalls LED-Light Keys Included with Bike Lock Sets',
    // Bottles of hair serum, essential oil and paint thinner are recalled for child-resistant
    // packaging all the time; only a baby or feeding bottle is a feeding product.
    'RootStim Recalls Minoxidil Hair Regrowth Treatment Bottles',
    'Liizousuda Paint Thinner Bottles Recalled',
  ])('ignores the near-miss %j', title => {
    expect(typesOf(title)).toEqual([]);
  });

  it.each([
    ['Somgem Pig Lighters Recalled', 'The lighter has a bottle opener on the bottom.'],
    ['Prismatic 3D Prints Recalls Book Nooks', 'The book nooks are bookshelf decorations.'],
    ['Warren James Recalls the Copper Cup', 'The box contains a metal figurine and a cup.'],
  ])('does not type %j from an incidental word in its description', (title, description) => {
    expect(typesOf(title, [], description)).toEqual([]);
  });

  it('does not read a dining booster as a car seat, or a jumper dress as gear', () => {
    expect(typesOf('Acme Recalls Dining Boosters')).toEqual(['feeding']);
    expect(typesOf("Acme Recalls Girls' Jumper Dresses")).toEqual(['clothes']);
  });
});

describe('PRODUCT_TYPES', () => {
  it('uses unique, URL-safe tags', () => {
    const tags = PRODUCT_TYPES.map(p => p.tag);
    expect(new Set(tags).size).toBe(tags.length);
    for (const tag of tags) expect(tag).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});

describe('PRODUCT_GROUPS', () => {
  it('gives a split family its kinds, and any other just itself', () => {
    const tagsOf = (tag: string) =>
      PRODUCT_GROUPS.find(group => group.tag === tag)?.types.map(type => type.tag);
    expect(tagsOf('furniture')).toEqual(['beds-stools', 'dressers']);
    expect(tagsOf('bath')).toEqual(['bath']);
  });

  it('never uses a split family as the slug of a type, since both have a page', () => {
    const types = PRODUCT_TYPES.map(type => type.tag);
    for (const { tag, types: own } of PRODUCT_GROUPS)
      if (own.length > 1) expect(types).not.toContain(tag);
  });
});

describe('productTypeLabel', () => {
  it('maps a known tag to its heading and falls back to the slug', () => {
    expect(productTypeLabel('car-seat')).toBe('Car seats & boosters');
    expect(productTypeLabel('retired-type')).toBe('retired-type');
  });
});

describe('isChildProduct', () => {
  it('matches a keyword in the title', () => {
    expect(isChildProduct(recall({ Title: 'Acme Recalls Cribs' }))).toBe(true);
  });

  it('matches a keyword in a product name', () => {
    expect(
      isChildProduct(recall({ Title: 'Acme Recall', Products: [{ Name: 'Infant Swing' }] }))
    ).toBe(true);
  });

  it('matches a product type even when no child keyword appears', () => {
    expect(isChildProduct(recall({ Title: 'Jiastfeng Recalls Eight-Drawer Dressers' }))).toBe(true);
  });

  it('ignores the hazard text, which names children as victims of adult products too', () => {
    expect(
      isChildProduct(
        recall({
          Title: 'Topkay Lighters Recalled Due to Fire and Burn Hazards',
          Hazards: [{ Name: 'The lighters lack child-resistant mechanisms, a risk to children' }],
        })
      )
    ).toBe(false);
  });

  it('matches a child audience named in the description', () => {
    expect(
      isChildProduct(
        recall({
          Title: 'Justforjoyful Recalls Farm Animals Refrigerator Magnets',
          Description: 'The magnets are sold as an educational set for kids.',
        })
      )
    ).toBe(true);
  });

  it.each([
    'Hyperfuels Recalls Methanol Fuel Containers Due to Risk of Child Poisoning',
    'Lithium Coin Batteries Recalled; Violates Federal Statute for Child-Resistant Packaging',
    'McLee Creations Recalls MyOnlyStyler Root Booster Hair Dryers',
  ])('rejects %j, which mentions children without being for them', title => {
    expect(isChildProduct(recall({ Title: title }))).toBe(false);
  });

  it.each([
    [
      'the phthalates ban in the title',
      { Title: 'Primark Recalls DTR Stitch Scented Highlighters; Violates Federal Phthalates Ban' },
    ],
    [
      'the toy standard in the hazard text',
      {
        Title: 'Party Favors Lite-Up Torches Recalled Due to Battery Ingestion',
        Hazards: [
          {
            Name: 'The torches contain button cell batteries in violation of the mandatory standard for toys',
          },
        ],
      },
    ],
    ["a children's brand", { Title: 'MGA Entertainment Recalls Miniverse Make It Mini Sets' }],
    [
      "a children's brand in the description",
      { Title: 'CreateOn Recalls Pip-Cubes', Description: 'CreateOn Crayola-branded pip-Cubes.' },
    ],
    ['novelty candy', { Title: 'Twenty Four Six Foods Recalls Happiness USA Roller Ball Candy' }],
  ])('keeps a recall identified by %s', (_, fields) => {
    expect(isChildProduct(recall(fields))).toBe(true);
  });

  it.each([
    ['Wuensche USA Recalls Ambiano Cotton Candy Makers Due to Fire Hazard', null],
    ['Clark Associates Recalls Plastic Side Chairs', 'Sold in candy apple red and black.'],
  ])('does not read %j as novelty candy', (title, description) => {
    expect(isChildProduct(recall({ Title: title, Description: description ?? undefined }))).toBe(
      false
    );
  });

  it.each([
    ['SCARPA North America Recalls Ski Boots Due to Fall Hazard', null],
    ["Madewell Recalls Women's Sandals Due to Fall Hazard", null],
    ['Polaris Recalls Sportsman 570 All-Terrain Vehicles Due to Fire Hazard', null],
    ['TerraTrike Recalls Adult Tricycles Due to Fall Hazard', null],
    ['Kubota Recalls Ride-On Mowers Due to Laceration Hazard', null],
    // Passing mentions in the description.
    ['L.L. Bean Recalls Snowshoes Due to Fall Hazard', 'The bindings fit over winter boots.'],
    ["Bar Chairs Sold at Lowe's Stores Recalled", 'The chairs have a sling seat.'],
    // "Crib" inside "inscribed" and "described".
    ['1st Stage Scuba Regulators Recalled', 'The model number is inscribed on one side.'],
    ['Bose Recalls Bass Modules', 'The serial number is described on the label.'],
    ['Rust-Oleum Recalls Fluorescent Pink Spray Paint', 'A new formula, in 11 oz. cans.'],
    ["H&M Recalls Men's Clasp Beaded Bracelets", null],
    // "Boy" in a name.
    ['La-Z-Boy Recalls Power Supplies Sold With Lift Chairs', null],
  ])('rejects %j, an adult product', (title, description) => {
    expect(isChildProduct(recall({ Title: title, Description: description }))).toBe(false);
  });

  it.each([
    ["J. Crew Recalls Boys' Denim Pants Due to Choking Hazard", null],
    ['The Children’s Place Recalls Boys’ Varsity Jackets', null],
    ['Flowers By Zoe Recalls Girls Striped Hoodie', null],
    ['Polaris Recalls Youth All-Terrain Vehicles', null],
    ['Target Recalls Toddler Boots Due to Choking Hazard', null],
    ['Spirit Halloween Recalls Nickelodeon PAW PATROL Marshall Hat with Flashlight', null],
    ['Baby Brezza Recalls Formula Makers', null],
    ['Acme Recalls Crib', null],
    // No word for whom, but products parents need to know about.
    ['Little Passports Recalls Science Kits Due to Burn Hazard', null],
    ['Boxine U.S. Recalls tonies Blocks Due to Magnet Ingestion Hazard', null],
    ['BCI Burke Recalls Playground Merry-Go-Rounds Due to Crush Hazard', null],
    ['Playworld Systems Recalls Unity Teeter Tunnels', 'Installed on playgrounds since 2016.'],
    ['Super Jumper Recalls Trampolines Due to Fall Hazard', null],
    ['Shimano Recalls Bicycle Helmets Due to Risk of Head Injury', null],
    ['FUNTOK Ride-On Trucks Recalled Due to Fire Hazard', null],
    ['RH Recalls Furniture Due to Tip-Over Hazard', 'This recall involves two dressers.'],
    ['Rainbow Play Systems Recalls Plastic Yellow Trapeze Rings', 'Sold with wooden playsets.'],
  ])('keeps %j', (title, description) => {
    expect(isChildProduct(recall({ Title: title, Description: description }))).toBe(true);
  });

  it('goes by what was settled for a recall by hand, whatever its text says', () => {
    // Graco's infant seat never names a product type; the men's bracelets mention children.
    const seat = { Title: 'Graco Recalls Little Lounger Rocking Seats' };
    const bracelets = { Title: 'H&M Recalls Bracelets', Description: 'Toxic to young children.' };
    expect(isChildProduct(recall({ ...seat, RecallNumber: '20062' }))).toBe(true);
    expect(isChildProduct(recall({ ...seat, RecallNumber: '99999' }))).toBe(false);
    expect(isChildProduct(recall({ ...bracelets, RecallNumber: '23293' }))).toBe(false);
    expect(isChildProduct(recall({ Title: 'Acme Recalls Cribs', RecallNumber: null }))).toBe(true);
  });

  it("does not read the magnet rule's small parts cylinder as the small parts ban", () => {
    expect(
      isChildProduct(
        recall({
          Title: 'MiniWarGaming Disc Magnets Recalled; Violate Mandatory Standard for Magnets',
          Hazards: [
            {
              Name: "The magnets fit within CPSC's small parts cylinder, posing an ingestion hazard to children",
            },
          ],
        })
      )
    ).toBe(false);
  });

  it.each([
    ['in the title', { Title: 'Agrish Adult Portable Bed Rails Recalled' }],
    [
      'only in the description',
      {
        Title: 'HOMEAL US Recalls Portable Bed Rails',
        Description: 'This recall involves HOMEAL-branded adult portable bed rails.',
      },
    ],
    [
      'only in the hazard text',
      {
        Title: 'Acme Bed Rails Recalled',
        Hazards: [{ Name: 'They violate the mandatory standard for adult portable bed rails' }],
      },
    ],
  ])('rejects adult bed rails named %s', (_, fields) => {
    expect(isChildProduct(recall(fields))).toBe(false);
  });

  it.each([
    [
      "children's bed rails",
      {
        Title:
          'WYBITNY Bed Rails Recalled; Violates Mandatory Standard for Children’s Portable Bed Rails',
      },
    ],
    ['bed rails with no stated user', { Title: 'Acme Bed Rails Recalled' }],
    [
      "bed rails sold for both adults and children's beds",
      {
        Title: 'Acme Adult Portable Bed Rails Recalled',
        Description: "The recall also covers children's portable bed rails.",
      },
    ],
  ])('keeps %s', (_, fields) => {
    expect(isChildProduct(recall(fields))).toBe(true);
  });

  it('keeps bicycle streamers, whose recall never mentions children or toys', () => {
    const fields = {
      Title: 'BRIGHTZ Recalls StreamerBrightz Lighted Tassels Due to Battery Ingestion',
      Description: 'The lighted tassels have a white plastic end that attaches to a bicycle.',
    };
    expect(isChildProduct(recall(fields))).toBe(true);
    expect(productTypes({ title: fields.Title, productNames: [], description: null })).toEqual([
      'playground',
    ]);
  });

  it('rejects a description that only warns adults about children', () => {
    expect(
      isChildProduct(
        recall({
          Title: 'CCCEI Brand Power Strips Recalled',
          Description: 'The label says: "Caution keep children away."',
        })
      )
    ).toBe(false);
  });

  it.each([
    'Melissa & Doug Recalls Fire Truck Activity Board Toys Due to Choking Hazard',
    'Acme Recalls Plush Bears',
    'Acme Recalls Fashion Dolls',
  ])('matches the product-type term in %j', title => {
    expect(isChildProduct(recall({ Title: title }))).toBe(true);
  });

  it.each(['Dollar Tree Stores Recalls Electric Balloon Pumps', 'Toyota Recalls Golf Carts'])(
    'does not match a product-type term inside another word: %j',
    title => {
      expect(isChildProduct(recall({ Title: title }))).toBe(false);
    }
  );

  it('rejects an adult product', () => {
    expect(
      isChildProduct(
        recall({ Title: 'Acme Recalls Lawn Mowers', Description: 'The blade can detach.' })
      )
    ).toBe(false);
  });
});

describe('hazardMentionsChildren', () => {
  it('detects children named in the hazard text, and nothing else', () => {
    expect(
      hazardMentionsChildren(recall({ Hazards: [{ Name: 'A risk to young children' }] }))
    ).toBe(true);
    expect(hazardMentionsChildren(recall({ Hazards: [{ Name: 'Infants can suffocate' }] }))).toBe(
      true
    );
    expect(hazardMentionsChildren(recall({ Hazards: [{ Name: 'The blade can detach' }] }))).toBe(
      false
    );
    expect(hazardMentionsChildren(recall({}))).toBe(false);
  });
});

describe('parseRecallResponse', () => {
  const readable = (json: unknown) => parseRecallResponse(json).items;

  it("reads CPSC's error record as an outage, not a schema change", () => {
    const error = { RecallID: 0, RecallDate: null, Title: 'Error retrieving Recalls: boom' };
    expect(() => parseRecallResponse([error])).toThrow(CpscUnavailableError);
  });

  it('accepts a minimal record and strips unknown keys', () => {
    const [item] = readable([{ ...recall(), SomethingNew: 'ignored' }]);
    expect(item).toEqual(recall());
  });

  it('preserves CPSC product names and model numbers', () => {
    const [item] = readable([
      { ...recall(), Products: [{ Name: 'Acme Infant Sleeper', Model: 'IS-204' }] },
    ]);
    expect(item.Products).toEqual([{ Name: 'Acme Infant Sleeper', Model: 'IS-204' }]);
  });

  it('sets aside a record without something a recall needs, and keeps the others', () => {
    const { items, rejected } = parseRecallResponse([
      recall(),
      { RecallID: 7, Title: null, RecallDate: '2026-09-10T00:00:00' },
      { Title: 'Acme Recalls Cribs', RecallDate: '2026-09-10T00:00:00' },
    ]);
    expect(items).toEqual([recall()]);
    expect(rejected.map(({ id, issues }) => [id, issues[0]!.path])).toEqual([
      [7, ['Title']],
      [null, ['RecallID']],
    ]);
  });

  it('throws when the root is not an array', () => {
    expect(() => parseRecallResponse({ error: 'nope' })).toThrow(/\(root\)/);
  });

  it('caps the issue list in the error message', () => {
    const bad = Array.from({ length: 8 }, () => ({ RecallID: 'not a number' }));
    const issues = parseRecallResponse(bad).rejected.flatMap(record => record.issues);
    const { message } = new RecallSchemaError(issues);
    // Each record fails RecallID, Title, and RecallDate: 24 issues, 5 shown.
    expect(message.match(/^ {2}\w+: /gm)).toHaveLength(5);
    expect(message).toContain('…and 19 more');
  });

  it('accepts null wherever a recall can do without, as some from before 2020 have it', () => {
    const [item] = readable([
      {
        RecallID: 7,
        Title: 'Acme Recalls Cribs',
        RecallDate: '2016-05-01T00:00:00',
        ConsumerContact: null,
        Description: null,
        Products: [{ Name: null, Model: null, NumberOfUnits: null }],
        Retailers: [{ Name: null }],
        Injuries: null,
        Images: [{ URL: null, Caption: null }],
        RemedyOptions: [{ Option: null }],
      },
    ]);
    expect(item!.ConsumerContact).toBeNull();
    expect(isChildProduct(item!)).toBe(true);
  });
});

describe('recallWindow', () => {
  it('spans the given number of days, ending today', () => {
    const today = new Date('2026-10-08T12:00:00Z');
    expect(recallWindow(30, today)).toEqual({ start: '2026-09-08', end: '2026-10-08' });
  });

  it('feeds the documented API date params', () => {
    const url = buildApiUrl({ start: '2026-09-08', end: '2026-10-08' });
    expect(url).toContain('RecallDateStart=2026-09-08&RecallDateEnd=2026-10-08');
  });
});

describe('clipWindow', () => {
  it('drops the days before the earliest recall kept', () => {
    const end = '2018-03-01';
    expect(clipWindow({ start: '2017-06-01', end })).toEqual({ start: CPSC_MIN_RECALL_DATE, end });
    expect(clipWindow({ start: '2018-02-01', end })).toEqual({ start: '2018-02-01', end });
    expect(clipWindow({ start: '2016-01-01', end: '2017-12-31' })).toBeNull();
  });
});

describe('refreshWindow', () => {
  const DAY = 24 * 60 * 60 * 1000;

  it('comes round to every day since the earliest within ten weeks, whenever it starts', () => {
    // Long enough apart that the number of slices has grown in between.
    for (const from of ['2026-12-22T12:00:00Z', '2027-02-10T12:00:00Z', '2030-06-01T12:00:00Z']) {
      const covered = new Set<string>();
      for (let run = 0; run < 70 + (from.startsWith('2030') ? 30 : 0); run++) {
        const { start, end } = refreshWindow(new Date(Date.parse(from) + run * DAY));
        expect(start < end).toBe(true);
        for (let day = Date.parse(start); day <= Date.parse(end); day += DAY)
          covered.add(new Date(day).toISOString().slice(0, 10));
      }
      const missed = [];
      for (let day = Date.parse(CPSC_MIN_RECALL_DATE); day <= Date.parse(from); day += DAY) {
        const iso = new Date(day).toISOString().slice(0, 10);
        if (!covered.has(iso)) missed.push(iso);
      }
      expect(missed).toEqual([]);
    }
  });

  it('never asks for more than its slice, nor for days to come', () => {
    for (let run = 0; run < 80; run++) {
      const today = new Date(Date.parse('2026-12-22T12:00:00Z') + run * DAY);
      const { start, end } = refreshWindow(today);
      expect((Date.parse(end) - Date.parse(start)) / DAY).toBeLessThanOrEqual(90);
      expect(end <= today.toISOString().slice(0, 10)).toBe(true);
      expect(start >= CPSC_MIN_RECALL_DATE).toBe(true);
    }
  });
});

describe('splitWindow', () => {
  it('returns a short window unchanged', () => {
    expect(splitWindow({ start: '2026-10-01', end: '2026-10-05' }, 7)).toEqual([
      { start: '2026-10-01', end: '2026-10-05' },
    ]);
  });

  it('covers a long window in chunks that share their boundary day', () => {
    expect(splitWindow({ start: '2026-09-08', end: '2026-10-08' }, 7)).toEqual([
      { start: '2026-09-08', end: '2026-09-14' },
      { start: '2026-09-14', end: '2026-09-20' },
      { start: '2026-09-20', end: '2026-09-26' },
      { start: '2026-09-26', end: '2026-10-02' },
      { start: '2026-10-02', end: '2026-10-08' },
    ]);
  });

  it('crosses month and year boundaries', () => {
    expect(splitWindow({ start: '2025-12-28', end: '2026-01-05' }, 7)).toEqual([
      { start: '2025-12-28', end: '2026-01-03' },
      { start: '2026-01-03', end: '2026-01-05' },
    ]);
  });

  it('rejects chunks too short to advance', () => {
    expect(() => splitWindow({ start: '2026-10-01', end: '2026-10-05' }, 1)).toThrow(RangeError);
  });
});

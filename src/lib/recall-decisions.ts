/**
 * Recalls settled one at a time, by CPSC recall number, because their text misleads
 * isChildProduct: it never says who the product is for, or mentions children only in passing. What
 * is said here wins. Prefer a line here to another brand or word in the filter, which changes
 * recalls nobody has looked at.
 *
 * The first ones come from 2026-12-22, when a language model (Claude Haiku 5.5) read every CPSC
 * recall since 2018, and again each one where it disagreed with the filter. These held up on review.
 */
export const RECALL_DECISIONS: Record<string, { forChildren: boolean; why: string }> = {
  // For children, or a household product this site covers for the danger to them.
  '18076': { forChildren: true, why: 'Bean bag covers a child can climb into' },
  '18082': { forChildren: true, why: 'Pokémon fidget spinner keychains' },
  '18159': { forChildren: true, why: "Children's pottery wheel kit" },
  '18160': { forChildren: true, why: "Children's spin art kit" },
  '18720': { forChildren: true, why: 'Window blinds with a cord' },
  '18751': { forChildren: true, why: 'Skating helmets for school PE' },
  '19735': { forChildren: true, why: '50cc motorcycles for young riders' },
  '19743': { forChildren: true, why: "Children's bed canopies" },
  '19768': { forChildren: true, why: 'Small motorcycles for young riders' },
  '20045': { forChildren: true, why: 'Toy wands' },
  '20062': { forChildren: true, why: 'Graco Little Lounger, an infant seat' },
  '20079': { forChildren: true, why: 'Chest of drawers that can tip over' },
  '20115': { forChildren: true, why: 'Batteries for classroom robot kits' },
  '20728': { forChildren: true, why: "woom, a children's bicycle brand" },
  '21179': { forChildren: true, why: 'Small magnetic balls' },
  '21185': { forChildren: true, why: "Children's scented pens" },
  '21714': { forChildren: true, why: 'Cabinets that can tip over' },
  '21727': { forChildren: true, why: 'Electric motorcycles for young riders' },
  '22029': { forChildren: true, why: 'Toy "Letters to Santa" mailbox' },
  '22101': { forChildren: true, why: 'Small magnetic balls' },
  '22226': { forChildren: true, why: 'Miffy night light for babies' },
  '22743': { forChildren: true, why: 'Classroom chairs for ages three to six' },
  '23175': { forChildren: true, why: 'Toy fishing game' },
  '23762': { forChildren: true, why: "Children's math boxes; CPSC gives another product's hazard" },
  '23776': { forChildren: true, why: 'Indoor play equipment' },
  '24191': { forChildren: true, why: "Children's ski boots" },
  '24288': { forChildren: true, why: 'Small motorcycles for young riders' },
  '25125': { forChildren: true, why: 'Toy microphone' },
  '25170': { forChildren: true, why: 'Slot cars with loose magnets' },
  '25204': { forChildren: true, why: "Bear night light for children's rooms" },
  '25231': { forChildren: true, why: 'Tip-over restraint kits for dressers' },
  '26306': { forChildren: true, why: 'Devices that stop children falling from windows' },
  '26409': { forChildren: true, why: 'Toy staffs' },
  '26798': { forChildren: true, why: 'Love To Dream sleep machine, a baby brand' },
  '27022': { forChildren: true, why: 'Avengers medals with magnets' },
  // Not for children.
  '26623': { forChildren: false, why: 'Copper cup sold with an adult cartoon lunch box' },
  '18080': { forChildren: false, why: 'Comforters' },
  '18177': { forChildren: false, why: 'Security camera monitors' },
  '18194': { forChildren: false, why: 'Golf trainers' },
  '18732': { forChildren: false, why: 'Electric blankets' },
  '19072': { forChildren: false, why: 'Sleeper chairs' },
  '20701': { forChildren: false, why: 'Bath stools' },
  '20702': { forChildren: false, why: 'Adult electric scooter' },
  '21012': { forChildren: false, why: 'Lounge chairs' },
  '21081': { forChildren: false, why: 'Accent tables' },
  '21129': { forChildren: false, why: 'Treadmills' },
  '21176': { forChildren: false, why: 'Patio loungers' },
  '21729': { forChildren: false, why: 'Prescription medicine' },
  '22099': { forChildren: false, why: 'Vitamins' },
  '22102': { forChildren: false, why: 'Lit mirrors' },
  '22764': { forChildren: false, why: 'Kiteboarding gear' },
  '23293': { forChildren: false, why: "Men's bracelets" },
  '24040': { forChildren: false, why: 'Pepper spray' },
  '24086': { forChildren: false, why: 'Shower seats' },
  '24090': { forChildren: false, why: 'Fuel bottles' },
  '24119': { forChildren: false, why: 'Fuel bottles' },
  '24172': { forChildren: false, why: 'Fuel bottles' },
  '24192': { forChildren: false, why: 'Fuel bottles' },
  '24202': { forChildren: false, why: 'Fuel bottles' },
  '25012': { forChildren: false, why: 'Cigar lighters' },
  '25236': { forChildren: false, why: 'Butane torch; CPSC runs a toy truck title into it' },
  '25305': { forChildren: false, why: 'Kitchen faucet' },
  '25306': { forChildren: false, why: 'Kitchen faucet' },
  '25307': { forChildren: false, why: 'Kitchen faucet' },
  '25402': { forChildren: false, why: 'Adult electric scooter' },
  '25421': { forChildren: false, why: 'Pet toys' },
  '25424': { forChildren: false, why: 'Gold jewelry' },
  '26058': { forChildren: false, why: 'Kayak paddles' },
  '26386': { forChildren: false, why: 'Iron supplements' },
  '26453': { forChildren: false, why: 'Adult electric scooter' },
  '26485': { forChildren: false, why: 'Patio swings' },
};

/**
 * Titles CPSC's API garbles, by recall number, as CPSC's own page for the recall words them. Used
 * on every build, so a line here needs no re-ingest.
 */
export const TITLE_FIXES: Record<string, string> = {
  // The API runs a wine recall's title into this one.
  '26069':
    'Criblike Mattresses Recalled Due to Risk of Serious Injury or Death from Entrapment or ' +
    'Suffocation; Violates Mandatory Standards for Mattresses; Sold on Amazon by Mengna',
};

/**
 * Recalls whose remedy has ended or narrowed since, by CPSC recall number, where neither the API nor
 * CPSC's own list says so plainly. What is said here wins over both, and never says more than CPSC
 * does. Written by hand from the warning each one links to, or from the list where there is none.
 * When a note goes, because the list has caught up, its warning moves to SETTLED_WARNINGS.
 */
export type RecallNote = {
  /** Shown in place of the remedy options: on the page, in lists, search, My gear and the feeds. */
  remedy: string[];
  /** What changed, in one sentence. */
  lead: string;
  /** What to do now. */
  advice: string;
  /** The company has closed, so the page does not send anyone to it for the remedy. */
  closed?: true;
  /** The later CPSC warning. Its date has the midnight time that recall dates have. */
  warning?: { number: string; date: string; url: string };
};

const THROW_AWAY = 'Stop using it and throw it away. Do not sell it or give it away.';

const warning = (number: string, date: string, page: string) => ({
  number,
  date: `${date}T00:00:00`,
  url: `https://www.cpsc.gov/Warnings/${date.slice(0, 4)}/${page}`,
});

/** CPSC calls these sellers "uncooperative", which is not quite saying that nobody gets a refund. */
const uncooperative = (seller: string): RecallNote => ({
  remedy: ['Dispose', 'seller not cooperating'],
  lead: `CPSC says the seller, ${seller}, is not cooperating with the recall.`,
  advice: THROW_AWAY,
});

export const RECALL_NOTES: Record<string, RecallNote> = {
  // ---------- Changed by a later warning ----------
  // Joyful Journeys baby loungers
  '26181': {
    remedy: ['Refund no longer available'],
    lead: 'CPSC says Joyful Journeys is out of business and cannot give refunds.',
    advice: THROW_AWAY,
    closed: true,
    warning: warning(
      '26-586',
      '2026-07-02',
      'CPSC-Warns-Consumers-to-Stop-Using-Joyful-Journeys-Baby-Loungers-Immediately-Due-to-Risk-of-Serious-Injury-or-Death-from-Fall-and-Entrapment-Hazards-Violate-Mandatory-Standard-for-Infant-Sleep-Products'
    ),
  },
  // CooCooBaby baby loungers
  '26569': {
    remedy: ['Refund not being given'],
    lead: 'CPSC says CooCooBaby is failing to give the refund it agreed to.',
    advice: THROW_AWAY,
    warning: warning(
      '26-762',
      '2026-09-10',
      'CPSC-Warns-Consumers-to-Stop-Using-CooCooBaby-Baby-Loungers-Immediately-Due-to-Risk-of-Serious-Injury-or-Death-from-Suffocation-and-Fall-Hazards-Violate-Mandatory-Standard-for-Infant-Sleep-Products'
    ),
  },
  // Magnetic chess games
  '26289': {
    remedy: ['Refund not being given'],
    lead: 'CPSC says the seller, Kaiwenshangpin, is failing to give the refund it agreed to.',
    advice: THROW_AWAY,
    warning: warning(
      '26-442',
      '2026-04-23',
      'CPSC-Warns-Consumers-to-Stop-Using-Magnetic-Chess-Games-Immediately-Due-to-Risk-of-Serious-Injury-or-Death-from-Magnet-Ingestion-Violates-Mandatory-Standard-for-Toys'
    ),
  },
  // YCXXKJ baby bath seats
  '26146': {
    remedy: ['Seller has stopped responding'],
    lead: 'CPSC says the seller, BenTalk, has stopped responding to complaints.',
    advice: THROW_AWAY,
    warning: warning(
      '26-441',
      '2026-04-23',
      'CPSC-Warns-Consumers-to-Stop-Using-YCXXKJ-Baby-Bath-Seats-Immediately-Due-to-Risk-of-Serious-Injury-or-Death-from-Drowning-Violates-Mandatory-Standard-for-Infant-Bath-Seats'
    ),
  },
  // Criblike mattresses. The refund still stands for some, and asks for a photo of the mattress cut up.
  '26069': {
    remedy: ['Refund', 'only if sold June to September 2025'],
    lead: 'The refund covers only mattresses sold from June to September 2025.',
    advice:
      'CPSC says to stop using those sold from May 2023 to May 2025 too, and to throw them away. The seller has not agreed to a refund for them.',
    warning: warning(
      '26-590',
      '2026-07-02',
      'CPSC-Warns-Consumers-to-Stop-Using-Criblike-Mattresses-Immediately-Due-to-Risk-of-Serious-Injury-or-Death-from-Entrapment-or-Suffocation-Violates-Mandatory-Standards-for-Mattresses-Sold-on-Amazon-by-Mengna'
    ),
  },

  // ---------- Changed in CPSC's list of recalls, as of 2026-12-21 ----------
  // The list says to dispose of these, but not that there was a refund. Where a company has closed it
  // says that there is no remedy, and needs no note.
  // Tiblue children's cups
  '24724': uncooperative('FENGM'),
  // Zegoo children's nightgowns
  '24230': uncooperative('Zegoo Home'),
  // Mamibaby and Cosy Nation baby loungers
  '24340': uncooperative('MEIXIA Shop'),
  // Forever 21 children's pajamas. CPSC gives no reason.
  '25158': {
    remedy: ['Dispose'],
    lead: 'CPSC no longer lists a refund for these pajamas.',
    advice: 'Destroy them and throw them away. Do not sell them or give them away.',
  },
};

/**
 * CPSC warnings about children's products that mention a recall and need no note above, by warning
 * number, with the reason. The weekly check (scripts/check-warnings.ts) fails while a warning has
 * neither, so each one is read once.
 */
export const SETTLED_WARNINGS: Record<string, string> = {
  '22-049': 'Waupaca elevators; their recall (19022) is not on this site',
  '22-056': 'Leachco loungers, never recalled; mentions another brand that was',
  '23-219': "Repeats Boppy's recall (21198), whose refund still stands",
  '23-241': 'Carolina Milano magnetic balls; the seller never agreed to a recall',
  '23-300': 'Rocker bassinets; the importer never agreed to a recall',
  '24-338': "Two sellers' recalls: 24340 has a note, and the refund of 24017 still stands",
  '25-155': "Announced with Wayfair's recall (25704), whose refund still stands",
  '26-545': 'Calls the Etetoo toys recalled, but the seller has not agreed to a recall',
  '27-031': 'Says "this recall", but bblüv has not agreed to one',
};

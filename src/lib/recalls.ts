import { z } from 'zod';
import { RECALL_DECISIONS } from './recall-decisions';

// The CPSC response is external input, so the schema — not a hand-written type — is the
// source of truth. Unknown keys are stripped rather than rejected (no `.strict()`): the
// API returns many fields this site ignores, and new ones should not break the build.
// Text can be missing or null, the latter mostly in recalls from before 2020; one null once failed
// a whole year's fetch. Only what a recall cannot do without is required.
const text = z.string().nullish();
const RecallProductSchema = z.object({ Name: text, Model: text, NumberOfUnits: text });
const NamedSchema = z.object({ Name: text });
const ImageSchema = z.object({ URL: z.string(), Caption: text });
const RemedyOptionSchema = z.object({ Option: z.string() });
const CountrySchema = z.object({ Country: text });

export const RecallItemSchema = z.object({
  RecallID: z.number(),
  RecallNumber: text,
  Title: z.string(),
  Description: text,
  RecallDate: z.string(),
  LastPublishDate: text,
  URL: text,
  ConsumerContact: text,
  Products: z.array(RecallProductSchema).nullish(),
  Retailers: z.array(NamedSchema).nullish(),
  Manufacturers: z.array(NamedSchema).nullish(),
  Importers: z.array(NamedSchema).nullish(),
  Distributors: z.array(NamedSchema).nullish(),
  Hazards: z.array(NamedSchema).nullish(),
  Images: z.array(ImageSchema).nullish(),
  Remedies: z.array(NamedSchema).nullish(),
  RemedyOptions: z.array(RemedyOptionSchema).nullish(),
  Injuries: z.array(NamedSchema).nullish(),
  ManufacturerCountries: z.array(CountrySchema).nullish(),
});

export const RecallResponseSchema = z.array(RecallItemSchema);

export type RecallItem = z.infer<typeof RecallItemSchema>;

/**
 * Thrown when the API responds successfully but with an unexpected shape. Distinct from a
 * network error so callers can treat "CPSC is down" (tolerable) differently from "CPSC
 * changed its contract" (a defect that should fail the build).
 */
export class RecallSchemaError extends Error {
  constructor(issues: z.core.$ZodIssue[]) {
    // A single renamed field yields one issue per record, so cap the detail — otherwise
    // the real message scrolls out of the build log.
    const detail = issues
      .slice(0, 5)
      .map(i => `  ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    const more = issues.length > 5 ? `\n  …and ${issues.length - 5} more` : '';
    super(`CPSC recall API response did not match the expected schema:\n${detail}${more}`);
    this.name = 'RecallSchemaError';
  }
}

/**
 * Thrown when CPSC is failing on its side: an HTTP error, a network failure, or the error
 * record described below. Unlike {@link RecallSchemaError}, retrying later may succeed.
 */
export class CpscUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CpscUnavailableError';
  }
}

// When its own database is unreachable, the API still answers 200 OK, with a single fake
// recall: RecallID 0, every field null, and the error in the title ("Error retrieving
// Recalls: The underlying provider failed on Open."). Seen intermittently, at times on
// more than half of requests. Caught before validation so it reads as an outage rather
// than a contract change.
function cpscErrorTitle(json: unknown): string | null {
  if (!Array.isArray(json)) return null;
  for (const record of json as { RecallID?: unknown; Title?: unknown }[]) {
    if (
      record?.RecallID === 0 &&
      typeof record.Title === 'string' &&
      record.Title.startsWith('Error retrieving')
    ) {
      return record.Title;
    }
  }
  return null;
}

/**
 * Validates a raw CPSC response. Throws {@link CpscUnavailableError} on CPSC's error record
 * and {@link RecallSchemaError} on any other mismatch.
 */
export function parseRecallResponse(json: unknown): RecallItem[] {
  const errorTitle = cpscErrorTitle(json);
  if (errorTitle) throw new CpscUnavailableError(`CPSC reported an error: ${errorTitle}`);
  const result = RecallResponseSchema.safeParse(json);
  if (!result.success) throw new RecallSchemaError(result.error.issues);
  return result.data;
}

function isoDate(date: Date) {
  return date.toISOString().split('T')[0];
}

/** An inclusive RecallDate range, as YYYY-MM-DD strings. */
export type RecallWindow = { start: string; end: string };

/** The window covering the last `days` days, ending today. */
export function recallWindow(days: number, today = new Date()): RecallWindow {
  // UTC throughout, matching isoDate() and splitWindow(): local-time arithmetic here would
  // let a DST change on the host shift the start by a day.
  const start = new Date(today);
  start.setUTCDate(today.getUTCDate() - days);
  return { start: isoDate(start), end: isoDate(today) };
}

/**
 * The earliest CPSC recall the site keeps. Older products are still handed down, but every year
 * further back makes the search file larger for everyone. Moving it earlier needs a backfill (see
 * the README); moving it later leaves the older rows in the database until they are deleted.
 */
export const CPSC_MIN_RECALL_DATE = '2018-01-01';

/** The window without any days before {@link CPSC_MIN_RECALL_DATE}; null if none are left. */
export function clipWindow({ start, end }: RecallWindow): RecallWindow | null {
  if (end < CPSC_MIN_RECALL_DATE) return null;
  return { start: start < CPSC_MIN_RECALL_DATE ? CPSC_MIN_RECALL_DATE : start, end };
}

/** Days of older recalls each daily run asks for again: 15 requests, on top of its own 5. */
export const REFRESH_DAYS = 90;

/**
 * The slice of older recalls to ask for again on `today`. CPSC edits and withdraws recalls long
 * after their date, which the daily window never sees. Its slices of {@link REFRESH_DAYS} days,
 * from {@link CPSC_MIN_RECALL_DATE} on, take turns by date, so each comes round about every five
 * weeks with nothing to keep track of. A slice whose run fails is asked for again next time round.
 */
export function refreshWindow(today = new Date()): RecallWindow {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const first = Date.parse(`${CPSC_MIN_RECALL_DATE}T00:00:00Z`);
  const slices = Math.ceil((today.getTime() - first) / (REFRESH_DAYS * DAY_MS));
  const turn = Math.floor(today.getTime() / DAY_MS) % slices;
  const start = first + turn * REFRESH_DAYS * DAY_MS;
  // One day over, into the next slice, for the reason splitWindow overlaps its chunks.
  const end = Math.min(start + REFRESH_DAYS * DAY_MS, today.getTime());
  return { start: isoDate(new Date(start)), end: isoDate(new Date(end)) };
}

/**
 * Splits a window into consecutive chunks of at most `maxDays` days. Each chunk starts on
 * the day the previous one ended — the API's boundary handling is undocumented, so a
 * one-day overlap costs a few duplicate records (deduplicated by the caller) rather than
 * risking a day falling between two requests.
 */
export function splitWindow(dateWindow: RecallWindow, maxDays: number): RecallWindow[] {
  // Chunks overlap by a day, so a one-day chunk would never advance.
  if (maxDays < 2) throw new RangeError(`maxDays must be at least 2, got ${maxDays}`);
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const end = day(dateWindow.end);
  const chunks: RecallWindow[] = [];
  let start = day(dateWindow.start);
  for (;;) {
    const chunkEnd = new Date(start);
    chunkEnd.setUTCDate(start.getUTCDate() + maxDays - 1);
    if (chunkEnd >= end) {
      chunks.push({ start: isoDate(start), end: dateWindow.end });
      return chunks;
    }
    chunks.push({ start: isoDate(start), end: isoDate(chunkEnd) });
    start = chunkEnd;
  }
}

// RecallDateStart/RecallDateEnd are the REST API's documented filter params. The
// `field_rc_*` names this previously used belong to the saferproducts.gov website's
// Drupal views — the API ignores them and returns every recall since 1973 (~27MB).
// Takes a window rather than a day count so the ingest can reuse the exact range it
// fetched when deciding which stored recalls CPSC has since withdrawn.
export function buildApiUrl({ start, end }: RecallWindow) {
  return `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${start}&RecallDateEnd=${end}`;
}

// The CPSC API has no usable product category — the `Products[].CategoryID` and
// `.Type` fields come back empty on every record — so keyword matching is the only
// way to narrow results to children's products. A recall is kept when it names a product
// type (see PRODUCT_TYPES) or when its title, product names or description match this
// list; edit both to tune what the site shows.
// Hazard text is NOT matched against this list. It used to be, so that STURDY Act dressers
// and nursing pillows were not dropped, but nearly every hazard paragraph names children as
// the victims, which let in lighters, LED tea lights, trade tools and fuel cans. Those
// recalls protect children, but they are not children's gear, so the site leaves them out;
// the dressers and pillows now come in through their product types. Only citations of
// child-only rules (CHILD_REGULATIONS below) are read from the hazard text.
// The product-type terms (toy, doll, plush…) carry word boundaries: unbounded, "doll" would
// match "Dollar Tree" and "toy" would match "Toyota". So does "crib", which is in "described" and
// "inscribed": it let in speakers and scuba regulators. A bare "booster" is a hair dryer as often
// as a seat.
const CHILD_KEYWORDS =
  /baby|infant|toddler|child|\bcribs?\b|stroller|teether|teething|nursery|bassinet|playpen|play yard|high ?chair|booster (?:seats?|cushions?)|car seat|pacifier|diaper|swaddle|bouncer|youth|sippy|bunk beds?\b|\bplush|\bdolls?\b|\btoys?\b|kids?\b|\bplaygrounds?\b|\bgirls\b|\bboys['’]|\b(?:boy|girl)['’]s\b/i;

// Phrases that mention children without saying who the product is for: packaging and
// warnings ("child-resistant", "keep children away") and harm ("child poisoning", "to young
// children"). Removed before CHILD_KEYWORDS is tested, or every fuel can, coin battery and
// hair-growth serum recalled for its packaging would read as a children's product.
const NOT_AUDIENCE =
  /child[- ]?(?:resistant|resistance|proof|safe packaging)|(?:child(?:ren)?'?s?) poisoning|poisoning (?:to|of|in) (?:young )?children|(?:to|by|of) (?:young )?children\b|reach of children|keep (?:young )?children away|children (?:can|could|may)\b/gi;

// Federal rules that apply only to children's products: the toy standard (ASTM F963), the
// phthalates ban (children's toys and childcare articles), the small parts ban (toys for
// under-3s) and the lead content limit. A recall citing one is a children's product even when
// its text never says so, as with Stitch-themed highlighters recalled under the phthalates
// ban. Unlike CHILD_KEYWORDS these are also read from the hazard text, where the citation
// often sits; they cannot let adult products back in the way "children" did. Not "small parts
// cylinder": the magnet rule, which covers adult desk magnets too, measures with it.
const CHILD_REGULATIONS =
  /\bstandards? for toys\b|\btoy (?:safety )?standard\b|\bASTM F963\b|\bphthalates? ban\b|\bsmall parts (?:ban|regulation|rule)\b|\blead content (?:ban|limit|standard)\b/i;

// Adult portable bed rails are mobility aids with their own mandatory standard, but they match
// the "bed rails" product type, which is there for toddler rails. Some titles say only
// "Portable Bed Rails", so the description and hazard text are read too. A recall that also
// names children's bed rails is kept.
const ADULT_BED_RAILS = /\badult (?:portable )?bed ?rails?\b/i;
const CHILDRENS_BED_RAILS = /\b(?:children['’]?s|toddler) (?:portable )?bed ?rails?\b/i;

// The CPSC only recalls novelty candy (roller balls, sour spray bottles), which is sold to
// children. Title and product names only: descriptions use it for colours ("candy apple
// red" chairs, "candy cane" lights). Not candy makers, which are kitchen appliances.
const NOVELTY_CANDY = /\bcand(?:y|ies)\b(?! (?:makers?|machines?|canes?|apple))/i;

// Companies that make children's products almost exclusively. Their recalls are kept even
// when the text names no child audience or product type, as with MGA Entertainment's
// Miniverse sets. Matched in the title, product names and description ("Crayola-branded").
// Disney and Nickelodeon license more widely, but what they put characters on is for children.
const CHILDREN_BRANDS =
  /\b(?:Disney|Nickelodeon|MGA Entertainment|Mattel|Fisher-Price|Hasbro|Spin Master|VTech|LeapFrog|Melissa (?:&|and) Doug|LEGO|Little Tikes|Step2|Crayola|Hape|Playmobil|Radio Flyer|[Tt]onies)\b/;

// Words that name a product type but mean an adult's as often as a child's: ski boots, work
// shoes, men's hoodies, full-size ATVs. Alone they admit nothing; the recall has to say who it is
// for as well. Without this one historical recall in five was an adult's.
const ADULTS_TOO =
  /\b(?:robes?|hoodies?|sweatshirts?|jackets?|coats?|(?:t-)?shirts?|leggings|pants|socks?|shoes?|sneakers?|sandals?|boots?|footwear|hats?|beanies?|clothing|apparel|garments?|dresses|skirts?|purses?|all-terrain vehicles?|ATVs?)\b/gi;
// A type found only in the description is often a passing mention ("fits over ski boots", "a
// bath", "sling seat"), so for these types it is not enough.
const NOT_FROM_DESCRIPTION = new Set(['clothing', 'outdoor', 'bath', 'stroller']);
// Adult tricycles, kick scooters and bicycle helmets, men's bracelets, and ride-on mowers.
const ADULT_PRODUCT = /\badults?\b|\b(?:wo)?men['’]s\b|\bmowers?\b|\btractors?\b/i;

// CPSC's own Hazards[].HazardType and .HazardTypeID come back empty on every record — same
// as Products[].CategoryID above — so the category has to be derived from the hazard prose.
// First match wins, so order matters: 'battery' and 'magnet' precede 'choking' because
// those recalls describe ingestion, 'tip-over' precedes 'fall' because dresser recalls
// mention both, and 'chemical' precedes 'poisoning' so lead poisoning lands under lead.
// The tag is stored in the DB and doubles as the hazard page's URL slug, so it must stay
// lowercase and hyphenated. The label lives alongside it so a new tag cannot ship without
// a heading. Tags are assigned at ingest: after editing this list, re-ingest a wide window
// (INGEST_DAYS) so recalls already stored pick up the change.
export const HAZARD_TAGS = [
  {
    tag: 'battery',
    label: 'Button battery ingestion',
    pattern: /button cell|coin batter|Reese's Law/i,
  },
  {
    // Narrower than /magnet/: a cooler whose latch magnet detaches is a choking recall.
    tag: 'magnet',
    label: 'Magnet ingestion',
    pattern: /magnet ingestion|high-powered magnet|loose magnet/i,
  },
  {
    tag: 'suffocation',
    label: 'Suffocation',
    pattern: /suffocation|obstruct.*breathing|infant support/i,
  },
  { tag: 'tip-over', label: 'Tip-over', pattern: /tip.?over|unstable|STURDY/i },
  { tag: 'entrapment', label: 'Entrapment', pattern: /entrapment/i },
  { tag: 'strangulation', label: 'Strangulation', pattern: /strangulat/i },
  { tag: 'choking', label: 'Choking', pattern: /choking|small parts?\b/i },
  { tag: 'fall', label: 'Fall or collapse', pattern: /fall hazard|collapse/i },
  {
    tag: 'fire',
    label: 'Fire, burn, or shock',
    pattern: /fire|burn|overheat|shock|flame|electrocut/i,
  },
  { tag: 'drowning', label: 'Drowning', pattern: /drowning|submersion/i },
  {
    // Not a bare /lead/: hazard paragraphs say "can lead to serious injury" constantly.
    tag: 'chemical',
    label: 'Lead or chemical exposure',
    pattern:
      /\blead (?:poisoning|paint|content|concentration)|(?:levels of|contains?) lead\b|phthalate|asbestos/i,
  },
  {
    tag: 'poisoning',
    label: 'Poisoning',
    pattern: /poison|child-resistant/i,
  },
  { tag: 'crash', label: 'Crash or head injury', pattern: /crash|head injury/i },
  { tag: 'laceration', label: 'Cut or impalement', pattern: /lacerat|impale|amputat/i },
] as const satisfies readonly { tag: string; label: string; pattern: RegExp }[];

/** Derives a short, filterable category from CPSC's hazard paragraph. Null when unmatched. */
export function hazardTag(name: string): string | null {
  return HAZARD_TAGS.find(({ pattern }) => pattern.test(name))?.tag ?? null;
}

/**
 * Human-readable heading for a stored tag. Rows tagged by an older ingest can carry a tag
 * since removed from HAZARD_TAGS, so an unknown tag falls back to the raw slug.
 */
export function hazardLabel(tag: string): string {
  return HAZARD_TAGS.find(h => h.tag === tag)?.label ?? tag;
}

// What kind of item a recall covers, so parents can browse by the thing they own rather
// than by hazard. Same reason as HAZARD_TAGS: CPSC's Products[].CategoryID is always empty.
// Unlike hazard tags these are NOT stored — they are derived at build time from fields the
// recall row already holds (see productTypes below), so editing this table takes effect on
// the next build with no migration or re-ingest.
// Every matching type applies, not just the first: a crib-and-dresser combo belongs on both
// pages. Word boundaries guard the terms that would otherwise misfire — "dresses" inside
// "addresses", "swing" inside "swing-arm lamp", "doll" inside "Dollar Tree", "toy" inside
// "Toyota". Ambiguous words are only matched in a qualifying phrase: a bare "booster" can be
// a car seat or a dining seat, a bare "jumper" can be a dress, a bare "gate" or "cabinet"
// says nothing about safety, and a bare "helmet" can be a novelty popcorn bucket. The tag
// doubles as the /products/<tag>/ URL slug, so it must stay lowercase and hyphenated. Table order is the order the products page lists.
export const PRODUCT_TYPES = [
  {
    tag: 'sleep',
    label: 'Cribs, bassinets & sleep',
    pattern:
      /\bcribs?\b|bassinets?|\bplay ?yards?\b|\bplaypens?\b|\bsleepers?\b|\bsleep(?:ing)? (?:sacks?|bags?|pods?|positioners?)\b|\bswaddl|\b(?:infant|baby) (?:loungers?|nests?)\b|\bsupport cushions?\b|\bbed rails?\b|\bnap mats?\b/i,
  },
  {
    tag: 'car-seat',
    label: 'Car seats & boosters',
    pattern: /\bcar seats?\b|\bbelt.?positioning boosters?\b/i,
  },
  {
    tag: 'stroller',
    label: 'Strollers & carriers',
    pattern:
      /\bstrollers?\b|\bprams?\b|\btravel systems?\b|\b(?:baby|infant|soft|backpack|frame|hip ?seat) carriers?\b|\bbaby wraps?\b|\bslings?\b|\bwagons?\b/i,
  },
  {
    tag: 'feeding',
    label: 'Feeding',
    pattern:
      /\bhigh ?chairs?\b|\bhook-on (?:high )?chairs?\b|\bdining boosters?\b|\b(?:baby|infant|feeding|nursing) bottles?\b|\bsippy\b|\bpacifiers?\b|\bteethers?\b|\bteething\b|\bbibs?\b|\bbreast ?pumps?\b|\b(?:baby|infant) formula\b|\bformula (?:makers?|mixers?|pitchers?|dispensers?|prep)\b|\bspoons?\b|\bstraw cups?\b|\bsnack (?:cups?|catchers?)\b|\bfeeding\b|\bnursing pillows?\b/i,
  },
  {
    tag: 'bath',
    label: 'Bath & potty',
    pattern:
      /\bbaths?\b|\bbath ?tubs?\b|\b(?:baby|infant) tubs?\b|\bbathers?\b|\bpott(?:y|ies)\b|\btoilet trainers?\b/i,
  },
  {
    tag: 'furniture',
    label: 'Dressers & furniture',
    pattern:
      /\bdressers?\b|\bchests? of drawers\b|\bdrawer chests?\b|\bwardrobes?\b|\barmoires?\b|\bbookcases?\b|\bbookshel(?:f|ves)\b(?! decorations?)|\b(?:bunk|loft|toddler|kids'?|children'?s) beds?\b|\bchanging (?:tables?|stations?)\b|\brocking chairs?\b|\b(?:glider|nursery) (?:rockers?|gliders?)\b|\bnightstands?\b|\b(?:kids'?|children'?s|toddler) (?:tables?|chairs?)\b|\btoy (?:chests?|boxes|storage)\b|\bstorage cabinets?\b|\b(?:tower|step) stools?\b|\b(?:learning|standing|toddler) towers?\b/i,
  },
  {
    tag: 'gear',
    label: 'Bouncers, swings & walkers',
    pattern:
      /\bbouncers?\b|\bbouncy seats?\b|\bswings?\b(?![-\w])|\bwalkers?\b|\bactivity (?:cent(?:er|re)s?|tables?|gyms?)\b|\bplay gyms?\b|\b(?:baby|infant|door(?:way)?|activity) jumpers?\b|\bjumperoos?\b|\bexersaucers?\b|\b(?:infant|baby) (?:seats?|rockers?)\b|\bfloor seats?\b/i,
  },
  {
    tag: 'home-safety',
    label: 'Home safety',
    pattern:
      /\b(?:baby|safety|pet|stair|security|pressure.?mounted|hardware.?mounted) gates?\b|\b(?:baby|video|audio) monitors?\b|\boutlet (?:covers?|plugs?)\b|\b(?:cabinet|drawer) (?:locks?|latches?)\b|\b(?:corner|edge) (?:guards?|protectors?)\b|\bwindow (?:guards?|stops?)\b|\banti.?tip (?:kits?|straps?|devices?)\b|\bfurniture (?:anchors?|straps?)\b|\btip restraints?\b|\bdoor ?knob covers?\b|\bwindow (?:coverings?|shades?|blinds?)\b|\b(?:roller|roll-?up|blackout|bamboo|zebra|cellular|roman|vertical|mini) (?:window )?(?:shades?|blinds?)\b/i,
  },
  {
    tag: 'toys',
    label: 'Toys',
    pattern:
      /\btoys?\b|\bdolls?\b|\bplush|\bstuffed animals?\b|\brattles?\b|\bbuilding (?:blocks?|sets?|bricks?|cubes?)\b|\bmagnetic (?:cubes?|blocks?|tiles?)\b|\bpuzzles?\b|\bslime\b|\bsquish(?:y|ies)\b|\bputty\b|\bplay ?sets?\b|\bplayhouses?\b|\bcrayons?\b|\baction figures?\b|\bkites?\b|\bplay tents?\b|\b(?:busy|story|picture|board) books?\b|\b(?:finger ?painting|painting|craft|science|handwriting practice) kits?\b|\bwater balloons?\b|\bxylophones?\b|\bpounding (?:benches?|games?|toys?)\b/i,
  },
  {
    tag: 'outdoor',
    label: 'Bikes, helmets & outdoor play',
    pattern:
      /\b(?:bicycle|bike|youth|multi-purpose|children'?s|kids'?|toddler|ski|skate(?:board)?) helmets?\b|\btricycles?\b|\bscooters?\b|\b(?:balance|kids'?|children'?s|youth) bikes?\b|\bcargo (?:e-?)?bikes?\b|\bbicycle child (?:seats?|carriers?)\b|\bbike (?:seats?|trailers?)\b|\b(?:bike|bicycle|handlebar|lighted) (?:tassels?|streamers?)\b|\bride-?ons?\b|\ball-terrain vehicles?\b|\bATVs?\b|\btrampolines?\b|\bswing sets?\b|\bplaygrounds?\b|\bziplines?\b|\b(?:above-ground|kiddie|inflatable) pools?\b/i,
  },
  {
    tag: 'clothing',
    label: 'Clothing, shoes & jewelry',
    pattern:
      /\bpajamas?\b|\bpyjamas?\b|\bsleepwear\b|\bnightgowns?\b|\brobes?\b|\bhoodies?\b|\bsweatshirts?\b|\bjackets?\b|\bcoats?\b|\bdrawstrings?\b|\b(?:t-)?shirts?\b|\bonesies?\b|\bbodysuits?\b|\brompers?\b|\bdresses\b|\bleggings\b|\bpants\b|\bsocks?\b|\bshoes?\b|\bsneakers?\b|\bsandals?\b|\bboots?\b|\bfootwear\b|\bhats?\b|\bbeanies?\b|\bmittens?\b|\bjewelry\b|\bnecklaces?\b|\bbracelets?\b|\bearrings?\b|\bclothing\b|\bapparel\b|\bgarments?\b|\bswim(?:suits?|wear)\b|\bcostumes?\b|\bskirts?\b|\bheadbands?\b|\bpurses?\b/i,
  },
] as const satisfies readonly { tag: string; label: string; pattern: RegExp }[];

/**
 * Every product type a recall covers, in PRODUCT_TYPES order. Empty when nothing matches.
 *
 * Matches the title and product names first, and falls back to the description only when
 * those name no type: descriptions mention neighbouring products in passing ("fits most
 * strollers"), which would otherwise pile extra types onto a recall that is already typed.
 * Hazard text is never used — "children can fall from the crib" says nothing about what a
 * high-chair recall is.
 */
export function productTypes(recall: {
  title: string;
  productNames: (string | null)[];
  description: string | null;
}): string[] {
  const named = typesIn([recall.title, ...recall.productNames].filter(Boolean).join(' '));
  return named.length || !recall.description ? named : typesIn(recall.description);
}

/** The product types a text names, in PRODUCT_TYPES order. */
const typesIn = (text: string): string[] =>
  PRODUCT_TYPES.filter(({ pattern }) => pattern.test(text)).map(({ tag }) => tag);

/** Heading for a product type; an unknown slug falls back to itself, like hazardLabel. */
export function productTypeLabel(tag: string): string {
  return PRODUCT_TYPES.find(p => p.tag === tag)?.label ?? tag;
}

/**
 * Whether a recall is for a children's product: it names a product type, is novelty candy,
 * cites a rule that covers only children's products, comes from a children's brand, or its
 * title, product names or description name a child audience. Adult bed rails are rejected
 * first, as they would otherwise match a product type. A recall settled by hand in
 * recall-decisions.ts skips all of that. Takes only fields the database
 * also stores, so scripts/prune-non-child.ts can re-run it over recalls already stored.
 */
export function isChildProduct(
  item: Pick<RecallItem, 'RecallNumber' | 'Title' | 'Description' | 'Products' | 'Hazards'>
): boolean {
  const decision = RECALL_DECISIONS[item.RecallNumber ?? ''];
  if (decision) return decision.forChildren;
  const productNames = (item.Products ?? []).map(p => p.Name ?? null);
  const text = [item.Title, ...productNames, item.Description].filter(Boolean).join(' ');
  const hazardText = (item.Hazards ?? []).map(h => h.Name).join(' ');
  const allText = `${text} ${hazardText}`;
  if (ADULT_BED_RAILS.test(allText) && !CHILDRENS_BED_RAILS.test(allText)) return false;
  const named = [item.Title, ...productNames].filter(Boolean).join(' ');
  if (
    NOVELTY_CANDY.test(named) ||
    CHILD_REGULATIONS.test(allText) ||
    CHILDREN_BRANDS.test(text) ||
    CHILD_KEYWORDS.test(text.replace(NOT_AUDIENCE, ' '))
  )
    return true;
  // Nothing says who it is for, so it takes a product that is a child's by itself: a crib, a
  // rattle, or a dresser, which is here for its tip-over recalls.
  if (ADULT_PRODUCT.test(named)) return false;
  if (typesIn(named).length) return typesIn(named.replace(ADULTS_TOO, ' ')).length > 0;
  return typesIn(item.Description ?? '').some(type => !NOT_FROM_DESCRIPTION.has(type));
}

/**
 * Whether a recall's hazard text names children as the people at risk. The filter ignores
 * this (adult products name children there too), but a rejected recall that matches it is
 * where a missed children's product would hide, so the ingest lists them for review.
 */
export function hazardMentionsChildren(item: Pick<RecallItem, 'Hazards'>): boolean {
  return /\b(?:child|children|infants?|toddlers?|bab(?:y|ies)|kids?)\b/i.test(
    (item.Hazards ?? []).map(h => h.Name).join(' ')
  );
}

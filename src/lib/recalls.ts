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
const ImageSchema = z.object({ URL: text, Caption: text });
const RemedyOptionSchema = z.object({ Option: text });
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

export type RecallItem = z.infer<typeof RecallItemSchema>;

/** A record that lacks something a recall cannot do without. `id` is null when that is its ID. */
export type RejectedRecord = { id: number | null; issues: z.core.$ZodIssue[] };

/** CPSC's answer to a request: the recalls in it, and the records that could not be read as one. */
export type RecallResponse = { items: RecallItem[]; rejected: RejectedRecord[] };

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
 * Validates a raw CPSC response, record by record: one with a hole in it must not keep every other
 * recall off the site. Throws {@link CpscUnavailableError} on CPSC's error record and
 * {@link RecallSchemaError} when the response is not a list at all. Whether there are too many
 * rejected records to be CPSC's slip is for the caller, who sees more than one response.
 */
export function parseRecallResponse(json: unknown): RecallResponse {
  const errorTitle = cpscErrorTitle(json);
  if (errorTitle) throw new CpscUnavailableError(`CPSC reported an error: ${errorTitle}`);
  const records = z.array(z.unknown()).safeParse(json);
  if (!records.success) throw new RecallSchemaError(records.error.issues);
  const response: RecallResponse = { items: [], rejected: [] };
  for (const record of records.data) {
    const result = RecallItemSchema.safeParse(record);
    if (result.success) {
      response.items.push(result.data);
      continue;
    }
    const id = RecallItemSchema.pick({ RecallID: true }).safeParse(record);
    response.rejected.push({
      id: id.success ? id.data.RecallID : null,
      issues: result.error.issues,
    });
  }
  return response;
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
 * docs/recall-data.md); moving it later leaves the older rows in the database until they are
 * deleted.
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

/** One recall by its RecallID, whatever its date. The answer is an empty list when CPSC has none. */
export function buildLookUpUrl(recallId: number) {
  return `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallID=${recallId}`;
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
// The tag doubles as the hazard page's URL slug, so it must stay lowercase and hyphenated. The
// label lives alongside it so a new tag cannot ship without a heading. Like product types, tags
// are worked out at build time (see hazardTags), so an edit here takes effect on the next build.
// `inTitle` is for a word too loose for a paragraph but plain in the part of a title that names
// the hazard: "Entrapment and Fall Hazards".
export const HAZARD_TAGS = [
  {
    tag: 'battery',
    label: 'Button battery ingestion',
    pattern: /button cell|coin batter|battery ingestion|Reese's Law/i,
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
    // "Rolled from their back" is how CPSC words the deaths in inclined sleepers such as the Rock
    // 'n Play, whose notices often name no hazard.
    pattern: /suffocat|asphyxia|obstruct.*breathing|infant support|rolled from their back/i,
  },
  { tag: 'tip-over', label: 'Tip-over', pattern: /tip.?over|unstable|STURDY/i },
  { tag: 'entrapment', label: 'Entrapment', pattern: /entrap(?:ment|ped)/i },
  { tag: 'strangulation', label: 'Strangulation', pattern: /strangulat/i },
  { tag: 'choking', label: 'Choking', pattern: /choking|small parts?\b/i },
  {
    tag: 'fall',
    label: 'Fall or collapse',
    // CPSC writes "fall and injury hazards" as often as "fall hazard".
    pattern:
      /\bfalls?(?: and (?:\w+ )?\w+)? (?:hazards?|risks?)\b|\brisks? of (?:a )?falls?\b|collapse/i,
    inTitle: /\bfalls?\b/i,
  },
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
      /\blead (?:poisoning|paint|content|concentration)|(?:levels of|contains?) lead\b|cadmium|phthalate|asbestos|acrylate|benzyl alcohol/i,
  },
  {
    tag: 'poisoning',
    label: 'Poisoning',
    pattern: /(?<!\b(?:lead|cadmium) )poison|child-resistant/i,
  },
  {
    tag: 'crash',
    label: 'Crash or head injury',
    pattern: /crash|head injury/i,
    inTitle: /\bcollision\b/i,
  },
  { tag: 'laceration', label: 'Cut or impalement', pattern: /lacerat|impale|amputat/i },
] as const satisfies readonly { tag: string; label: string; pattern: RegExp; inTitle?: RegExp }[];

/** Derives a short, filterable category from CPSC's hazard paragraph. Null when unmatched. */
export function hazardTag(name: string): string | null {
  return HAZARD_TAGS.find(({ pattern }) => pattern.test(name))?.tag ?? null;
}

/**
 * Every hazard a recall poses: the main one of each paragraph, then any others its title names.
 * A paragraph gives one tag because it mentions others in passing. A title is CPSC's own summary,
 * so all it names count, but only from "Due to" on: a toy fire truck is no fire hazard.
 */
export function hazardTags(title: string, paragraphs: string[]): string[] {
  const named = title.match(/\b(?:due to|to prevent)\b.*/i)?.[0] ?? '';
  const inTitle = HAZARD_TAGS.filter(
    hazard => hazard.pattern.test(named) || ('inTitle' in hazard && hazard.inTitle.test(named))
  );
  const inParagraphs = paragraphs.map(hazardTag).filter(tag => tag !== null);
  return [...new Set([...inParagraphs, ...inTitle.map(({ tag }) => tag)])];
}

/** Human-readable heading for a tag; an unknown one falls back to the raw slug. */
export function hazardLabel(tag: string): string {
  return HAZARD_TAGS.find(h => h.tag === tag)?.label ?? tag;
}

type ProductType = { tag: string; label: string };
type ProductFamily = ProductType & {
  /** Names a children's product by itself, so it also decides what isChildProduct keeps. */
  pattern: RegExp;
  /**
   * Names that say what a recall is only once it is known to be for children: "bicycles", "cups".
   * They sort recalls already kept and never let one in. Not looked for in descriptions.
   */
  sorts?: RegExp;
  /** Narrower types a family too long to scan is split into. */
  kinds?: readonly (ProductType & { pattern?: RegExp })[];
  /** The kind that takes what matches none of them. */
  rest?: string;
};

// What kind of item a recall covers, so parents can browse by the thing they own rather
// than by hazard. Same reason as HAZARD_TAGS: CPSC's Products[].CategoryID is always empty.
// Not stored: they are derived at build time from fields the recall row already holds (see
// productTypes below), so editing this table takes effect on the next build with no migration
// or re-ingest.
// Every matching type applies, not just the first: a crib-and-dresser combo belongs on both
// pages. Word boundaries guard the terms that would otherwise misfire — "dresses" inside
// "addresses", "swing" inside "swing-arm lamp", "doll" inside "Dollar Tree", "toy" inside
// "Toyota". Ambiguous words are only matched in a qualifying phrase: a bare "booster" can be
// a car seat or a dining seat, a bare "jumper" can be a dress, a bare "gate" or "cabinet"
// says nothing about safety, and a bare "helmet" can be a novelty popcorn bucket. The tag
// doubles as the /products/<tag>/ URL slug, so it must stay lowercase and hyphenated. Table order is the order the products page lists.
//
// A family too long to scan is split into `kinds`. The family still decides what belongs to it, so
// a kind only sorts what is already there and its pattern can be loose ("LED" is any light, but an
// LED toy is a light-up toy). A recall is listed under every kind it matches, or under `rest`. The
// products page shows the families; a split one opens onto its kinds, whose tags are slugs too.
const PRODUCT_FAMILIES: readonly ProductFamily[] = [
  {
    tag: 'sleep',
    label: 'Cribs & sleep',
    rest: 'cribs',
    kinds: [
      {
        tag: 'cribs',
        label: 'Cribs, bassinets & play yards',
        pattern:
          /\bcribs?\b(?! (?:mattress(?:es)?|bumpers?|mobiles?)\b)|\bbassinets?\b|\bbedside sleepers?\b|\bplaypens?\b|\bplay ?yards?\b(?! (?:and crib )?mattress(?:es)?\b)/i,
      },
      {
        tag: 'loungers',
        label: 'Loungers & inclined sleepers',
        pattern:
          /(?<!\bsling )\bloungers?\b|\b(?:baby|infant) nests?\b|\binclined?\b|\bnappers?\b|(?<!\b(?:blanket|bedside|perfect) )\bsleepers?\b(?! chairs?)/i,
      },
      {
        tag: 'bedding',
        label: 'Mattresses, bumpers & blankets',
        pattern:
          /\bmattress(?:es)?\b|\bbumpers?\b|\bbed ?rails?\b|\bblankets?\b|\bsleep(?:ing)? (?:sacks?|bags?)\b|\bswaddl|\bnap mats?\b|\bcrib mobiles?\b|\bbed canop(?:y|ies)\b/i,
      },
    ],
    sorts:
      /(?<!\bsling )\bloungers?\b|\bpack (?:and|n|['’]n['’]?) play\b|\b(?:weighted|baby|infant|children['’]?s|security) (?:\w+ )?blankets?\b|\bbed canop(?:y|ies)\b/i,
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
    sorts: /(?<!\b(?:bicycle|bike) )\bchild carriers?\b/i,
    pattern:
      /\bstrollers?\b|\bprams?\b|\btravel systems?\b|\b(?:baby|infant|soft|backpack|frame|hip ?seat) carriers?\b|\bbaby wraps?\b|\bslings?\b|\bwagons?\b/i,
  },
  {
    tag: 'feeding',
    label: 'Feeding',
    sorts:
      /\b(?:steel|drinking|children['’]?s|kids['’]?) cups?\b|\b(?:sipper|water) bottles?\b|\btumblers?\b|\bsoother clips?\b|\bbaby food\b|\bchildren['’]?s (?:\w+ )?plates?\b/i,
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
    label: 'Furniture',
    rest: 'beds-stools',
    sorts:
      /\bdesks? and chairs?\b|\bbed frames?\b|\bfloor beds?\b|\bswivel gliders?\b|\bbean bags?\b|\bcabinets\b|\b\w+-drawer\b|\bclassroom (?:\w+ )?chairs?\b/i,
    kinds: [
      {
        tag: 'beds-stools',
        label: 'Beds, stools & other furniture',
        pattern:
          /\b(?:bunk|loft|toddler|floor) beds?\b|\bbookcases?\b|\bbookshel(?:f|ves)\b|\bstools?\b|\btowers?\b|\bchanging (?:tables?|stations?)\b|\bchairs?\b|\bnightstands?\b|\bbean bags?\b/i,
      },
      {
        tag: 'dressers',
        label: 'Dressers & drawer furniture',
        pattern:
          /\bdressers?\b|\bchests?\b(?<!\btoy chests?)|\bdrawers?\b|\bwardrobes?\b|\barmoires?\b|\bclothing storage\b|\bcabinets\b/i,
      },
    ],
    pattern:
      /\bdressers?\b|\bchests? of drawers\b|\bdrawer chests?\b|\bwardrobes?\b|\barmoires?\b|\bbookcases?\b|\bbookshel(?:f|ves)\b(?! decorations?)|\b(?:bunk|loft|toddler|kids'?|children'?s) beds?\b|\bchanging (?:tables?|stations?)\b|\brocking chairs?\b|\b(?:glider|nursery) (?:rockers?|gliders?)\b|\bnightstands?\b|\b(?:kids'?|children'?s|toddler) (?:tables?|chairs?)\b|\btoy (?:chests?|boxes|storage)\b|\bstorage cabinets?\b|\b(?:tower|step) stools?\b|\b(?:learning|standing|toddler) towers?\b/i,
  },
  {
    tag: 'gear',
    label: 'Bouncers, swings & walkers',
    sorts: /\bbaby gyms?\b/i,
    pattern:
      /\bbouncers?\b|\bbouncy seats?\b|\bswings?\b(?![-\w]| sets?\b)|\bwalkers?\b|\bactivity (?:cent(?:er|re)s?|tables?|gyms?)\b|\bplay gyms?\b|\b(?:baby|infant|door(?:way)?|activity) jumpers?\b|\bjumperoos?\b|\bexersaucers?\b|\b(?:infant|baby) (?:seats?|rockers?)\b|\bfloor seats?\b/i,
  },
  {
    tag: 'home-safety',
    label: 'Home safety',
    sorts: /\bblinds\b|\bwindow opening control\b|\btip-?over restraint\b/i,
    pattern:
      /\b(?:baby|safety|pet|stair|security|pressure.?mounted|hardware.?mounted) gates?\b|\b(?:baby|video|audio) monitors?\b|\boutlet (?:covers?|plugs?)\b|\b(?:cabinet|drawer) (?:locks?|latches?)\b|\b(?:corner|edge) (?:guards?|protectors?)\b|\bwindow (?:guards?|stops?)\b|\banti.?tip (?:kits?|straps?|devices?)\b|\bfurniture (?:anchors?|straps?)\b|\btip restraints?\b|\bdoor ?knob covers?\b|\bwindow (?:coverings?|shades?|blinds?)\b|\b(?:roller|roll-?up|blackout|bamboo|zebra|cellular|roman|vertical|mini) (?:window )?(?:shades?|blinds?)\b/i,
  },
  {
    tag: 'toys',
    label: 'Toys',
    rest: 'other-toys',
    sorts:
      /\bfidget\b|\bwater blasters?\b|\b(?:play|outdoor) kitchens?\b|\bplay kits?\b|\bwooden railway\b|\bcrafts?\b|\bcreativity street\b|\bminiverse\b|\bhighlighters?\b|\bgarden sets?\b|\bglobes?\b|\bflashlights?\b|\bparty favors?\b|\bfigur(?:es|ines?)\b|\brefrigerator magnets?\b|\bchildren['’]?s tents?\b|\bcroquet\b|\btummy time\b|\b(?:yoto|tonies)\b|\bcand(?:y|ies)\b(?! (?:makers?|machines?|canes?|apple))|\bpottery\b|\bspin art\b|\bpens\b|\bmagic wands?\b|\bneoballs?\b|\bmagnetic balls?\b|\bslot cars?\b|\bmicrophones?\b|\bmagic (?:\w+ )?staffs?\b|\bfishing games?\b/i,
    kinds: [
      {
        tag: 'baby-toys',
        label: 'Rattles, teethers & baby toys',
        pattern:
          /\brattles?\b|\bteeth(?:ers?|ing)\b|\bmontessori\b|\b(?:baby|infants?)\b(?! (?:dolls?|shark))|\bbusy\b|\bsensory boards?\b|\bactivity (?!kits?\b)|\b(?:stack(?:ing|able|ers?)|grasping|pounding|push|learning|bath) (?:toys?|games?)\b|\bshape sorters?\b|\bpeg (?:dolls?|sorters?)\b|\bbead maze\b|\bcrib mobiles?\b|\btummy time\b/i,
      },
      {
        tag: 'magnetic-toys',
        label: 'Magnetic toys & ball sets',
        pattern: /\bmagnet(?:s|ic|ism)?\b/i,
      },
      {
        tag: 'squishy-toys',
        label: 'Squishy, slime & fidget toys',
        pattern:
          /\bsquish|\bsqueez|\bdumplings?\b|\bfidget\b|\bpopping\b|\bputty\b|\bslime\b(?! licker)|\bwater beads?\b/i,
      },
      {
        tag: 'light-up-toys',
        label: 'Light-up toys & party favors',
        pattern:
          /\blight.?up\b|\bLED\b|\bfinger (?:beam )?lights?\b|\bglow\b|\bluminous\b|\blasers?\b|\bflashlights?\b|\bparty (?:favors?|suppl(?:y|ies)|packs?)\b/i,
      },
      {
        tag: 'plush-dolls',
        label: 'Dolls, figures & plush toys',
        pattern:
          /\bplush|\bstuffed\b|(?<!\bpeg )\bdolls?\b|\baction figures?\b|\bfigur(?:es|ines?)\b|\bbears?\b/i,
      },
      {
        tag: 'crafts-games',
        label: 'Books, crafts, puzzles & games',
        pattern:
          /\bbooks?\b|\bcrafts?\b|\bcrayons?\b|\bcoloring\b|\b(?:finger ?)?painting\b|\bhandwriting\b|\bwriting tablets?\b|\bflashcards?\b|\bpuzzles?\b|\bchess\b|\bgames?\b(?<!\b(?:video|pounding) games?)(?! hunters)|\bscience kits?\b|\bcreativity street\b|\bminiverse\b|\bhighlighters?\b|\bpottery\b|\bspin art\b|\bpens\b/i,
      },
      { tag: 'other-toys', label: 'Other toys' },
    ],
    pattern:
      /\btoys?\b|\bdolls?\b|\bplush|\bstuffed animals?\b|\brattles?\b|\bbuilding (?:blocks?|sets?|bricks?|cubes?)\b|\bmagnetic (?:cubes?|blocks?|tiles?)\b|\bpuzzles?\b|\bslime\b|\bsquish(?:y|ies)\b|\bputty\b|\bplay ?sets?\b|\bplayhouses?\b|\bcrayons?\b|\baction figures?\b|\bkites?\b|\bplay tents?\b|\b(?:busy|story|picture|board) books?\b|\b(?:finger ?painting|painting|craft|science|handwriting practice) kits?\b|\bwater balloons?\b|\bxylophones?\b|\bpounding (?:benches?|games?|toys?)\b/i,
  },
  {
    tag: 'outdoor',
    label: 'Bikes, helmets & outdoor play',
    rest: 'playground',
    sorts:
      /\b(?:bikes?|bicycles?)\b(?! locks?)|\bhelmets?\b(?! containers?)|\bskates?\b|\bgo-?karts?\b|\boff-road vehicles?\b|\bteeter\b|\bmotorcycles?\b/i,
    kinds: [
      {
        tag: 'playground',
        label: 'Playgrounds & pools',
        pattern: /\bplaygrounds?\b|\bswing sets?\b|\btrampolines?\b|\bziplines?\b|\bpools?\b/i,
      },
      {
        tag: 'bikes',
        label: 'Bikes, scooters & skates',
        pattern:
          /\b(?:e-?)?(?:bikes?|bicycles?)\b(?! helmets?)|\b(?:e-?)?trikes?\b|\btricycles?\b|\bscooters?\b|\bhoverboards?\b|\bskates\b/i,
      },
      { tag: 'helmets', label: 'Helmets', pattern: /\bhelmets?\b/i },
      {
        tag: 'ride-ons',
        label: 'ATVs & ride-on toys',
        pattern:
          /\ball-terrain vehicles?\b|\bATVs?\b|\bride-?ons?\b|\bpower wheels\b|\bgo-?karts?\b|\boff-road vehicles?\b|\bmotorcycles?\b/i,
      },
    ],
    pattern:
      /\b(?:bicycle|bike|youth|multi-purpose|children'?s|kids'?|toddler|ski|skate(?:board)?) helmets?\b|\btricycles?\b|\bscooters?\b|\b(?:balance|kids'?|children'?s|youth) bikes?\b|\bcargo (?:e-?)?bikes?\b|\bbicycle child (?:seats?|carriers?)\b|\bbike (?:seats?|trailers?)\b|\b(?:bike|bicycle|handlebar|lighted) (?:tassels?|streamers?)\b|\bride-?ons?\b|\ball-terrain vehicles?\b|\bATVs?\b|\btrampolines?\b|\bswing sets?\b|\bplaygrounds?\b|\bziplines?\b|\b(?:above-ground|kiddie|inflatable) pools?\b/i,
  },
  {
    tag: 'clothing',
    label: 'Clothing, shoes & jewelry',
    rest: 'clothes',
    sorts:
      /\bbathrobes?\b|\bloungewear\b|\bsweaters?\b|\bcardigans?\b|\bjeans\b|\bshorts\b|\bsnowsuits?\b|\bcoveralls?\b|\bwiggle sets?\b|\bhair ?clips?\b|\bhandbags?\b|\btiaras?\b|\bchildren['’]?s rings?\b|\bslap watch(?:es)?\b|\bneckerchief\b/i,
    kinds: [
      {
        tag: 'clothes',
        label: 'Clothing & shoes',
        pattern:
          /\bhoodies?\b|\bsweatshirts?\b|\bjackets?\b|\bcoats?\b|\bonesies?\b|\bbodysuits?\b|\brompers?\b|\bdresses\b|\bleggings\b|\bsocks?\b|\bshoes?\b|\bsneakers?\b|\bsandals?\b|\bboots?\b|\bhats?\b|\bmittens?\b|\bswim(?:suits?|wear)\b|\bcostumes?\b|\bskirts?\b/i,
      },
      {
        tag: 'pajamas',
        label: 'Pajamas & sleepwear',
        pattern:
          /\bpajamas?\b|\bpyjamas?\b|\bsleepwear\b|\bloungewear\b|\blounge (?:pants|sets?)\b|\b(?:sleep ?|slumber )suits?\b|\bsleepers?\b/i,
      },
      {
        tag: 'robes',
        label: 'Robes & nightgowns',
        pattern: /\b(?:bath)?robes?\b|\bnight(?:gowns?|dress(?:es)?)\b/i,
      },
      {
        tag: 'jewelry',
        label: 'Jewelry & accessories',
        pattern:
          /\bjewelry\b|\bnecklaces?\b|\bbracelets?\b|\bearrings?\b|\brings?\b|\bheadbands?\b|\bpurses?\b|\bhandbags?\b|\bhair ?clips?\b|\btiaras?\b|\bwatch(?:es)?\b|\bneckerchief\b/i,
      },
    ],
    pattern:
      /\bpajamas?\b|\bpyjamas?\b|\bsleepwear\b|\bnightgowns?\b|\brobes?\b|\bhoodies?\b|\bsweatshirts?\b|\bjackets?\b|\bcoats?\b|\bdrawstrings?\b|\b(?:t-)?shirts?\b|\bonesies?\b|\bbodysuits?\b|\brompers?\b|\bdresses\b|\bleggings\b|\bpants\b|\bsocks?\b|\bshoes?\b|\bsneakers?\b|\bsandals?\b|\bboots?\b|\bfootwear\b|\bhats?\b|\bbeanies?\b|\bmittens?\b|\bjewelry\b|\bnecklaces?\b|\bbracelets?\b|\bearrings?\b|\bclothing\b(?! storage\b)|\bapparel\b|\bgarments?\b|\bswim(?:suits?|wear)\b|\bcostumes?\b|\bskirts?\b|\bheadbands?\b|\bpurses?\b/i,
  },
];

/**
 * The families as the products page and the search filter show them, each with its types: its kinds,
 * or just itself when it is not split.
 */
export const PRODUCT_GROUPS: readonly (ProductType & { types: readonly ProductType[] })[] =
  PRODUCT_FAMILIES.map(({ tag, label, kinds }) => ({
    tag,
    label,
    types: (kinds ?? [{ tag, label }]).map(({ tag, label }) => ({ tag, label })),
  }));

/** Every type a recall can be listed under, in the order they are shown. */
export const PRODUCT_TYPES: readonly ProductType[] = PRODUCT_GROUPS.flatMap(({ types }) => types);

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
  const product = [titleProduct(recall.title), ...recall.productNames].filter(Boolean).join(' ');
  const isToy = TOY_STANDARD.test(recall.title);
  const named = PRODUCT_FAMILIES.filter(
    ({ tag, pattern, sorts }) =>
      pattern.test(product) || sorts?.test(product) || (isToy && tag === 'toys')
  );
  if (named.length) return named.flatMap(family => kindsIn(family, product));
  return [recall.title, recall.description ?? '']
    .map(text => familiesIn(text).flatMap(family => kindsIn(family, text)))
    .reduce((title, description) => (title.length ? title : description));
}

/**
 * The part of a title that names the product, without the company before it or the hazard and rule
 * after it: "The T-Shirt Guys" recalled a toy, and dresser titles end by citing the "Standard for
 * Clothing Storage Units".
 */
const titleProduct = (title: string): string =>
  title.replace(/^.*?\bRecalls\s+/i, '').replace(/\b(?:due|because of|violat\w*)\b.*$/is, '');

// The one rule in a title that does say what the product is: only a toy can break it.
const TOY_STANDARD = /\bstandards? for toys\b|\btoy (?:safety )?standard\b/i;

/** The product families a text names, in PRODUCT_FAMILIES order. */
const familiesIn = (text: string): ProductFamily[] =>
  PRODUCT_FAMILIES.filter(({ pattern }) => pattern.test(text));

/** The types to list a family's recall under: every kind the text names, or the one for the rest. */
function kindsIn({ tag, kinds = [], rest = tag }: ProductFamily, text: string): string[] {
  const named = kinds.filter(({ pattern }) => pattern?.test(text)).map(kind => kind.tag);
  return named.length ? named : [rest];
}

/**
 * Whether nothing but a catch-all fits these types: none at all, or only "Other toys", the one
 * type that names no product. Such a recall may need a term added to PRODUCT_FAMILIES; the ingest
 * lists new ones for review.
 */
export function isUnsorted(types: string[]): boolean {
  return types.every(tag => tag === 'other-toys');
}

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
  if (familiesIn(named).length) return familiesIn(named.replace(ADULTS_TOO, ' ')).length > 0;
  return familiesIn(item.Description ?? '').some(({ tag }) => !NOT_FROM_DESCRIPTION.has(tag));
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

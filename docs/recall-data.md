# Recall data

Where the recalls come from, how the children's products are picked out, and how the database is kept right. The short version is in the [README](../README.md).

## What it covers

[cpsc.gov/Recalls](https://www.cpsc.gov/Recalls) publishes every consumer product recall, but it has no usable filter for baby and children's products: the API's category fields come back empty, so a parent checking a crib has to scroll past space heaters and power tools. Car seats are a second gap. They are regulated by NHTSA, not the CPSC, so they never appear in the CPSC data at all.

The alternatives each cover part of this. Kids In Danger and Babylist send newsletters and curated lists (Babylist only includes major brands or recalls over about 1,000 units), Consumer Reports keeps an edited list that is partly paywalled, and parenting sites publish articles that go stale. None is a complete, searchable, daily-updated list of children's product recalls. This site aims to be that list: every CPSC recall since 2018 that matches a children's-product keyword (see [Which recalls are kept](#which-recalls-are-kept)), plus every NHTSA child-seat recall since 2021, browsable by product type and hazard. Wherever a search can come up empty, the site says how far back it goes (`src/lib/coverage.ts`). It also says there that CPSC's safety warnings, for unsafe products without a recall, are not collected yet, and links to them (`src/components/WarningsNotice.tsx`).

## Where it comes from

Recall data is **not** fetched from the agencies at page load. A scheduled ingest job pulls from the CPSC API and the NHTSA recalls flat file into a [Turso](https://turso.tech) (libSQL) database, and the site is statically built from that database. This keeps pages fast and independent of CPSC API availability, at the cost of one extra moving part: **new data only reaches the site when the site is rebuilt**, which the workflows handle automatically.

Car seat recalls come from NHTSA, since the CPSC does not regulate them. NHTSA has a recalls API, but it looks recalls up by vehicle make, model and year, with no way to list car seat recalls. So `scripts/ingest-nhtsa.ts` downloads [`FLAT_RCL_POST_2010.zip`](https://static.nhtsa.gov/odi/ffdd/rcl/FLAT_RCL_POST_2010.zip) (about 15 MB, refreshed daily; field list in [`RCL.txt`](https://static.nhtsa.gov/odi/ffdd/rcl/RCL.txt)), keeps the rows whose `RCLTYPECD` is `C` (child restraint), and groups them into one recall per campaign, in the same shape as a CPSC record — see [`src/lib/nhtsa.ts`](../src/lib/nhtsa.ts). Each NHTSA recall is stored with `source = 'nhtsa'`, a synthetic `recall_id` of 1,000,000,000 plus the campaign's digits (CPSC IDs are five digits), and the campaign number as its recall number; its page lives at `/recalls/nhtsa-<campaign>/`. NHTSA publishes no photos, retailers or injury counts, so those sections are absent on car seat pages, and its remedy options are read from the corrective-action text.

## Which recalls are kept

The CPSC API has no usable product category field, so children's products are identified by keyword matching. A recall is kept when it matches a product type (see below), is novelty candy, cites a federal rule that covers only children's products (the toy standard, the phthalates ban, the small parts ban, the lead content limit), comes from a children's brand such as Mattel or Crayola, or when its title, product names, or description name a child audience. Clothing, footwear and ATVs are as often an adult's, so those need a child audience too. Phrases that mention children without saying who the product is for ("child-resistant packaging", "child poisoning", "keep children away") are ignored. Hazard text is only read for those rule citations, never for the word "children": nearly every hazard paragraph names children as the victims, which used to let in lighters, coin-battery tea lights, and fuel cans.

Each ingest run lists, in the run's GitHub summary, the rejected recalls from the past week whose hazard text mentions children. That is where a children's product the filter missed would show up; most entries are household products and need nothing. Those terms live in [`src/lib/recalls.ts`](../src/lib/recalls.ts) and are the main knob for tuning what the site shows. When only one recall is wrong, settle it by number in [`src/lib/recall-decisions.ts`](../src/lib/recall-decisions.ts), which overrules the filter, rather than adding a word that could change others.

The daily ingest only filters what it fetches, and the stale-recall cleanup deliberately ignores the filter, so tightening it leaves the recalls it now rejects in the database. Every field the filter reads is stored, so `npm run prune` re-checks the stored CPSC recalls and lists the ones that fail; `npm run prune -- --apply` deletes them. Run it after any change that narrows the filter or a `pattern` in `PRODUCT_FAMILIES`.

The filter is applied at ingest, so after loosening it, run a wide ingest once (for example `gh workflow run "Ingest recalls" -f days=200`) to load what it used to reject.

## Hazards and product types

Hazard categories come from the `HAZARD_TAGS` table in [`src/lib/recalls.ts`](../src/lib/recalls.ts): the main hazard of each hazard paragraph, then any others the title names after "Due to". They are worked out on every build, not stored, so a change to the table shows on the next deploy. A recall that only says "injury hazard" has none.

Product types come from the `PRODUCT_FAMILIES` table in the same file, matched against the part of the title that names the product and the product names, falling back to the rest of the title and then the description. The large families (sleep, furniture, toys, outdoor, clothing) are split into narrower `kinds`, such as magnetic toys or dressers, and one kind (`rest`) takes what matches none of the others. A family's `pattern` also decides what the site keeps, while its `sorts` pattern only sorts recalls already kept, so a word like "bicycle" can go there without letting in adult bikes. Like hazards they are **not** stored: they are derived at build time from columns every recall already has, so editing the table takes effect on the next build for every recall, old and new, with no migration or re-ingest.

New recalls are sorted the same way on the build that follows each ingest. Two reports say when the table needs a hand. The ingest run's summary lists the past week's recalls that fit no type, or only "Other toys": add a term for any that belongs with others. And each build logs how many recalls matched a type (`[product-types] 1029/1071 recalls typed`) and puts a warning on the deploy run when a type reaches 100 recalls (`LONG_GROUP` in `src/lib/hazard-groups.ts`), which is the cue to split it.

## "Is yours included?"

CPSC sends a notice's model numbers, dates and labels as prose, inside one long description. Pulling the values out loses what the sentence says about them ("Only strollers without a QC2020 sticker"), so the site sorts whole sentences instead, on every build:

1. [`src/lib/notice-sentences.ts`](../src/lib/notice-sentences.ts) splits the description into sentences. When unsure it joins two rather than cut one in half.
2. It picks each sentence that holds a number or code, a date, something to read on the product (a label, a logo), a limit ("only", "except", "without") or a pointer to a list elsewhere. When unsure it picks.
3. [`src/lib/unit-check.ts`](../src/lib/unit-check.ts) puts the picked ones first and the others under them. A sentence of more than 60 words is a table sent as text, and gets a section of its own further down the page. A notice with more than 150 words to compare is printed there whole.

The card also says what the notice lacks: any number or date (324 of 1,052 recalls on 2026-12-24), the models of a car seat, which are only in the maker's report (12), or a list that it announces but CPSC's API leaves out (4). It never says that a product is not included.

The rules were tuned against [`scripts/fixtures/judged-notices.json`](../scripts/fixtures/judged-notices.json): 180 notices, chosen at random and read by hand, with the sentences that help to compare and which of those are limits. A unit test fails if any limit is missed, more than 3 of the 330 useful sentences are, or more than 30 others are picked. Expect new wording to be missed now and then, which is why the rest stays in view. When that happens, add the word to the rules and the notice to the file.

Each build logs how many recalls are in each state, and the recall numbers of notices without their list (`[unit-check] …`).

## Loading CPSC recalls

Populate the database:

```bash
npm run ingest              # last 30 days, plus one 90-day slice of older recalls
INGEST_DAYS=200 npm run ingest   # only the last 200 days
INGEST_DAYS=900 INGEST_UNTIL=2025-04-30 npm run ingest   # only the 900 days up to a date
npm run ingest:nhtsa        # every NHTSA car seat recall since 2021 (needs `unzip`)
NHTSA_ZIP=./FLAT_RCL_POST_2010.zip npm run ingest:nhtsa   # from a downloaded copy
```

The ingest upserts on the CPSC `recallId`, so re-running it — at any window size — refreshes existing rows rather than duplicating them.

CPSC recalls are kept from `CPSC_MIN_RECALL_DATE` in [`src/lib/recalls.ts`](../src/lib/recalls.ts) (2018-01-01). CPSC edits and withdraws recalls long after their date, so besides the last 30 days each daily run asks again for one 90-day slice of everything since then. The slices take turns by date, so each comes round about every five weeks; if CPSC is down for a slice, the run warns and carries on. To load a new database, or after moving the date back, run the "Ingest recalls" workflow by hand in slices, newest first, setting `days` and `until`. A few hundred requests in quick succession get the sender refused with a 403 for some time, so the ingest waits a second between them; keep a slice to about 900 days. Each recall's row and its hazard/remedy rows are written in one transaction, so a run that fails midway leaves every recall either fully updated or untouched. The log line reports how many recalls were new versus updated. The CPSC API intermittently fails on its side while still answering 200 OK, with a single fake recall (`RecallID` 0, title "Error retrieving Recalls: …"); it fails this way consistently on larger queries (every 30-day request on 2026-10-08, while 7–21-day ones succeeded). So the ingest requests its window in 7-day chunks, treats that error record, 5xx responses, and network errors as an outage, and retries each chunk up to five times with backoff (10 s, doubling). If any chunk still fails, the whole run fails before writing anything.

After the API, each run reads [CPSC's own list of recalls](https://www.cpsc.gov/s3fs-public/recall-data/recalls_recall_listing.csv), one CSV file of about 19 MB that CPSC rewrites about once a week ([`src/lib/cpsc-file.ts`](../src/lib/cpsc-file.ts), [`scripts/recall-list.ts`](../scripts/recall-list.ts)). What it says about a recall's remedy, hazard, shops and injuries is saved beside the API's words, in the `listed` column, and only where it changed. The file is taken whole or not at all: if it cannot be downloaded, stops partway, lacks a column or has fewer than 9,000 rows, the run warns and every recall keeps what the last good file said. New recalls take up to a week to appear in it; until then `listed` is empty.

A record that CPSC sends without something a recall cannot do without, such as its title, is skipped with a warning on the run, and the site keeps what it had for it. More than three in one run mean that CPSC changed its format, and the run fails. A stored recall missing from CPSC's answer is asked for by its ID before it is deleted, since CPSC may only have changed its date.

## When CPSC's data is wrong

`RecallID` is not a stable identity: CPSC has published one recall under two IDs and later reused the spare ID for an unrelated recall. After upserting, the ingest removes stored recalls that CPSC has withdrawn (dated inside the fetched window, ID no longer returned) or reassigned (ID returned with a different recall number), and logs their IDs. It skips the cleanup — with a warning on the Actions run — if CPSC returned nothing or more than 10 rows would go. As a backstop, the build shows only one row per recall number, so a duplicate never reaches the page even before the ingest removes it. The cleanup only looks at CPSC rows; NHTSA rows would otherwise all read as withdrawn.

Nor is a CPSC title always the recall's own: the API has sent a pool recall under a plush toy recall's title. The link to CPSC's notice, in the same record, has had the right words each time, so the build compares the two and uses the link's words when the title is plainly another recall's ([`src/lib/recall-title.ts`](../src/lib/recall-title.ts)). The database keeps what CPSC sent, and the build logs which recalls it changed (`[titles] …`). A link has no punctuation, so those titles read a little plainer.

The same goes for its other texts, which can be another product's, or years old: a gate's page said it was sold only by a fidget toy shop. So the remedy, its options, the hazard, the shops and the injuries come from [CPSC's own list](#loading-cpsc-recalls) wherever it has them, and from the API only where it does not: for the newest recalls, for a field the list leaves empty, and for a hazard whose link the file cut off, along with the words after it. The database holds both (`assembleRecallDetails` in [`src/lib/recall-details.ts`](../src/lib/recall-details.ts) chooses), and hazard categories follow the text that is shown.

## When a refund has ended

CPSC's API keeps offering a remedy as it was first announced, even after the company has closed or stopped answering. Where the company has closed, the list usually says so ("Dispose, No Remedy Available", shown as "None available · Dispose of it"), and the page follows it. In other cases only a later safety warning says that the refund has ended, or the list says to dispose of the product without a word about the refund. For those, [`src/lib/recall-notes.ts`](../src/lib/recall-notes.ts) holds a note, by recall number. It replaces the remedy on the recall's page, in lists, search, My gear and the feeds, whatever the API and the list say, and leads to CPSC's own words. The first instructions stay below it on the page, marked as older. A note never says more than CPSC does. Take one out once the list says it as plainly, and put its warning in `SETTLED_WARNINGS` there.

To find the next one, the [`Check CPSC warnings`](deployment.md#check-cpsc-warnings) workflow reads CPSC's [file of safety warnings](https://www.cpsc.gov/s3fs-public/recall-data/product_safety_warning_listing.csv) every week ([`scripts/check-warnings.ts`](../scripts/check-warnings.ts)). It fails while a warning about a children's product mentions a recall and is not settled in `recall-notes.ts`. Most warnings say that the seller has _not_ agreed to a recall, and those pass; anything else counts, since CPSC words it differently almost every time. Of the 245 warnings about children's products from 2018 to December 2026, 14 counted, and five of them needed a note. For each one it names, read the warning, then add either a note, if it changes what a recall on this site offers, or a line in `SETTLED_WARNINGS` saying why it does not. To run it on a downloaded copy: `WARNINGS_CSV=./warnings.csv npx tsx scripts/check-warnings.ts`.

## Car seats

The NHTSA ingest has no window: it keeps campaigns with a recall date on or after `NHTSA_MIN_RECALL_DATE` in [`src/lib/nhtsa.ts`](../src/lib/nhtsa.ts) (2021-01-01; seats expire 6 to 10 years after manufacture), a few dozen in all, so every run reloads them and picks up corrections to older ones. The cutoff is fixed. If you move it later, the ingest stops loading the older campaigns, but its cleanup will usually skip removing them (more than 10 at once), so delete them by hand, hazards and remedy options first:

```sql
DELETE FROM hazards WHERE recall_id IN (SELECT recall_id FROM recalls WHERE source = 'nhtsa' AND recall_date < '2021-01-01');
DELETE FROM remedy_options WHERE recall_id IN (SELECT recall_id FROM recalls WHERE source = 'nhtsa' AND recall_date < '2021-01-01');
DELETE FROM recalls WHERE source = 'nhtsa' AND recall_date < '2021-01-01';
```

Each run downloads with up to four attempts (10 s backoff, doubling), fails rather than storing anything if a child-seat row has an unexpected number of fields, campaign number or date, and fails if the file holds no car seat recalls at all. Afterwards it removes stored NHTSA recalls whose campaign is no longer in the file, with the same guards as the CPSC cleanup.

# Astro Baby Item Recalls

A web application built with Astro that surfaces children's product recalls from the U.S. Consumer Product Safety Commission (CPSC), with search and browsing by product type or hazard.

This project aims to provide a user experience similar to the CPSC's SaferProducts.gov Public Search, focusing specifically on baby item recalls.

## Why

[cpsc.gov/Recalls](https://www.cpsc.gov/Recalls) publishes every consumer product recall, but it has no usable filter for baby and children's products: the API's category fields come back empty, so a parent checking a crib has to scroll past space heaters and power tools. Car seats are a second gap. They are regulated by NHTSA, not the CPSC, so they never appear in the CPSC data at all.

The alternatives each cover part of this. Kids In Danger and Babylist send newsletters and curated lists (Babylist only includes major brands or recalls over about 1,000 units), Consumer Reports keeps an edited list that is partly paywalled, and parenting sites publish articles that go stale. None is a complete, searchable, daily-updated list of children's product recalls. This site aims to be that list: every CPSC recall since 2018 that matches a children's-product keyword (see [How it works](#how-it-works)), plus every NHTSA child-seat recall since 2021, browsable by product type and hazard. Wherever a search can come up empty, the site says how far back it goes (`src/lib/coverage.ts`). It also says there that CPSC's safety warnings, for unsafe products without a recall, are not collected yet, and links to them (`src/components/WarningsNotice.tsx`).

## How it works

Recall data is **not** fetched from the agencies at page load. A scheduled ingest job pulls from the CPSC API and the NHTSA recalls flat file into a [Turso](https://turso.tech) (libSQL) database, and the site is statically built from that database. This keeps pages fast and independent of CPSC API availability, at the cost of one extra moving part: **new data only reaches the site when the site is rebuilt**, which the workflows handle automatically.

```
CPSC API ──────────ingest──────┐
                               ▼
NHTSA flat file ──ingest:nhtsa──▶  Turso  ──astro build──▶  static site  ──▶  GitHub Pages
```

Car seat recalls come from NHTSA, since the CPSC does not regulate them. NHTSA has a recalls API, but it looks recalls up by vehicle make, model and year, with no way to list car seat recalls. So `scripts/ingest-nhtsa.ts` downloads [`FLAT_RCL_POST_2010.zip`](https://static.nhtsa.gov/odi/ffdd/rcl/FLAT_RCL_POST_2010.zip) (about 15 MB, refreshed daily; field list in [`RCL.txt`](https://static.nhtsa.gov/odi/ffdd/rcl/RCL.txt)), keeps the rows whose `RCLTYPECD` is `C` (child restraint), and groups them into one recall per campaign, in the same shape as a CPSC record — see [`src/lib/nhtsa.ts`](src/lib/nhtsa.ts). Each NHTSA recall is stored with `source = 'nhtsa'`, a synthetic `recall_id` of 1,000,000,000 plus the campaign's digits (CPSC IDs are five digits), and the campaign number as its recall number; its page lives at `/recalls/nhtsa-<campaign>/`. NHTSA publishes no photos, retailers or injury counts, so those sections are absent on car seat pages, and its remedy options are read from the corrective-action text.

The CPSC API has no usable product category field, so children's products are identified by keyword matching. A recall is kept when it matches a product type (see below), is novelty candy, cites a federal rule that covers only children's products (the toy standard, the phthalates ban, the small parts ban, the lead content limit), comes from a children's brand such as Mattel or Crayola, or when its title, product names, or description name a child audience. Clothing, footwear and ATVs are as often an adult's, so those need a child audience too. Phrases that mention children without saying who the product is for ("child-resistant packaging", "child poisoning", "keep children away") are ignored. Hazard text is only read for those rule citations, never for the word "children": nearly every hazard paragraph names children as the victims, which used to let in lighters, coin-battery tea lights, and fuel cans.

Each ingest run lists, in the run's GitHub summary, the rejected recalls from the past week whose hazard text mentions children. That is where a children's product the filter missed would show up; most entries are household products and need nothing. Those terms live in [`src/lib/recalls.ts`](src/lib/recalls.ts) and are the main knob for tuning what the site shows. When only one recall is wrong, settle it by number in [`src/lib/recall-decisions.ts`](src/lib/recall-decisions.ts), which overrules the filter, rather than adding a word that could change others.

A record that CPSC sends without something a recall cannot do without, such as its title, is skipped with a warning on the run, and the site keeps what it had for it. More than three in one run mean that CPSC changed its format, and the run fails. A stored recall missing from CPSC's answer is asked for by its ID before it is deleted, since CPSC may only have changed its date.

The daily ingest only filters what it fetches, and the stale-recall cleanup deliberately ignores the filter, so tightening it leaves the recalls it now rejects in the database. Every field the filter reads is stored, so `npm run prune` re-checks the stored CPSC recalls and lists the ones that fail; `npm run prune -- --apply` deletes them. Run it after any change that narrows the filter or a `pattern` in `PRODUCT_FAMILIES`.

The filter is applied at ingest, so after loosening it, run a wide ingest once (for example `gh workflow run "Ingest recalls" -f days=200`) to load what it used to reject.

Hazard categories come from the `HAZARD_TAGS` table in the same file: the main hazard of each hazard paragraph, then any others the title names after "Due to". They are worked out on every build, not stored, so a change to the table shows on the next deploy. A recall that only says "injury hazard" has none.

Product types come from the `PRODUCT_FAMILIES` table in the same file, matched against the part of the title that names the product and the product names, falling back to the rest of the title and then the description. The large families (sleep, furniture, toys, outdoor, clothing) are split into narrower `kinds`, such as magnetic toys or dressers, and one kind (`rest`) takes what matches none of the others. A family's `pattern` also decides what the site keeps, while its `sorts` pattern only sorts recalls already kept, so a word like "bicycle" can go there without letting in adult bikes. Like hazards they are **not** stored: they are derived at build time from columns every recall already has, so editing the table takes effect on the next build for every recall, old and new, with no migration or re-ingest.

New recalls are sorted the same way on the build that follows each ingest. Two reports say when the table needs a hand. The ingest run's summary lists the past week's recalls that fit no type, or only "Other toys": add a term for any that belongs with others. And each build logs how many recalls matched a type (`[product-types] 1029/1071 recalls typed`) and puts a warning on the deploy run when a type reaches 100 recalls (`LONG_GROUP` in `src/lib/hazard-groups.ts`), which is the cue to split it.

## Features

- **_Searchable list:_** `/recalls/` lists every stored recall, newest first, 50 at a time with a Show more button, and keyword, product-type, hazard, and remedy filters that run in the browser over build-time data. The page carries only the first 50 rows; the full index is a static `/recalls/search-index.<hash>.json` the page preloads and fetches as it loads. The hash is of the entries' shape (their field names), so a page never pairs with a cached index its rows cannot read, while a daily data refresh keeps the name. To keep the file small it leaves out what the row already holds and the small words a query ignores (`searchableProse`). Keyword search includes company names, matches from the start of words, ignores punctuation and model separators, knows other names for common products ("playpen" finds play yards; the lists are in `src/lib/search.ts`), and forgives a single typo in a word of at least five letters that no recall contains. Recalls that say the words in their title or product name come first, then those that say them elsewhere, then those that only belong to a category named for them. Filters sync to `?q=`, `?type=`, `?hazard=`, and `?remedy=`, so a search can be shared, and the home page's search box hands off to it. On phones the three filters fold away behind a button. A recall opened from a search, or from a product or hazard list, links back to it with its filters.
- **_Recall detail pages:_** `/recalls/<id>/` shows everything stored for a recall — every CPSC photo in a slider, product names and model numbers, hazards, remedy and remedy options, injuries, units, where sold, contact info, and the official CPSC link.
- **_Product browsing:_** `/products/` groups recalls by the kind of item (crib, car seat, stroller…), with a page per type — the way parents look for something they own. A recall covering several kinds appears under each. The products page shows the eleven families; one split into types (Toys, Clothing…) opens onto a page of those, such as `/products/magnetic-toys/`.
- **_Photos of what a type covers:_** the page of a split family, such as `/products/toys/`, shows up to three recalled products for each type instead of an icon. The build picks them (`src/lib/varied-photos.ts`): newest first, but only clear photos whose colours and names differ from those already on the page. It compares the thumbnails `npm run photos` makes, so a local build without them shows only the names.
- **_Hazard browsing:_** Recalls are tagged by hazard type with a page per hazard, each row showing a thumbnail and the remedy.
- **_My gear:_** `/my-gear/` checks a list of things a parent owns (brand, product, model) against the search index, in the browser. The list is kept in the address after the `#`, so it can be bookmarked or shared and never reaches a server; `localStorage` holds a copy and the last visit, which decides what is marked new. Matching (`src/lib/gear.ts`) is looser than search: it needs the brand plus any one word of the product or model, and ignores colours and years.
- **_RSS feeds:_** `/rss.xml` carries the 50 newest recalls by recall date, and `/products/<type>/rss.xml` the same for one product type or a whole family. They are static files written at build time, so a new recall reaches them with the daily rebuild.
- **_Light and dark themes:_** the header's Theme menu offers Auto, Light and Dark. Auto follows the device, as does a page without JavaScript. A choice is kept in `localStorage` (`baby-safety:theme`) and applied by an inline script before the page is drawn (`src/components/ThemeScript.astro`), so there is no flash of the other theme. The colors are two daisyUI themes at the top of `src/styles/global.css`. Printing always uses the light one.
- **_Food and formula notice:_** those recalls come from the FDA and are not collected, so a search that mentions them (terms in `src/lib/food.ts`) and the Feeding page both say so and link to the FDA.
- **_Paged lists:_** Product-type and hazard pages show 50 recalls each and continue at `/products/<type>/2/` or `/hazards/<hazard>/2/`, so the first page's address never changes. Each links into search already filtered to that type or hazard.
- **_Latest recalls:_** The home page shows the newest stored recalls and when the data was last updated.
- **_Not-found page and sitemap:_** a missing address gets a 404 page that leads with search (GitHub Pages serves `404.html` for any path under the site), and `@astrojs/sitemap` writes `sitemap-index.xml` for every page. Crawlers find the sitemap only when it is submitted to them (Google Search Console, Bing Webmaster Tools): there is no `robots.txt` to point at it, since crawlers only read one at the domain root and the site lives under `/astro-baby-item-recalls/`.
- **_Responsive design:_** Built with modern web standards for a good experience across devices.
- **_Fast & efficient:_** Statically built, with Astro's partial hydration for the interactive pieces.

## Technologies used

- **_Astro_** — static site builder, with **React** islands for interactive components
- **_Tailwind CSS_** + **daisyUI** — styling
- **_Turso / libSQL_** with **Drizzle ORM** — recall storage and queries
- **_Zod_** — validation of CPSC API responses
- **_CPSC Recalls API_** — the official recall data source

## Project layout

| Path                              | What lives there                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `src/pages/`                      | Routes — home, about, recall search/detail, product and hazard index/detail pages                                            |
| `src/components/`                 | Header/footer, the shared recall list row, and the search island                                                             |
| `src/db/schema.ts`                | Drizzle schema: `recalls`, `hazards`, `remedy_options`                                                                       |
| `src/db/client.ts`                | libSQL client; reads `DATABASE_URL` / `DATABASE_AUTH_TOKEN`                                                                  |
| `src/lib/recalls.ts`              | CPSC API parsing, child-product matching, hazard tag and product-type tables                                                 |
| `src/lib/recall-data.ts`          | The build-time DB load every page shares (memoised per build)                                                                |
| `src/lib/recall-details.ts`       | Pure reshaping of DB rows into page data; also `hazard-groups.ts`, `search-index.ts`                                         |
| `src/lib/recall-title.ts`         | Swaps a title CPSC's API took from another recall for the words of its own link                                              |
| `src/lib/urls.ts`                 | `safeHttpUrl`, which keeps agency URLs that are not http(s) out of links and images                                          |
| `src/lib/search.ts`               | The keyword filter the search island runs in the browser; imports types only                                                 |
| `src/lib/product-types.ts`        | Build-time grouping of recalls by product type, with the coverage log line                                                   |
| `src/lib/varied-photos.ts`        | Picks photos that look different from each other for the product tiles; uses sharp                                           |
| `src/db/migrations/`              | Hand-written SQL migrations, applied manually to an existing database                                                        |
| `scripts/ingest.ts`               | The ingest job — fetches CPSC recalls and upserts into Turso                                                                 |
| `scripts/ingest-nhtsa.ts`         | The NHTSA ingest — downloads the recalls flat file and upserts its car seat campaigns                                        |
| `scripts/fetch-nhtsa.ts`          | Downloads the flat file with retries and streams its child-seat rows through `unzip -p`                                      |
| `src/lib/nhtsa.ts`                | NHTSA row parsing, campaign grouping, and conversion to the CPSC record shape                                                |
| `scripts/fetch-recalls.ts`        | Fetches the window in 7-day chunks, retrying CPSC outages with backoff                                                       |
| `scripts/upsert-recall.ts`        | One recall's writes, as a single atomic `db.batch`                                                                           |
| `scripts/remove-stale.ts`         | Removes recalls CPSC has withdrawn or whose RecallID it reused for another recall                                            |
| `scripts/build-photos.ts`         | Pre-build step: saves two smaller WebP copies of each recall photo in `public/thumbs/` and `public/photos/` (skips failures) |
| `integrations/preload-islands.ts` | Post-build step: preloads the scripts (and the chunks they import) of pages with a `client:load` island                      |
| `e2e/`                            | Playwright + axe accessibility checks, run against a fixture database                                                        |
| `drizzle.config.ts`               | Drizzle Kit config for generating/applying migrations                                                                        |

## Local development

Requires Node 24+ — the version in `.nvmrc`, which CI matches (`nvm use` picks it up).

```bash
npm install
```

Create a `.env` with your database credentials:

```bash
DATABASE_URL=libsql://your-database.turso.io
DATABASE_AUTH_TOKEN=your-token
```

Both are optional locally — without `DATABASE_URL` the client falls back to a local SQLite file at `file:./data/recalls.db`. The fallback is skipped in CI (where `CI` is set): a missing `DATABASE_URL` stops the build with a clear error, and a CI build that finds no recalls fails rather than publishing an empty site.

For an existing database, apply the files in [`src/db/migrations/`](src/db/migrations/) in order, once each, **before** deploying the code that needs them — the ingest and the build both fail against a database missing a column the schema declares. Then run a wider ingest, such as `INGEST_DAYS=200 npm run ingest`, to fill the new columns (product identifiers, the full photo list, company names) for existing recalls in that date window. Recalls outside the window keep working: they show their single stored photo. `0003_recall_source.sql` adds `source`, defaulting existing rows to `cpsc`; it needs no re-ingest. `0004_drop_hazard_tag.sql` is the exception to the order: it drops a column nothing reads any more, so run it **after** deploying.

Pages draw smaller WebP copies of CPSC's photos when `public/thumbs/` (list rows and the slider's strip) and `public/photos/` (the slider) have them; "View full size" opens CPSC's original in a viewer that can zoom in and step through the photos. The deploy workflow runs `npm run photos` before building and caches both folders between runs; without it (local and fixture builds) pages show the originals. Copies put see-through photos on white, so products stay visible on a dark page; after changing how copies are made, raise the version in the workflow's `photos-v2-` cache key, or the old ones are kept.

```bash
npm run dev      # dev server
npm run build    # production build (queries the database at build time)
npm run preview  # preview the built site
npm run format   # prettier
npm run check    # astro check — type-checks .astro, .ts, and .tsx
npm test         # vitest unit tests; no database or network needed
npm run test:a11y # browser accessibility checks; builds with a temporary fixture database
```

Tests sit next to the code they cover (`*.test.ts`). The DB-facing modules are kept thin so the logic worth testing lives in pure functions; the ingest upsert is the exception, and its test runs against a throwaway SQLite file in the OS temp directory, never `DATABASE_URL`. That file's tables are generated from `src/db/schema.ts`, so the tests always run against the current schema.

Populate the database:

```bash
npm run ingest              # last 30 days, plus one 90-day slice of older recalls
INGEST_DAYS=200 npm run ingest   # only the last 200 days
INGEST_DAYS=900 INGEST_UNTIL=2025-04-30 npm run ingest   # only the 900 days up to a date
npm run ingest:nhtsa        # every NHTSA car seat recall since 2021 (needs `unzip`)
NHTSA_ZIP=./FLAT_RCL_POST_2010.zip npm run ingest:nhtsa   # from a downloaded copy
```

The ingest upserts on the CPSC `recallId`, so re-running it — at any window size — refreshes existing rows rather than duplicating them.

CPSC recalls are kept from `CPSC_MIN_RECALL_DATE` in [`src/lib/recalls.ts`](src/lib/recalls.ts) (2018-01-01). CPSC edits and withdraws recalls long after their date, so besides the last 30 days each daily run asks again for one 90-day slice of everything since then. The slices take turns by date, so each comes round about every five weeks; if CPSC is down for a slice, the run warns and carries on. To load a new database, or after moving the date back, run the "Ingest recalls" workflow by hand in slices, newest first, setting `days` and `until`. A few hundred requests in quick succession get the sender refused with a 403 for some time, so the ingest waits a second between them; keep a slice to about 900 days. Each recall's row and its hazard/remedy rows are written in one transaction, so a run that fails midway leaves every recall either fully updated or untouched. The log line reports how many recalls were new versus updated. The CPSC API intermittently fails on its side while still answering 200 OK, with a single fake recall (`RecallID` 0, title "Error retrieving Recalls: …"); it fails this way consistently on larger queries (every 30-day request on 2026-10-08, while 7–21-day ones succeeded). So the ingest requests its window in 7-day chunks, treats that error record, 5xx responses, and network errors as an outage, and retries each chunk up to five times with backoff (10 s, doubling). If any chunk still fails, the whole run fails before writing anything.

`RecallID` is not a stable identity, though: CPSC has published one recall under two IDs and later reused the spare ID for an unrelated recall. After upserting, the ingest removes stored recalls that CPSC has withdrawn (dated inside the fetched window, ID no longer returned) or reassigned (ID returned with a different recall number), and logs their IDs. It skips the cleanup — with a warning on the Actions run — if CPSC returned nothing or more than 10 rows would go. As a backstop, the build shows only one row per recall number, so a duplicate never reaches the page even before the ingest removes it. The cleanup only looks at CPSC rows; NHTSA rows would otherwise all read as withdrawn.

Nor is a CPSC title always the recall's own: the API has sent a pool recall under a plush toy recall's title. The link to CPSC's notice, in the same record, has had the right words each time, so the build compares the two and uses the link's words when the title is plainly another recall's ([`src/lib/recall-title.ts`](src/lib/recall-title.ts)). The database keeps what CPSC sent, and the build logs which recalls it changed (`[titles] …`). A link has no punctuation, so those titles read a little plainer.

The NHTSA ingest has no window: it keeps campaigns with a recall date on or after `NHTSA_MIN_RECALL_DATE` in [`src/lib/nhtsa.ts`](src/lib/nhtsa.ts) (2021-01-01; seats expire 6 to 10 years after manufacture), a few dozen in all, so every run reloads them and picks up corrections to older ones. The cutoff is fixed. If you move it later, the ingest stops loading the older campaigns, but its cleanup will usually skip removing them (more than 10 at once), so delete them by hand, hazards and remedy options first:

```sql
DELETE FROM hazards WHERE recall_id IN (SELECT recall_id FROM recalls WHERE source = 'nhtsa' AND recall_date < '2021-01-01');
DELETE FROM remedy_options WHERE recall_id IN (SELECT recall_id FROM recalls WHERE source = 'nhtsa' AND recall_date < '2021-01-01');
DELETE FROM recalls WHERE source = 'nhtsa' AND recall_date < '2021-01-01';
```

Each run downloads with up to four attempts (10 s backoff, doubling), fails rather than storing anything if a child-seat row has an unexpected number of fields, campaign number or date, and fails if the file holds no car seat recalls at all. Afterwards it removes stored NHTSA recalls whose campaign is no longer in the file, with the same guards as the CPSC cleanup.

## Accessibility

The site targets WCAG 2.2 AA: keyboard-visible focus, a skip link to the main landmark, labeled search controls with a polite result-count status, responsive layouts, reduced-motion and forced-color support, and readable content without JavaScript. Product identifiers and remedy text are not visually truncated.

Run `npx playwright install chromium` once before `npm run test:a11y`. The browser suite builds representative pages with a disposable SQLite database, never production credentials. It checks axe WCAG A/AA rules and best practices at desktop and 320 CSS pixels (and fails on text whose contrast axe could not judge, which it would otherwise pass over), contrast again in the dark theme, contrast axe does not cover (placeholders, inactive buttons, hovered links), keyboard skip navigation and filtering, text-spacing reflow, no-JavaScript fallback, and focus in forced-color/reduced-motion mode. Deployment runs these checks before building with Turso data.

Automated checks do not establish WCAG conformance, and NVDA and VoiceOver have not been tested. Before releases, manually check Orca/Firefox and TalkBack/Chrome reading order and result announcements, keyboard focus visibility and lack of traps, 200% text zoom and 400% browser zoom without clipped content, and the accuracy of CPSC-supplied photo descriptions. API content and untested browser/assistive-technology combinations can still introduce accessibility barriers.

## Deployment

The site deploys to GitHub Pages at the `site`/`base` configured in [`astro.config.mjs`](astro.config.mjs), driven by two workflows.

### `Ingest recalls` — [`.github/workflows/ingest.yml`](.github/workflows/ingest.yml)

Runs `npm run ingest`, then `npm run ingest:nhtsa`, against Turso. The NHTSA step has `continue-on-error`, so an NHTSA outage shows as a failed step and a warning on the run, but still lets the run succeed and the rebuild publish the CPSC update. The home page then dates the two sources separately.

- **Daily** at 12:00 UTC (`0 12 * * *`)
- **Manually**, via Actions → _Ingest recalls_ → _Run workflow_, or `gh workflow run "Ingest recalls" -f days=200`

Manual runs take a `days` input (default `200`) that becomes `INGEST_DAYS`. Scheduled runs leave it empty and use the script's 30-day default — a deliberately wide margin over the 1-day gap, because CPSC sometimes publishes recalls with a backdated `RecallDate` that a tighter window would miss.

### `Deploy Astro site to GitHub Pages` — [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)

Runs the checks below, then builds and publishes. Triggered by pushes to `main`, manual dispatch, and — via `workflow_run` — the completion of `Ingest recalls`. That last trigger is what gets fresh data onto the site: the build reads Turso, so ingested rows are invisible until a rebuild.

A few things about this workflow that are easy to trip over:

- `workflow_run` fires on _any_ conclusion, so the `checks` job is guarded on `conclusion == 'success'` and the build job needs it. A failed ingest produces a deploy run that skips everything rather than republishing against a half-written database.
- The `workflows: ['Ingest recalls']` trigger matches the ingest workflow's `name:` **as a string**. Rename one without the other and the chain silently stops — no error, deploys just stop happening after ingests.
- `concurrency: pages` with `cancel-in-progress: false` queues overlapping deploys instead of racing them, so the live site is never left half-published.

### `Checks` — [`.github/workflows/ci.yml`](.github/workflows/ci.yml)

Formatting, type check, unit tests, the accessibility checks and, on pull requests only, `npm audit`, which fails on a high or critical vulnerability in a dependency. Runs on every pull request, and the deploy workflow calls the same file before building, so a change is checked before it merges and again before it ships. When a vulnerable package has no fixed release from the package that uses it, an entry under `overrides` in `package.json` asks for the fixed version. Take an entry out once its parent asks for that version itself: `svgo` for `css-select` 7. None of it needs the database or any secret.

### Required secrets

The ingest and deploy workflows need these as **repository** secrets (Settings → Secrets and variables → Actions):

| Secret                  | Value                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `TURSO_DATABASE_URL`    | The `libsql://...` URL for your database                                                             |
| `TURSO_AUTH_TOKEN`      | A Turso auth token with write access, used by the ingest                                             |
| `TURSO_READ_ONLY_TOKEN` | A read-only token (`turso db tokens create <db> --read-only`) for the deploy build, which only reads |

They must be repository secrets, not environment secrets. Only the `deploy` job is scoped to the `github-pages` environment; the `build` and `ingest` jobs run unscoped, so environment-scoped secrets would be invisible to exactly the two jobs that need database access.

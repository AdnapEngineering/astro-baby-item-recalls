# Development

## Set up

Requires Node 24+ — the version in `.nvmrc`, which CI matches (`nvm use` picks it up).

```bash
npm install
```

Without a `.env`, the site uses a local SQLite file. Create it once, then load some recalls:

```bash
mkdir -p data && DATABASE_URL=file:./data/recalls.db npx drizzle-kit push
npm run ingest
```

To use a hosted database instead, put its credentials in a `.env`:

```bash
DATABASE_URL=libsql://your-database.turso.io
DATABASE_AUTH_TOKEN=your-token
```

The local file is `data/recalls.db`. That fallback is skipped in CI (where `CI` is set): a missing `DATABASE_URL` stops the build with a clear error, and a CI build that finds no recalls fails rather than publishing an empty site.

## Commands

```bash
npm run dev      # dev server
npm run build    # production build (queries the database at build time)
npm run preview  # preview the built site
npm run format   # prettier
npm run check    # astro check — type-checks .astro, .ts, and .tsx
npm test         # vitest unit tests; no database or network needed
npm run test:a11y # browser accessibility checks; builds with a temporary fixture database
```

Commands that load recalls are in [Recall data](recall-data.md#loading-cpsc-recalls).

## Tests

Tests sit next to the code they cover (`*.test.ts`). The DB-facing modules are kept thin so the logic worth testing lives in pure functions; the ingest upsert is the exception, and its test runs against a throwaway SQLite file in the OS temp directory, never `DATABASE_URL`. That file's tables are generated from `src/db/schema.ts`, so the tests always run against the current schema. Tests that need a recall or a search entry build it with `src/lib/test-recalls.ts`, the way the build does.

### Accessibility checks

Run `npx playwright install chromium webkit` once before `npm run test:a11y`. The tests are in `e2e/`, one file per part of the site, with what they share in `e2e/helpers.ts`; import `test` from there, since it also sets the date. They run four at a time, on port 4322 unless `E2E_PORT` says otherwise, and a failed one leaves a trace in `test-results/` (in CI, an artifact of the run) to open with `npx playwright show-trace`. The browser suite builds representative pages with a disposable SQLite database, never production credentials. It checks axe WCAG A/AA rules and best practices at desktop and 320 CSS pixels (and fails on text whose contrast axe could not judge, which it would otherwise pass over), contrast again in the dark theme, contrast axe does not cover (placeholders, inactive buttons, hovered links), that every control shows an outline when Tab reaches it, that links to a new tab say so, keyboard skip navigation and filtering, text-spacing reflow, phones with text at twice its size, no-JavaScript fallback, and focus in forced-color/reduced-motion mode. Tests tagged `@webkit` run in Safari's engine as well. Deployment runs these checks before building with Turso data.

Automated checks do not establish WCAG conformance, and NVDA and VoiceOver have not been tested. WebKit on Linux is Safari's engine, not Safari on an iPhone. Before releases, manually check Orca/Firefox and TalkBack/Chrome reading order and result announcements, keyboard focus visibility and lack of traps, 200% text zoom and 400% browser zoom without clipped content, and the accuracy of CPSC-supplied photo descriptions. API content and untested browser/assistive-technology combinations can still introduce accessibility barriers.

## Database changes

For an existing database, apply the files in [`src/db/migrations/`](../src/db/migrations/) in order, once each, **before** deploying the code that needs them — the ingest and the build both fail against a database missing a column the schema declares. Then run a wider ingest, such as `INGEST_DAYS=200 npm run ingest`, to fill the new columns (product identifiers, the full photo list, company names) for existing recalls in that date window. Recalls outside the window keep working: they show their single stored photo. `0003_recall_source.sql` adds `source`, defaulting existing rows to `cpsc`; it needs no re-ingest. `0005_listed.sql` adds `listed`, what CPSC's own list says about a recall; it is empty until the next ingest, of any window, fills it for every recall at once. Until then pages fall back on the API's words, refunds that have ended included, so run that ingest from the new code before deploying it. The code before it never names the column, so it keeps working once the column is there. `0004_drop_hazard_tag.sql` is the exception to the order: it drops a column nothing reads any more, so run it **after** deploying.

## Photos

Pages draw smaller WebP copies of CPSC's photos when `public/thumbs/` (list rows and the slider's strip) and `public/photos/` (the slider) have them; "View full size" opens CPSC's original in a viewer that can zoom in and step through the photos. The deploy workflow runs `npm run photos` before building and caches both folders between runs; without it (local and fixture builds) pages show the originals. Copies put see-through photos on white, so products stay visible on a dark page; after changing how copies are made, raise the version in the workflow's `photos-v2-` cache key, or the old ones are kept.

## Project layout

| Path                              | What lives there                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `src/pages/`                      | Routes — home, about, recall search/detail, product and hazard index/detail pages                                            |
| `src/components/`                 | Header/footer, the shared recall list row, and the search island                                                             |
| `src/db/schema.ts`                | Drizzle schema: `recalls`, `hazards`, `remedy_options`                                                                       |
| `src/db/client.ts`                | libSQL client; reads `DATABASE_URL` / `DATABASE_AUTH_TOKEN`                                                                  |
| `src/lib/recalls.ts`              | CPSC API parsing, child-product matching, hazard tag and product-type tables                                                 |
| `src/lib/cpsc-file.ts`            | Reads the CSV files CPSC publishes: its list of recalls, and its list of warnings                                            |
| `src/lib/recall-data.ts`          | The build-time DB load every page shares (memoised per build)                                                                |
| `src/lib/recall-details.ts`       | Pure reshaping of DB rows into page data; also `hazard-groups.ts`, `search-index.ts`                                         |
| `src/lib/recall-title.ts`         | Swaps a title CPSC's API took from another recall for the words of its own link                                              |
| `src/lib/urls.ts`                 | `safeHttpUrl`, which keeps agency URLs that are not http(s) out of links and images                                          |
| `src/lib/search.ts`               | The keyword filter the search island runs in the browser; imports types only                                                 |
| `src/lib/product-types.ts`        | Build-time grouping of recalls by product type, with the coverage log line                                                   |
| `src/lib/varied-photos.ts`        | Picks photos that look different from each other for the product tiles; uses sharp                                           |
| `src/db/migrations/`              | Hand-written SQL migrations, applied manually to an existing database                                                        |
| `scripts/ingest.ts`               | The ingest job — fetches CPSC recalls and upserts into Turso                                                                 |
| `scripts/ingest-window.ts`        | One window of that job: stores its children's recalls, then removes those CPSC no longer has                                 |
| `scripts/ingest-nhtsa.ts`         | The NHTSA ingest — downloads the recalls flat file and upserts its car seat campaigns                                        |
| `scripts/fetch-nhtsa.ts`          | Downloads the flat file with retries and streams its child-seat rows through `unzip -p`                                      |
| `src/lib/nhtsa.ts`                | NHTSA row parsing, campaign grouping, and conversion to the CPSC record shape                                                |
| `scripts/fetch-recalls.ts`        | Fetches the window in 7-day chunks, retrying CPSC outages with backoff                                                       |
| `scripts/recall-list.ts`          | Downloads CPSC's own list of recalls and saves what it says about each stored one                                            |
| `scripts/upsert-recall.ts`        | One recall's writes, as a single atomic `db.batch`                                                                           |
| `scripts/check-warnings.ts`       | The weekly check for CPSC warnings that may have ended a recall's refund                                                     |
| `scripts/remove-stale.ts`         | Removes recalls CPSC has withdrawn or whose RecallID it reused for another recall                                            |
| `scripts/build-photos.ts`         | Pre-build step: saves two smaller WebP copies of each recall photo in `public/thumbs/` and `public/photos/` (skips failures) |
| `integrations/preload-islands.ts` | Post-build step: preloads the scripts (and the chunks they import) of pages with a `client:load` island                      |
| `e2e/`                            | Browser tests (Playwright, with axe), run against a fixture database                                                         |
| `drizzle.config.ts`               | Drizzle Kit config for generating/applying migrations                                                                        |

# Baby Item Recalls

Check whether a crib, car seat, toy or anything else you own for a child has been recalled in the US. It's one searchable list of recalls from two government agencies, updated every day.

**Try it: [adnapengineering.github.io/astro-baby-item-recalls](https://adnapengineering.github.io/astro-baby-item-recalls/)**, or go straight to [recalls for high chairs](https://adnapengineering.github.io/astro-baby-item-recalls/recalls/?q=high+chair).

![The home page on a computer: search beside a photo of a family, then three numbered steps for checking a product](docs/home-wide.webp)

![Three phone screens: the home page, headed "Check your child's gear for recalls", search results for "high chair", and a high chair recall that opens with "Is yours included?", its model number in bold](docs/screens.webp)

## Why I built it

The Consumer Product Safety Commission (CPSC) publishes every product recall, but its data has no usable category for children's products. A parent checking a crib has to scroll past space heaters and power tools. Car seats aren't there at all, because a different agency, NHTSA, handles them.

Newsletters and curated lists cover part of this, but none of them is complete, searchable and updated every day.

## What it does

- **Search** by product, brand or store. It handles typos, knows that a "playpen" is a play yard, and filters by product type, hazard and remedy. Searches can be shared as links.
- **Browse** by product type or hazard.
- **Tell if yours is included.** Each recall opens with the model numbers, dates and labels to compare, in the notice's own words, then what to do, photos, details and how to contact the company.
- **Check everything at once** with My gear, a list of what you own. The list stays in your browser and its link, and is never sent to a server.
- **Follow new recalls** by RSS, for everything or one product type.
- **Know what's missing.** CPSC recalls go back to 2018 and car seats to 2021. Food and formula aren't covered, and the site says so where it matters.

[Features in detail](docs/features.md) has the rest.

## How it works

```
CPSC API ──────────ingest──────┐
                               ▼
NHTSA flat file ──ingest:nhtsa──▶  Turso  ──astro build──▶  static site  ──▶  GitHub Pages
```

A daily GitHub Actions job collects recalls from both agencies, keeps the ones for children's products and saves them to a database. Astro then builds every page from that database. Visitors never wait on CPSC, and if an update fails, the site keeps what it had.

Search runs in the browser on one file, so there's no server to look after. [PLAN.md](PLAN.md) covers why I built it this way, what each choice cost and what went wrong.

**Built with** Astro, React, TypeScript, Tailwind, daisyUI, Turso (SQLite), Drizzle and Zod.

**Tested with** more than 700 unit tests (Vitest) and more than 100 browser tests (Playwright), which include accessibility scans with axe. They run on every pull request, and again before new code goes live.

## Run it

You need Node 24 or later. No account or credentials are needed, because it uses a local SQLite file by default.

```bash
npm install
mkdir -p data && DATABASE_URL=file:./data/recalls.db npx drizzle-kit push   # create the database
npm run ingest                                                              # load recent recalls
npm run dev
```

| Command             | What it does                                                            |
| ------------------- | ----------------------------------------------------------------------- |
| `npm test`          | Unit tests                                                              |
| `npm run test:a11y` | Browser tests (run `npx playwright install chromium webkit` once first) |
| `npm run check`     | Type check                                                              |
| `npm run build`     | Builds the site                                                         |

## More detail

- [PLAN.md](PLAN.md): the main decisions, what went wrong and what's next
- [Recall data](docs/recall-data.md): where recalls come from, which are kept and how mistakes are handled
- [Features in detail](docs/features.md): how search, My gear and the rest behave
- [Development](docs/development.md): setup, tests, database changes and project layout
- [Deployment](docs/deployment.md): the daily update, the release checks and the secrets they need

The site isn't affiliated with CPSC or NHTSA. A product that isn't listed may still have been recalled, so check with the agency too.

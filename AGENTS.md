# Notes for AI agents

Baby Item Recalls lets parents check whether something they own for a child has been recalled. It is a static Astro site, rebuilt daily from a Turso database. This file holds the rules that are easy to break. The reasons and details are in the linked docs.

## Read first

- [PLAN.md](PLAN.md): the main decisions, what they cost and what went wrong. Don't reopen one without asking.
- [docs/development.md](docs/development.md): setup, commands, tests, migrations and what lives where.
- [docs/recall-data.md](docs/recall-data.md): how recalls are chosen, sorted and corrected. Read it before touching `src/lib/recalls.ts` or a script in `scripts/`.
- [docs/deployment.md](docs/deployment.md): the workflows, and which names other workflows depend on.

## Live data

A local `.env` may point at the live database, and the scripts load it on their own.

- **Ask before running anything that writes to it:** `npm run ingest`, `npm run ingest:nhtsa`, `npm run prune -- --apply`, `drizzle-kit push` or a migration. To work locally, use a SQLite file, as docs/development.md describes.
- Never print or commit what is in `.env`.
- **Never call the CPSC API in parallel or in quick succession.** It answers a few hundred fast requests with a 403 that lasts. Keep the pause in `scripts/fetch-recalls.ts`.

## Checks

Run all four before opening a pull request:

```sh
npm run format:check
npm run check
npm test
npm run test:a11y -- --reporter=line
```

The unit and browser tests use throwaway databases and need no credentials. If another session is running the browser tests, put a free port in front, such as `E2E_PORT=4391`.

`astro dev` and `astro preview` move to the background when an agent starts them. Stop a leftover one with `npx astro dev stop` or `npx astro preview stop`.

## Recalls

- **Never let "no results" sound like "safe".** Wherever a search can come up empty, say what the site doesn't cover.
- **A wrong recall is worse than a late one.** When CPSC's data looks broken, stop or keep the last good copy instead of guessing.
- Prefer a check that works on every recall to a hand-written brand or name rule. When only one recall is wrong, settle it by number in `src/lib/recall-decisions.ts`.
- Say no more than CPSC or NHTSA does about a hazard or a remedy.

## Privacy

- A My gear list stays in the browser and in the link after the `#`. Never send it anywhere or log it.
- Nothing people type may go to a third party. That includes `?q=` on the search page, which many analytics scripts send by default.

## Tests

- Find things with `getByRole`, `getByLabel` or `getByText`. Use CSS or `data-` hooks only for what has no role, such as `<head>` tags or a box being measured. If two elements match, narrow it to a region.
- A new test counts only once you have seen it fail: break the code, watch the test catch it, then put the code back.
- Import `test` from `e2e/helpers.ts`, which also sets the date.
- Passing the accessibility checks is not proof that a page works with a screen reader. Say what was not tested by hand.

## Design

- Take icons from a professionally drawn open set, only the ones needed, and add the license to `src/components/CategoryIcon.licenses.txt`. Don't draw them by hand. Hugeicons, Tabler and IconPark are already in use.
- Use sentence case, and check both themes and a 320px wide screen.
- Pages have to stay useful without JavaScript.

## Pull requests

- One branch per change, merged into `main` by pull request. Never commit to `main`: every merge deploys.
- Base every pull request on `main`, even when it builds on another open one.
- Keep the docs in step with the code. PLAN.md is written in the first person: ask for the reason behind a decision instead of writing one.
- Stop after each milestone and report what changed, what you assumed and what you are unsure of.

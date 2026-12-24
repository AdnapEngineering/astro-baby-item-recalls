# Deployment

The site deploys to GitHub Pages at the `site`/`base` configured in [`astro.config.mjs`](../astro.config.mjs), driven by two workflows. Two more only check things.

## `Ingest recalls`

Defined in [`.github/workflows/ingest.yml`](../.github/workflows/ingest.yml).

Runs `npm run ingest`, then `npm run ingest:nhtsa`, against Turso. The NHTSA step has `continue-on-error`, so an NHTSA outage shows as a failed step and a warning on the run, but still lets the run succeed and the rebuild publish the CPSC update. The home page then dates the two sources separately.

- **Daily** at 12:17 UTC (`17 12 * * *`), though GitHub often starts it hours later. It also turns scheduled workflows off after 60 days without activity in the repository, and nothing here prevents that: enable the workflow again on the Actions page, then run it. Meanwhile every page says how old its data is (`src/components/StaleNotice.astro`).
- **Manually**, via Actions → _Ingest recalls_ → _Run workflow_, or `gh workflow run "Ingest recalls" -f days=200`

Manual runs take a `days` input (default `200`) that becomes `INGEST_DAYS`. Scheduled runs leave it empty and use the script's 30-day default — a deliberately wide margin over the 1-day gap, because CPSC sometimes publishes recalls with a backdated `RecallDate` that a tighter window would miss.

## `Deploy Astro site to GitHub Pages`

Defined in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml).

Runs the checks below, then builds and publishes. Triggered by pushes to `main`, manual dispatch, and — via `workflow_run` — the completion of `Ingest recalls`. That last trigger is what gets fresh data onto the site: the build reads Turso, so ingested rows are invisible until a rebuild.

A few things about this workflow that are easy to trip over:

- `workflow_run` fires on _any_ conclusion, so the jobs are guarded on `conclusion == 'success'`. A failed ingest produces a deploy run that skips everything rather than republishing against a half-written database.
- After an ingest only the data is new, so the checks are skipped **if this commit has passed them**: the `checked` job asks GitHub for the latest `checks / checks` result on the commit. If it failed, never ran, or GitHub does not answer, the checks run first, and the build waits for them. So a commit whose checks failed cannot go live with the next day's data, and nor does that data until `main` passes again.
- `checks / checks` is the name GitHub gives the job in `ci.yml` when `deploy.yml` calls it. Rename either job and the answer is always no: nothing breaks, but every rebuild runs the checks.
- The `workflows: ['Ingest recalls']` trigger matches the ingest workflow's `name:` **as a string**. Rename one without the other and the chain silently stops — no error, deploys just stop happening after ingests.
- `concurrency: pages` with `cancel-in-progress: false` queues overlapping deploys instead of racing them, so the live site is never left half-published.

## `Check CPSC warnings`

Defined in [`.github/workflows/warnings.yml`](../.github/workflows/warnings.yml).

Runs every Tuesday, or by hand, and fails while a CPSC warning may have ended a refund that a recall on this site still offers; [Recall data](recall-data.md#when-a-refund-has-ended) says what to do then. The failure is the message: GitHub emails it to whoever last changed the schedule. Nothing waits for this workflow, so the ingest and the deploy go on while it is red. It also fails if CPSC's file cannot be downloaded or read, since then nothing was checked.

## `Checks`

Defined in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

Formatting, type check, unit tests, the accessibility checks and, on pull requests only, `npm audit`, which fails on a high or critical vulnerability in a dependency. Runs on every pull request, and the deploy workflow calls the same file before building, so a change is checked before it merges and again before it ships. When a vulnerable package has no fixed release from the package that uses it, an entry under `overrides` in `package.json` asks for the fixed version. Take an entry out once its parent asks for that version itself: `svgo` for `css-select` 7. None of it needs the database or any secret.

## Required secrets

The ingest and deploy workflows need these as **repository** secrets (Settings → Secrets and variables → Actions):

| Secret                  | Value                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `TURSO_DATABASE_URL`    | The `libsql://...` URL for your database                                                             |
| `TURSO_AUTH_TOKEN`      | A Turso auth token with write access, used by the ingest                                             |
| `TURSO_READ_ONLY_TOKEN` | A read-only token (`turso db tokens create <db> --read-only`) for the deploy build, which only reads |

They must be repository secrets, not environment secrets. Only the `deploy` job is scoped to the `github-pages` environment; the `build` and `ingest` jobs run unscoped, so environment-scoped secrets would be invisible to exactly the two jobs that need database access.

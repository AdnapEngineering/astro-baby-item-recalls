import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RecallSummary } from '../lib/recall-details';
import { fdaKind } from '../lib/food';
import { withBase } from '../lib/nav';
import { prepareSearch, REMEDIES, searchRecalls, type Search } from '../lib/search';
import FoodNotice, { FDA_RECALLS } from './FoodNotice';
import RecallListItem from './RecallListItem';
import { useSearchIndex } from './useSearchIndex';
import { WarningsLink } from './WarningsNotice';

interface Props {
  /** The newest recalls, rendered on the server so the page has content before any fetch. */
  initial: RecallSummary[];
  /** How many recalls the full index holds. */
  total: number;
  /** Rows shown at first, and added by each "Show more". */
  pageSize: number;
  /** URL of the static JSON search index (every recall, with its search text). */
  indexUrl: string;
  /** How far back the recalls go; see coverageText. */
  coverage: string;
  hazards: { slug: string; label: string }[];
  /** Product families, each with its types: only itself when it is not split. */
  productGroups: {
    slug: string;
    label: string;
    types: { slug: string; label: string }[];
  }[];
}

type Filters = { query: string; hazard: string; type: string; remedy: string };

const countResults = (count: number) => `${count} result${count === 1 ? '' : 's'}`;
const countRecalls = (count: number) => `${count} recall${count === 1 ? '' : 's'}`;
const countMatches = (count: number, words: string) =>
  `${countRecalls(count)} ${count === 1 ? 'matches' : 'match'} ${words}`;

/** Said of a missing word with a digit, as a recall may cover a model its notice does not name. */
const modelsNote = ({ missing }: Search) =>
  missing.some(word => /\d/.test(word)) ? 'Notices do not list every model number. ' : '';

/** Said of results that do not have the words themselves, as "bouncer" also lists every swing. */
function categoryNote(count: number, named: number): string {
  if (count === named) return '';
  const others = `${count - named} ${count - named === 1 ? 'is' : 'are'}`;
  const which = named > 0 ? others : count === 1 ? 'It is' : 'All are';
  return `${which} only in a category with that name.`;
}

// Filters build-time data entirely in the browser — no API or DB calls — so search works
// on the static host and stays instant. The page carries only the first rows; the full index
// is a separate static JSON file, fetched once and cached by the browser, so it is neither
// inlined twice (rows plus island props) nor rendered in full before anyone searches.
export default function RecallSearch({
  initial,
  total,
  pageSize,
  indexUrl,
  coverage,
  hazards,
  productGroups,
}: Props) {
  // What the product filter can be set to: a whole family, or one type in it.
  const types = useMemo(
    () =>
      productGroups.flatMap(({ slug, label, types }) => [
        { slug, label, covers: types.map(t => t.slug) },
        ...types.filter(t => t.slug !== slug).map(t => ({ ...t, covers: [t.slug] })),
      ]),
    [productGroups]
  );
  const [query, setQuery] = useState('');
  const [hazard, setHazard] = useState('');
  const [type, setType] = useState('');
  const [remedy, setRemedy] = useState('');
  const [ready, setReady] = useState(false);
  // Phones only: the three filters stay folded away so that the results fit on the first screen.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const { entries, loadFailed, slow, retrying, retry } = useSearchIndex(indexUrl);
  useEffect(() => (entries ? prepareSearch(entries) : undefined), [entries]);
  const retried = useRef(false);
  const [visible, setVisible] = useState(pageSize);
  // The first rows rise in like the home page's; once someone searches or shows more, rows
  // just appear, so typing never replays the entrance on every keystroke.
  const [settled, setSettled] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const focusRow = useRef<number | null>(null);

  // "Show more" can disappear once everything is shown, so focus moves to the first new row.
  useEffect(() => {
    if (focusRow.current === null) return;
    list.current?.children[focusRow.current]?.querySelector('a')?.focus();
    focusRow.current = null;
  }, [visible]);

  // A retry that works removes the button that was pressed; focus moves to the search box, which
  // is enabled again, unless the visitor has moved on meanwhile.
  useEffect(() => {
    if (entries && retried.current && document.activeElement === document.body) {
      searchInput.current?.focus();
    }
  }, [entries]);

  // URL parameters let a search be bookmarked or shared, and let the home page's search
  // box hand off to this page. Read after hydration rather than in useState's initializer:
  // the server render had no URL, and differing initial state would break hydration.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setQuery(params.get('q') ?? '');
    const fromUrl = params.get('hazard');
    if (fromUrl && hazards.some(h => h.slug === fromUrl)) setHazard(fromUrl);
    const typeFromUrl = params.get('type');
    if (typeFromUrl && types.some(t => t.slug === typeFromUrl)) setType(typeFromUrl);
    const remedyFromUrl = params.get('remedy')?.toLowerCase();
    const matchingRemedy = REMEDIES.find(r => r.toLowerCase() === remedyFromUrl);
    if (matchingRemedy) setRemedy(matchingRemedy);
    setReady(true);
  }, []);

  // replaceState, not pushState: an entry per keystroke would make Back unusable.
  // Takes only the filters that changed; the rest keep their current value.
  function update(changes: Partial<Filters>) {
    const next = { query, hazard, type, remedy, ...changes };
    setSettled(true);
    setVisible(pageSize);
    setQuery(next.query);
    setHazard(next.hazard);
    setType(next.type);
    setRemedy(next.remedy);
    const url = new URL(window.location.href);
    for (const [key, value] of [
      ['q', next.query.trim()],
      ['hazard', next.hazard],
      ['type', next.type],
      ['remedy', next.remedy.toLowerCase()],
    ]) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    history.replaceState(null, '', url);
  }

  // Keeps typing responsive: the list re-renders at lower priority than the input.
  const deferredQuery = useDeferredValue(query);
  const search = useMemo(
    () =>
      entries &&
      searchRecalls(
        entries,
        deferredQuery,
        hazard || null,
        types.find(t => t.slug === type)?.covers ?? null,
        remedy || null
      ),
    [entries, deferredQuery, hazard, type, types, remedy]
  );
  const results = search && search.recalls;
  const filtered = deferredQuery.trim() !== '' || hazard !== '' || type !== '' || remedy !== '';
  // Until the index arrives, an unfiltered view shows the server-rendered rows; a filtered
  // one has nothing to show yet, or at all if the index failed: the newest recalls would look
  // like matches.
  const waiting = results === null && filtered && !loadFailed;
  // True until the list reflects the address: before hydration has read it, and while the
  // deferred query catches up just after. global.css hides the newest recalls meanwhile.
  const awaitingFilter = !ready || (!settled && query !== deferredQuery);
  const shown = results ? results.slice(0, visible) : filtered ? [] : initial;
  const remaining = results ? results.length - shown.length : 0;

  function showMore() {
    focusRow.current = visible;
    setSettled(true);
    setVisible(v => v + pageSize);
  }

  const searched = deferredQuery.trim();
  // Recalls that match only some of the words are not results for what was typed: those are 0, and
  // the closest matches are counted apart, with the words they do match.
  const isClosest = search?.match === 'some';
  const count = isClosest ? 0 : (results?.length ?? 0);
  const matched = !search || search.match === 'every' ? searched : search.words;
  const asked = isClosest ? searched : matched;
  let status: string;
  if (results && filtered) status = `${countResults(results.length)}.`;
  else if (waiting) status = 'Loading recalls…';
  else if (loadFailed && filtered) status = 'Search is unavailable.';
  else if (loadFailed) {
    status =
      initial.length < total
        ? `Showing the newest ${initial.length} of ${total} recalls; search is unavailable.`
        : `Showing all ${total} recalls; search is unavailable.`;
  } else status = `${total} recalls, newest first.`;

  // The count on screen keeps up with every letter; read aloud, that many would talk over each
  // other, so a screen reader hears it once typing pauses. Every letter restarts the wait, even
  // one that leaves the count alone: the next key cuts speech off, and Orca drops a change that
  // lands within 0.1 s of a keystroke's own. The words searched for are included because a live
  // region is only read when its text changes, and "stroll" and "stroller" can match as many.
  let spoken = status;
  if (search && searched) {
    spoken = `${countResults(count)} for ${asked}.`;
    if (search.match === 'spelling') spoken = `No recall mentions ${searched}. ${spoken}`;
    if (isClosest && shown.length > 0)
      spoken += ` ${countMatches(search.recalls.length, search.words)}.`;
  }
  const [announced, setAnnounced] = useState(spoken);
  useEffect(() => {
    const pause = setTimeout(() => setAnnounced(spoken), 1000);
    return () => clearTimeout(pause);
  }, [spoken, query]);

  // What is listed, and in which order: a list that names the search reads as its results, rather
  // than as every recall with some hidden.
  let heading = 'Latest recalls';
  let note = status;
  if (search && filtered) {
    heading = countResults(count) + (searched && ` for “${asked}”`);
    if (search.match === 'spelling') {
      note = `No recall mentions “${searched}”, so this is the nearest spelling.`;
    } else if (isClosest && shown.length > 0) {
      const missing = search.missing.map(word => `“${word}”`).join(' or ');
      note = missing
        ? `No recall here mentions ${missing}. ${modelsNote(search)}`
        : 'No recall here has all of these words.';
    } else {
      note = count < 2 ? '' : searched ? 'Closest matches first. ' : 'Newest first.';
      if (searched) note += categoryNote(count, search.named);
    }
  } else if (filtered) {
    heading = loadFailed
      ? 'Search is unavailable'
      : searched
        ? `Searching for “${searched}”…`
        : 'Loading recalls…';
    note = '';
  }

  const fda = fdaKind(deferredQuery);

  // One chip per active filter, so a filter that arrived in a shared link is visible
  // and removable without hunting through the form. The words searched for are not one: they are
  // in the search box, and in the heading above the results.
  const chips: { key: keyof Filters; label: string }[] = [];
  const typeLabel = types.find(t => t.slug === type)?.label;
  if (typeLabel) chips.push({ key: 'type', label: `Product: ${typeLabel}` });
  const hazardLabel = hazards.find(h => h.slug === hazard)?.label;
  if (hazardLabel) chips.push({ key: 'hazard', label: `Hazard: ${hazardLabel}` });
  if (remedy) chips.push({ key: 'remedy', label: `Remedy: ${remedy}` });
  const filterCount = [type, hazard, remedy].filter(Boolean).length;

  // The button that was pressed disappears with its filter, so focus moves to the search box
  // rather than falling back to the page body.
  function clear(changes: Partial<Filters>) {
    update(changes);
    searchInput.current?.focus();
  }
  const clearFilters = () => clear({ hazard: '', type: '', remedy: '' });
  // A search for each word that was left out, so that none of them is a dead end.
  const otherWords = search && search.others.length > 0 && (
    <p className="flex flex-wrap items-center gap-2">
      <span>Or see</span>
      {search.others.map(({ word, count }) => (
        <button
          key={word}
          type="button"
          className="btn btn-sm"
          onClick={() => clear({ query: word, hazard: '', type: '', remedy: '' })}
        >
          {countRecalls(count)} for “{word}”
        </button>
      ))}
    </p>
  );

  // The results are up to date already, so this only leads to them. Leaving the search box also
  // puts a phone's keyboard away, which covers most of them.
  function goToResults() {
    if (!query.trim() && filterCount === 0) {
      searchInput.current?.focus();
      return;
    }
    resultsHeading.current?.focus();
    // A wider screen shows the search box and the first results together, so it can stay put.
    if (window.matchMedia('(width < 40rem)').matches) resultsHeading.current?.scrollIntoView();
  }

  return (
    <div>
      {/* Holds the form's place until hydration shows it, so the results below don't jump
          down when it appears: the same card, rows and field heights, in skeleton blocks. 2.325rem
          is a small button's height, with the padding global.css gives it.
          Hidden without scripting (global.css), where no form will ever arrive. */}
      {!ready && (
        <div className="search-skeleton" aria-hidden="true">
          <div className="card card-border border-base-300 bg-base-100 shadow-xs mb-4 p-4">
            <div>
              <div className="mb-1 flex h-[1.6rem] items-center">
                <div className="skeleton h-4 w-64 max-w-full" />
              </div>
              <div className="flex gap-2">
                <div className="skeleton h-11 flex-1 rounded-field" />
                <div className="skeleton h-11 w-20 rounded-field" />
              </div>
              <div className="skeleton mt-3 h-[2.325rem] w-24 rounded-field sm:hidden" />
            </div>
            <div className="mt-3 hidden gap-3 sm:grid sm:grid-cols-3">
              {[0, 1, 2].map(i => (
                <div key={i}>
                  <div className="mb-1 flex h-[1.6rem] items-center">
                    <div className="skeleton h-4 w-24" />
                  </div>
                  <div className="skeleton h-11 w-full rounded-field" />
                </div>
              ))}
            </div>
          </div>
          {/* One row of filter chips, for an address that has filters (global.css). */}
          <div className="filter-chips-space mb-3 h-[2.325rem]" />
        </div>
      )}
      <form
        role="search"
        hidden={!ready}
        className="card card-border border-base-300 bg-base-100 shadow-xs mb-4 p-4"
        aria-label="Search recalls"
        onSubmit={event => {
          event.preventDefault();
          goToResults();
        }}
      >
        <fieldset className="min-w-0" disabled={loadFailed}>
          <div>
            <label htmlFor="recall-search" className="mb-1 block font-medium">
              Search by product, brand, or store
            </label>
            <div className="flex gap-2">
              <input
                ref={searchInput}
                id="recall-search"
                type="search"
                aria-controls="recall-results"
                className="input min-w-0 flex-1"
                enterKeyHint="search"
                placeholder="e.g. crib, stroller, Walmart"
                value={query}
                onChange={e => update({ query: e.target.value })}
              />
              <button type="submit" className="btn btn-primary">
                Search
              </button>
            </div>
            <button
              type="button"
              className="btn btn-sm mt-3 sm:hidden"
              aria-expanded={filtersOpen}
              aria-controls="recall-filters"
              onClick={() => setFiltersOpen(open => !open)}
            >
              Filters{filterCount > 0 && ` (${filterCount})`}
              <span aria-hidden="true">{filtersOpen ? '▴' : '▾'}</span>
            </button>
          </div>
          <div
            id="recall-filters"
            className={`${filtersOpen ? 'grid' : 'hidden'} mt-3 gap-3 sm:grid sm:grid-cols-3`}
          >
            <label className="block">
              <span className="mb-1 block font-medium">Product type</span>
              <select
                aria-controls="recall-results"
                className="select w-full"
                value={type}
                onChange={e => update({ type: e.target.value })}
              >
                <option value="">All products</option>
                {productGroups.map(group =>
                  group.types.some(t => t.slug !== group.slug) ? (
                    <optgroup key={group.slug} label={group.label}>
                      <option value={group.slug}>All {group.label.toLowerCase()}</option>
                      {group.types.map(t => (
                        <option key={t.slug} value={t.slug}>
                          {t.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : (
                    <option key={group.slug} value={group.slug}>
                      {group.label}
                    </option>
                  )
                )}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium">Hazard</span>
              <select
                aria-controls="recall-results"
                className="select w-full"
                value={hazard}
                onChange={e => update({ hazard: e.target.value })}
              >
                <option value="">All hazards</option>
                {hazards.map(h => (
                  <option key={h.slug} value={h.slug}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block font-medium">Remedy</span>
              <select
                aria-controls="recall-results"
                className="select w-full"
                value={remedy}
                onChange={e => update({ remedy: e.target.value })}
              >
                <option value="">All remedies</option>
                {REMEDIES.map(option => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
      </form>

      {ready && !loadFailed && chips.length > 0 && (
        <div
          className="mb-3 flex flex-wrap items-center gap-2"
          aria-label="Active filters"
          role="group"
        >
          {chips.map(chip => (
            <button
              key={chip.key}
              type="button"
              className="btn btn-sm btn-outline"
              onClick={() => clear({ [chip.key]: '' })}
            >
              <span className="sr-only">Remove filter </span>
              {chip.label}
              <span aria-hidden="true"> ×</span>
            </button>
          ))}
          {chips.length > 1 && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={clearFilters}>
              Clear all filters
            </button>
          )}
        </div>
      )}

      <noscript>
        <p className="mb-4">
          Searching requires JavaScript.{' '}
          {total > initial.length
            ? `The newest ${initial.length} of ${total} recalls are listed below; browse by product or hazard to see the rest.`
            : "All collected recalls are listed below; use your browser's Find command to search this page."}
        </p>
      </noscript>

      {(loadFailed || slow) && (
        <div className="alert alert-warning mb-4" role="alert">
          <span>
            {loadFailed
              ? 'Search is unavailable because the recall list could not be loaded.'
              : 'The recall list is taking a long time to load.'}{' '}
            Try again, or browse recalls{' '}
            <a href={withBase('/products/')} className="link">
              by product
            </a>{' '}
            or{' '}
            <a href={withBase('/hazards/')} className="link">
              by hazard
            </a>
            .
          </span>
          {/* aria-disabled rather than disabled, which would drop keyboard focus. */}
          <button
            type="button"
            className="btn btn-sm"
            aria-disabled={retrying}
            onClick={() => {
              retried.current = true;
              retry();
            }}
          >
            {retrying ? 'Trying again…' : 'Try again'}
          </button>
        </div>
      )}

      {/* Never hidden with the rows: a live region that reappears already filled in may not be
          announced, and this is how a screen reader hears the result count. */}
      <p className="sr-only" role="status" aria-atomic="true">
        {announced}
      </p>

      {/* Always present, so its content is announced when a food search adds the notice. */}
      <div aria-live="polite">{fda && <FoodNotice kind={fda} />}</div>

      {/* At least a screen tall (less what is above it), so the footer does not jump up while
          the matches load and back down when they arrive. */}
      <div
        id="recall-results"
        className="min-h-[calc(100vh-20rem)]"
        aria-busy={query !== deferredQuery || waiting}
        data-awaiting-filter={awaitingFilter ? '' : undefined}
      >
        {/* Takes the focus after a search, but is not a control, so it gets no outline. */}
        <h2 ref={resultsHeading} tabIndex={-1} className="text-xl font-semibold outline-none!">
          {heading}
        </h2>
        {/* Keeps its line when empty, so the rows stay put, unless there are none. Not read out
            twice where it only repeats the status above. */}
        <p
          className={
            isClosest && shown.length > 0
              ? 'text-base-content/80'
              : `mb-3 text-sm text-base-content/70 ${results?.length === 0 ? '' : 'min-h-5'}`
          }
          aria-hidden={note === status || undefined}
        >
          {note}
        </p>
        {waiting || (loadFailed && filtered) ? null : shown.length === 0 ? (
          // On phones the button goes under the text, which is too long to share a row with it.
          <div className="card card-border border-base-300 bg-base-100 shadow-xs items-start gap-4 p-4 sm:flex-row sm:items-center">
            <div className="space-y-2">
              <p className="font-semibold">
                Finding no recall here does not mean a product is safe.
              </p>
              <p>
                {search && modelsNote(search)}
                {search &&
                  searched &&
                  search.total > 0 &&
                  `Without the filters, ${countMatches(search.total, `“${matched}”`)}. `}
                This site covers {coverage}. Try fewer or different words, and check the agency too:
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <AgencyLink href="https://www.cpsc.gov/Recalls">cpsc.gov</AgencyLink> for most
                  products
                </li>
                <li>
                  <WarningsLink />, for unsafe products without a recall
                </li>
                <li>
                  <AgencyLink href="https://www.nhtsa.gov/recalls">nhtsa.gov</AgencyLink> for car
                  seats
                </li>
                <li>
                  <AgencyLink href={FDA_RECALLS}>fda.gov</AgencyLink> for food, medicine and skin
                  products
                </li>
              </ul>
              {otherWords}
            </div>
            {/* Filters first: the search may well have matches without them. */}
            {filterCount > 0 ? (
              <button type="button" className="btn btn-sm" onClick={clearFilters}>
                Clear filters
              </button>
            ) : (
              searched && (
                <button type="button" className="btn btn-sm" onClick={() => clear({ query: '' })}>
                  Clear search
                </button>
              )
            )}
          </div>
        ) : (
          <>
            {isClosest && (
              <>
                <p className="font-semibold">That does not mean a product is safe.</p>
                <div className="mt-6 mb-3 space-y-1.5">
                  <h3 className="text-lg font-semibold">
                    {countMatches(search.recalls.length, `“${search.words}”`)}
                  </h3>
                  {otherWords}
                </div>
              </>
            )}
            <ul className={settled ? 'space-y-3' : 'stagger space-y-3'} ref={list}>
              {shown.map(recall => (
                <RecallListItem
                  key={recall.recallId}
                  recall={recall}
                  headingLevel={isClosest ? 4 : 3}
                />
              ))}
            </ul>
            {remaining > 0 && (
              <p className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button type="button" className="btn" onClick={showMore}>
                  Show {Math.min(pageSize, remaining)} more
                </button>
                <span className="text-sm text-base-content/70">{remaining} not shown</span>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** A link to an agency's own list, which opens in a new tab and says so. */
function AgencyLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="link link-primary">
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

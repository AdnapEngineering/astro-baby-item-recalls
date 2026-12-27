import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { fdaKind } from '../lib/food';
import {
  FIRST_VISIT_DAYS,
  formatGear,
  gearItem,
  gearKey,
  localDay,
  matchGear,
  MAX_FIELD,
  MAX_ITEMS,
  newSince,
  parseGear,
  visit,
  type GearItem,
  type GearMatches,
  type Visits,
} from '../lib/gear';
import { withBase } from '../lib/nav';
import type { SearchEntry } from '../lib/search';
import FoodNotice from './FoodNotice';
import RecallListItem from './RecallListItem';
import { useSearchIndex } from './useSearchIndex';
import { WarningsLink } from './WarningsNotice';

const LIST_KEY = 'my-gear:list';
const VISITS_KEY = 'my-gear:visits';
/** Matches shown per group before "Show all". */
const SHOWN = 3;

// Storage is a convenience: the address holds the list, so a browser that blocks or clears
// storage loses only the copy and the last visit.
function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Nothing to do; see above.
  }
}

function loadVisits(): Visits | null {
  try {
    const saved = JSON.parse(load(VISITS_KEY) ?? 'null') as Partial<Visits> | null;
    const isDay = (day: unknown) => typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day);
    if (!saved || !isDay(saved.current)) return null;
    return { current: saved.current!, previous: isDay(saved.previous) ? saved.previous! : null };
  } catch {
    return null;
  }
}

function writeAddress(items: GearItem[]) {
  const { pathname, search } = window.location;
  const list = formatGear(items);
  history.replaceState(history.state, '', pathname + search + (list && `#${list}`));
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export default function GearList({
  indexUrl,
  coverage,
}: {
  indexUrl: string;
  /** How far back the recalls go; see coverageText. */
  coverage: string;
}) {
  const [items, setItems] = useState<GearItem[]>([]);
  // The list saved on this device, while a link with a different one is open. Until the visitor
  // chooses, the saved list is left alone: a co-parent's link must not overwrite it.
  const [ownList, setOwnList] = useState<GearItem[] | null>(null);
  const [visits, setVisits] = useState<Visits | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const brandInput = useRef<HTMLInputElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const current = useRef<GearItem[]>([]);
  const { entries, loadFailed, slow, retrying, retry } = useSearchIndex(indexUrl, items.length > 0);

  function show(next: GearItem[]) {
    current.current = next;
    setItems(next);
    writeAddress(next);
  }

  // After hydration, not in useState: the server render had no address or storage to read.
  useEffect(() => {
    function open() {
      const saved = parseGear(load(LIST_KEY) ?? '');
      const linked = parseGear(window.location.hash);
      if (linked) {
        const differs = saved !== null && formatGear(saved) !== formatGear(linked);
        setOwnList(differs ? saved : null);
        if (!saved) save(LIST_KEY, formatGear(linked));
        show(linked);
      } else if (current.current.length) {
        // The "Skip to main content" link replaced the list in the address; put it back.
        writeAddress(current.current);
      } else if (saved) {
        show(saved);
      }
    }
    open();
    setVisits(visit(loadVisits(), localDay(new Date())));
    setReady(true);
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);

  // A retry that works removes the button that was pressed, so focus moves to the list it was for,
  // unless the visitor has moved on meanwhile.
  const retried = useRef(false);
  useEffect(() => {
    if (entries && retried.current && document.activeElement === document.body) {
      listHeading.current?.focus();
    }
  }, [entries]);

  // A visit counts only once recalls have been compared with a list.
  const checked = entries !== null && items.length > 0;
  useEffect(() => {
    if (checked && visits) save(VISITS_KEY, JSON.stringify(visits));
  }, [checked, visits]);

  function change(next: GearItem[]) {
    show(next);
    if (!ownList) save(LIST_KEY, formatGear(next));
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const field = (name: string) => String(data.get(name) ?? '');
    const item = gearItem(field('brand'), field('product'), field('model'));
    if (!item.brand) {
      setMessage('Enter a brand to add an item.');
    } else if (items.some(i => gearKey(i) === gearKey(item))) {
      setMessage(`${itemName(item)} is already on your list.`);
    } else if (items.length >= MAX_ITEMS) {
      setMessage(`A list holds up to ${MAX_ITEMS} items. Remove one to add another.`);
    } else {
      // First, so the result of adding it is the next thing on the page.
      change([item, ...items]);
      setMessage(`Added ${itemName(item)}.`);
      form.reset();
    }
    brandInput.current?.focus();
  }

  function remove(item: GearItem) {
    const rest = items.filter(i => i !== item);
    change(rest);
    setMessage(`Removed ${itemName(item)}.`);
    // The pressed button is gone, so focus would otherwise fall back to the page body.
    // The heading goes too once the list is empty.
    (rest.length ? listHeading : brandInput).current?.focus();
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setMessage('Link copied. It opens this list on any device.');
    } catch {
      setMessage('Could not copy the link. Copy it from the address bar instead.');
    }
  }

  function keepLinkedList() {
    save(LIST_KEY, formatGear(items));
    setOwnList(null);
    setMessage('This list is now the one saved on this device.');
    listHeading.current?.focus();
  }

  function openOwnList() {
    if (ownList) show(ownList);
    setOwnList(null);
    setMessage('Showing the list saved on this device.');
    listHeading.current?.focus();
  }

  const results = useMemo(
    () => entries && items.map(item => ({ item, matches: matchGear(entries, item) })),
    [entries, items]
  );
  const since = visits ? newSince(visits) : '';
  const isNew = (recall: SearchEntry) => recall.recallDate.slice(0, 10) >= since;

  let status = '';
  if (results && items.length) {
    const matched = results.filter(r => r.matches.likely.length + r.matches.possible.length > 0);
    const fresh = new Set(
      matched.flatMap(r => [...r.matches.likely, ...r.matches.possible].filter(isNew))
    );
    status =
      (matched.length
        ? `${matched.length} of ${plural(items.length, 'item')} may match a recall.`
        : 'No matches found for these searches.') +
      (fresh.size ? ` ${plural(fresh.size, 'recall')} marked new.` : '');
  } else if (items.length && !loadFailed) {
    status = 'Checking recalls…';
  }

  // Read aloud a moment after it shows. Adding an item changes the address too, and Orca drops a
  // change that comes within 0.1 s of the address bar's own.
  const shown = [message, status].filter(Boolean).join(' ');
  const [announced, setAnnounced] = useState('');
  useEffect(() => {
    const pause = setTimeout(() => setAnnounced(shown), 300);
    return () => clearTimeout(pause);
  }, [shown]);

  return (
    <div>
      <noscript>
        <p className="mb-4">
          This list needs JavaScript. You can still browse recalls by product or hazard.
        </p>
      </noscript>

      {ownList && (
        <div className="alert alert-warning mb-4 flex-wrap" role="region" aria-label="Shared list">
          <p>This link has a different list from the one saved on this device.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={keepLinkedList}>
              Save this list here
            </button>
            <button type="button" className="btn btn-sm" onClick={openOwnList}>
              Open my saved list
            </button>
          </div>
        </div>
      )}

      <form
        hidden={!ready}
        onSubmit={add}
        aria-label="Add an item"
        className="card card-border border-base-300 bg-base-100 shadow-xs mb-4 gap-3 p-4"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block font-medium">Brand</span>
            <input
              ref={brandInput}
              name="brand"
              required
              maxLength={MAX_FIELD}
              autoComplete="off"
              className="input w-full"
              placeholder="e.g. Graco"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Product (optional)</span>
            <input
              name="product"
              maxLength={MAX_FIELD}
              autoComplete="off"
              className="input w-full"
              placeholder="e.g. car seat"
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">Model (optional)</span>
            <input
              name="model"
              maxLength={MAX_FIELD}
              autoComplete="off"
              className="input w-full"
              placeholder="e.g. SnugRide"
            />
          </label>
        </div>
        <div>
          <button type="submit" className="btn btn-primary">
            Add item
          </button>
        </div>
      </form>

      {/* Always present, so each change is announced. */}
      <p className="sr-only" role="status" aria-atomic="true">
        {announced}
      </p>
      <p className="mb-4 min-h-6 text-sm" aria-hidden="true">
        {shown}
      </p>

      {(loadFailed || slow) && (
        <div className="alert alert-warning mb-4" role="alert">
          <span>
            {loadFailed
              ? 'Your items could not be checked because the recall list did not load.'
              : 'Your items are not checked yet: the recall list is taking a long time to load.'}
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

      {items.length > 0 && (
        <>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 ref={listHeading} tabIndex={-1} className="text-xl font-semibold">
              Your list ({items.length})
            </h2>
            <button type="button" className="btn btn-sm btn-outline" onClick={copyLink}>
              Copy link to this list
            </button>
          </div>
          <p className="mb-4 text-sm text-base-content/80">
            The list is in this page's address. Bookmark it or copy the link to keep it, and again
            after you change it, because browsers can clear what a site saves. Anyone with the link
            can see the list.{' '}
            {visits?.previous
              ? `“New” marks recalls since about ${dayLabel(visits.previous)}, your last visit on this device.`
              : `“New” marks recalls from the last ${FIRST_VISIT_DAYS} days.`}
          </p>
          <ul className="space-y-4">
            {items.map((item, i) => (
              <GearRow
                key={gearKey(item)}
                item={item}
                coverage={coverage}
                matches={results?.[i]?.matches ?? null}
                isNew={isNew}
                onRemove={() => remove(item)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const itemName = ({ brand, product, model }: GearItem) =>
  [brand, model, product].filter(Boolean).join(' ');

function dayLabel(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function GearRow({
  item,
  coverage,
  matches,
  isNew,
  onRemove,
}: {
  item: GearItem;
  coverage: string;
  matches: GearMatches | null;
  isNew: (recall: SearchEntry) => boolean;
  onRemove: () => void;
}) {
  const name = itemName(item);
  const fda = fdaKind(name);
  const brandSearch = withBase(`/recalls/?q=${encodeURIComponent(item.brand)}`);
  const others = matches?.otherFromBrand ?? 0;
  return (
    <li className="card card-border border-base-300 bg-base-100 shadow-xs p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-lg font-semibold">{name}</h3>
        <button type="button" className="btn btn-sm btn-outline shrink-0" onClick={onRemove}>
          Remove<span className="sr-only"> {name}</span>
        </button>
      </div>
      {fda && (
        <div className="mt-3">
          <FoodNotice kind={fda} />
        </div>
      )}
      {matches && (
        <>
          <MatchGroup
            title="Brand and model match"
            hint="Compare the photo, model number and dates with yours."
            recalls={matches.likely}
            isNew={isNew}
          />
          <MatchGroup
            title="Possible match"
            hint="Same brand and a similar product. Open it to see if yours is included."
            recalls={matches.possible}
            isNew={isNew}
          />
          {matches.likely.length + matches.possible.length === 0 && (
            <p className="mt-2 text-sm">
              No matches in {coverage}. That does not mean it has never been recalled, and{' '}
              <WarningsLink /> are not on this site yet: see{' '}
              <a href={withBase('/about/')} className="link link-primary">
                what this site covers
              </a>
              .
            </p>
          )}
          {others > 0 && (
            <p className="mt-2 text-sm">
              <a href={brandSearch} className="link link-primary">
                {plural(others, 'other recall')} mentioning {item.brand}
              </a>
            </p>
          )}
        </>
      )}
    </li>
  );
}

function MatchGroup({
  title,
  hint,
  recalls,
  isNew,
}: {
  title: string;
  hint: string;
  recalls: SearchEntry[];
  isNew: (recall: SearchEntry) => boolean;
}) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const titleId = useId();
  // The button goes once pressed, so focus moves to the first recall it revealed.
  useEffect(() => {
    if (all) list.current?.children[SHOWN]?.querySelector('a')?.focus();
  }, [all]);
  if (!recalls.length) return null;
  return (
    <div className="mt-3">
      <h4 id={titleId} className="font-medium">
        {title}
      </h4>
      <p className="mb-2 text-sm text-base-content/80">{hint}</p>
      <ul ref={list} className="space-y-3" aria-labelledby={titleId}>
        {(all ? recalls : recalls.slice(0, SHOWN)).map(recall => (
          <RecallListItem
            key={recall.recallId}
            recall={recall}
            headingLevel={5}
            isNew={isNew(recall)}
          />
        ))}
      </ul>
      {!all && recalls.length > SHOWN && (
        <button type="button" className="btn btn-sm mt-3" onClick={() => setAll(true)}>
          Show all {recalls.length}
          <span className="sr-only"> under {title.toLowerCase()}</span>
        </button>
      )}
    </div>
  );
}

/** The FDA's own list of recalls. */
export const FDA_RECALLS = 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts';

/** Says that food and formula recalls are the FDA's and are not here. Used by the search island and the Feeding page. */
export default function FoodNotice() {
  return (
    <div className="alert alert-warning mb-4">
      <p>
        <strong>Baby food and formula recalls are not on this site.</strong> They are handled by the
        FDA, so check{' '}
        <a href={FDA_RECALLS} target="_blank" rel="noopener noreferrer" className="link">
          the FDA's recall list<span className="sr-only"> (opens in a new tab)</span>
        </a>{' '}
        as well.
      </p>
    </div>
  );
}

/** The FDA's own list of recalls. */
export const FDA_RECALLS = 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts';

/**
 * Says that recalls the FDA handles are not here. Used by the search and My gear islands and the
 * Feeding page. "Most" for health products, as CPSC recalls some for their packaging.
 */
export default function FoodNotice({ kind = 'food' }: { kind?: 'food' | 'health' }) {
  return (
    <div className="alert alert-warning mb-4">
      <p>
        <strong>
          {kind === 'food'
            ? 'Baby food and formula recalls are not on this site.'
            : 'Most recalls of medicine, skin products and breast pumps are not on this site.'}
        </strong>{' '}
        They are handled by the FDA, so check{' '}
        <a href={FDA_RECALLS} target="_blank" rel="noopener noreferrer" className="link">
          the FDA's recall list<span className="sr-only"> (opens in a new tab)</span>
        </a>{' '}
        as well.
      </p>
    </div>
  );
}

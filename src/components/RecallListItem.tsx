import { summarizeProducts } from '../lib/format';
import { withBase } from '../lib/nav';
import type { RecallSummary } from '../lib/recall-details';

// A React component rather than an .astro one so the same row renders statically on the
// hazard and product pages and interactively inside the search island.
export default function RecallListItem({
  recall,
  headingLevel = 2,
}: {
  recall: RecallSummary;
  /** One below the heading the list sits under, so the outline never skips a level. */
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as const;
  const products = summarizeProducts(recall.productIdentifiers);
  return (
    <li className="surface card card-side relative items-start gap-3 p-4 transition-colors hover:border-primary focus-within:border-primary sm:gap-4">
      {recall.imageUrl ? (
        <img
          src={recall.imageUrl}
          alt={recall.imageAlt}
          className="h-16 w-16 shrink-0 rounded-md bg-white object-contain sm:h-20 sm:w-20"
          loading="lazy"
          decoding="async"
          width={80}
          height={80}
        />
      ) : (
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-base-200 text-base-content/40 sm:h-20 sm:w-20"
          aria-hidden="true"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="h-7 w-7"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="1.5" />
            <path d="m21 16-5-5-4 4-2-2-7 7" />
          </svg>
        </div>
      )}
      <div className="min-w-0 flex-1 space-y-1.5">
        <Heading className="leading-snug font-semibold">
          <a
            href={withBase(`/recalls/${recall.recallId}/`)}
            className="link link-primary link-hover after:absolute after:inset-0 after:content-['']"
          >
            {recall.title}
          </a>
        </Heading>
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-base-content/70">
          <time dateTime={recall.recallDate} className="mr-1">
            {recall.dateLabel}
          </time>
          {/* Same colours as the recall page's badges: blue for what it is, amber for the danger, green for the remedy. */}
          {recall.productTypes.map(type => (
            <span key={type.slug} className="badge badge-sm badge-info">
              <span className="sr-only">Product type: </span>
              {type.label}
            </span>
          ))}
          {recall.hazardTags.map(tag => (
            <span key={tag.slug} className="badge badge-sm badge-warning">
              <span className="sr-only">Hazard: </span>
              {tag.label}
            </span>
          ))}
          {recall.remedyOptions.map(option => (
            <span key={option} className="badge badge-sm badge-success">
              <span className="sr-only">Remedy: </span>
              {option}
            </span>
          ))}
        </p>
        {products.text && (
          <p className="text-sm">
            <span className="font-semibold">Product:</span> {products.text}
            {products.more > 0 && (
              <span className="text-base-content/70"> +{products.more} more</span>
            )}
          </p>
        )}
      </div>
    </li>
  );
}

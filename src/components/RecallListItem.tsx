import { withBase } from '../lib/nav';
import type { RecallSummary } from '../lib/recall-details';
import { rowLine } from '../lib/row-line';

// A React component rather than an .astro one so the same row renders statically on the
// hazard and product pages and interactively inside the search island.
export default function RecallListItem({
  recall,
  headingLevel = 2,
  isNew = false,
}: {
  recall: RecallSummary;
  /** One below the heading the list sits under, so the outline never skips a level. */
  headingLevel?: 2 | 3 | 4 | 5;
  /** Marks a recall the visitor has not had the chance to see before. */
  isNew?: boolean;
}) {
  const Heading = `h${headingLevel}` as const;
  const { heading, models } = recall;
  const line = rowLine(recall.title, heading.text);
  // A phone leaves out the product types: the heading usually names them, and they take a line.
  const hasLabels = isNew || recall.hazardTags.length > 0;
  return (
    <li className="lift card card-border border-base-300 bg-base-100 shadow-xs card-side relative items-start gap-3 p-4 hover:border-primary focus-within:border-primary sm:gap-4">
      {recall.imageUrl ? (
        <img
          src={recall.imageUrl}
          alt={recall.imageAlt}
          className="h-20 w-20 shrink-0 rounded-md bg-white object-contain text-black sm:h-24 sm:w-24"
          loading="lazy"
          decoding="async"
          width={96}
          height={96}
        />
      ) : (
        <div
          className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-base-300 text-base-content/40 sm:h-24 sm:w-24"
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
        {/* Leads with what was recalled, in body colour: ten bold red press-release titles
            read as a wall of alarm text. The whole card is the link (the ::after overlay). */}
        <Heading className="text-lg leading-snug font-semibold">
          <a
            href={withBase(`/recalls/${recall.slug}/`)}
            className="link link-hover decoration-primary after:absolute after:inset-0 after:content-[''] hover:text-primary"
          >
            {heading.text || recall.title}
            {heading.more > 0 && (
              <span className="font-normal text-base-content/70"> +{heading.more} more</span>
            )}
          </a>
        </Heading>
        {line && <p className="line-clamp-3 text-sm text-pretty text-base-content/70">{line}</p>}
        <p
          className={`flex flex-wrap items-center gap-1.5 text-sm text-base-content/70 ${hasLabels ? '' : 'max-sm:hidden'}`}
        >
          {isNew && <span className="badge badge-sm badge-primary">New</span>}
          {/* The hazard is the badge that should stand out, so it comes first and is the only
              filled one; product types are outlined, since the heading usually names the type. */}
          {recall.hazardTags.map(tag => (
            <span key={tag.slug} className="badge badge-sm badge-warning">
              <span className="sr-only">Hazard: </span>
              {tag.label}
            </span>
          ))}
          {recall.productTypes.map(type => (
            <span key={type.slug} className="badge badge-sm badge-outline max-sm:hidden">
              <span className="sr-only">Product type: </span>
              {type.label}
            </span>
          ))}
        </p>
        {models.text && (
          <p className="text-sm">
            <span className="font-semibold">Model:</span> {models.text}
            {models.more > 0 && <span className="text-base-content/70"> +{models.more} more</span>}
          </p>
        )}
        <p className="flex flex-wrap gap-x-4 text-sm">
          <time dateTime={recall.recallDate} className="text-base-content/70">
            {recall.dateLabel}
          </time>
          {recall.remedyOptions.length > 0 && (
            <span>
              <span className="font-semibold">Remedy:</span> {recall.remedyOptions.join(' · ')}
            </span>
          )}
        </p>
      </div>
    </li>
  );
}

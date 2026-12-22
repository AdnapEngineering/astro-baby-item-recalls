import { groupByHazard, type HazardGroup } from './hazard-groups';
import { getRecallDetails } from './recall-data';
import { toRecallSummary, type RecallSummary } from './recall-details';

export type HazardRecallGroup = HazardGroup<RecallSummary>;

let cached: Promise<HazardRecallGroup[]> | undefined;

/**
 * Groups every stored recall by hazard tag, largest group first.
 *
 * Runs at build time only: `getStaticPaths` turns each group into a static route, so the
 * deployed site never touches the database. Built on the same memoised load as the recall
 * pages, so it costs no extra queries — and hazards whose recall row is missing, or whose
 * paragraphs and title matched no tag, are already absent from it. Memoised per build like
 * getRecallDetails, since the home page and both hazard routes ask.
 */
export function getHazardGroups(): Promise<HazardRecallGroup[]> {
  cached ??= getRecallDetails().then(details =>
    groupByHazard(
      details.flatMap(detail => {
        const summary = toRecallSummary(detail);
        return detail.hazardTags.map(({ slug }) => ({ ...summary, tag: slug }));
      })
    )
  );
  return cached;
}

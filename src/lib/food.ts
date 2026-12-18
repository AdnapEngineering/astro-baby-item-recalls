// The search island imports this, so it must stay free of runtime imports (see search.ts).

const FOOD_TERMS =
  /\bfoods?\b|\bformulas?\b|\bpur[eé]es?\b|\bpouch(?:es)?\b|\bcereals?\b|\bpuffs\b|\b(?:similac|alimentum|enfamil|nutramigen|gerber|byheart|bobbie|kendamil|beech.?nut|plum organics|happy ?baby)\b|\bgood ?start\b|\bearth['’]?s best\b/i;

/**
 * Whether a search looks like it is for baby food or formula. The FDA handles those recalls and
 * none are on this site, so few or no matches would otherwise read as "not recalled". The
 * brand list is kept by hand and cannot be complete; the Feeding page shows the same notice.
 */
export function mentionsFood(query: string): boolean {
  return FOOD_TERMS.test(query);
}

// The search island imports this, so it must stay free of runtime imports (see search.ts).

const FOOD_TERMS = new RegExp(
  [
    // Foods. "snack" alone is left out: snack cups and catchers are feeding gear.
    String.raw`\b(?:baby ?)?foods?\b|\bformulas?\b|\b(?:infant|toddler|baby) milk\b`,
    String.raw`\bpur[eé]es?\b|\bapple ?sauce\b|\bpouch(?:es)?\b|\bcereals?\b|\bjuices?\b`,
    String.raw`\bpuffs\b|\bsnacks\b|\bcrackers\b|\byogh?urts?\b`,
    // Formula brands.
    String.raw`\b(?:similac|alimentum|enfamil|enfagrow|nutramigen|elecare|neocate|pediasure)\b`,
    String.raw`\b(?:byheart|bobbie|kendamil|holle|hipp|good ?start)\b`,
    // Food brands.
    String.raw`\b(?:gerber|beech.?nut|plum organics|happy ?baby|earth['’]?s best)\b`,
    String.raw`\b(?:wana ?bana|little spoon|once upon a farm)\b`,
  ].join('|'),
  'i'
);

/**
 * Whether a search looks like it is for baby food or formula. The FDA handles those recalls and
 * none are on this site, so few or no matches would otherwise read as "not recalled". The
 * brand list is kept by hand and cannot be complete; the Feeding page shows the same notice.
 */
export function mentionsFood(query: string): boolean {
  return FOOD_TERMS.test(query);
}

// Ordinary words only. Brands could never all be listed, so a search that finds nothing names the
// FDA whatever was typed.
const HEALTH_TERMS = new RegExp(
  [
    String.raw`\b(?:medicines?|medications?|vitamins?|supplements?|acetaminophen|ibuprofen)\b`,
    String.raw`\b(?:pain relievers?|fever reducers?|cough syrups?|gripe water|teething (?:gels?|tablets?))\b`,
    String.raw`\b(?:gas|saline|eye|ear|cough) drops\b`,
    String.raw`\b(?:sun ?screens?|sunblocks?|lotions?|ointments?|(?:diaper|rash|eczema) creams?)\b`,
    String.raw`\b(?:shampoos?|wipes|baby (?:powders?|oils?|wash)|breast ?pumps?|thermometers?)\b`,
  ].join('|'),
  'i'
);

/** What a search looks to be for, if the FDA handles its recalls. */
export function fdaKind(query: string): 'food' | 'health' | null {
  if (mentionsFood(query)) return 'food';
  return HEALTH_TERMS.test(query) ? 'health' : null;
}

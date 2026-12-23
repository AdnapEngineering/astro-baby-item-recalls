export type ContactSegment =
  | { type: 'text'; value: string }
  | { type: 'url'; label: string; href: string }
  | { type: 'email'; label: string; href: string }
  | { type: 'phone'; label: string; href: string };

// Matches full URLs, www. and bare domains, email addresses, or North American phone numbers. CPSC
// runs some numbers into the words around them ("at800-631-1272 from"), so only digits end one.
const CONTACT_TOKEN = new RegExp(
  [
    String.raw`https?:\/\/[^\s<>()]+|www\.[^\s<>()]+`,
    String.raw`[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}`,
    String.raw`(?<![\w@.-])(?:[a-zA-Z0-9][a-zA-Z0-9-]*\.)+(?:com|org|net|biz)(?:\.[a-z]{2})?\b(?:\/[^\s<>()]*)?`,
    String.raw`(?:\+?1[-.\s]?)?(?:\(\d{3}\)|(?<!\d)\d{3}[-.\s])[-.\s]?\d{3}[-.\s]\d{4}(?!\d)`,
  ].join('|'),
  'gi'
);

/**
 * Addresses CPSC published with the next word stuck on, which go nowhere. Listed one by one, since
 * a real address can end in "or" too.
 */
const CORRECTIONS: [published: string, meant: string][] = [
  // Recall 10014
  [
    'https://www.besrey.com/pages/product-recalls-safety-alertsor ',
    'https://www.besrey.com/pages/product-recalls-safety-alerts or ',
  ],
];

const TRAILING_PUNCTUATION = /[.,;:!?)]+$/;

/**
 * Splits a CPSC consumer contact paragraph into plain text and clickable phone, email, and
 * website segments without using innerHTML.
 */
export function parseContactSegments(published: string): ContactSegment[] {
  const text = CORRECTIONS.reduce((fixed, [from, to]) => fixed.replace(from, to), published);
  const segments: ContactSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(CONTACT_TOKEN)) {
    const index = match.index ?? 0;
    const raw = match[0];

    if (index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, index) });
    }

    const trimmed = raw.replace(TRAILING_PUNCTUATION, '');
    const trailing = raw.slice(trimmed.length);

    if (/^https?:\/\//i.test(trimmed)) {
      segments.push({ type: 'url', label: trimmed, href: trimmed });
    } else if (trimmed.includes('@')) {
      segments.push({ type: 'email', label: trimmed, href: `mailto:${trimmed}` });
    } else if (/[a-z]/i.test(trimmed)) {
      segments.push({ type: 'url', label: trimmed, href: `https://${trimmed}` });
    } else {
      const digits = trimmed.replace(/[^\d+]/g, '');
      segments.push({ type: 'phone', label: trimmed, href: `tel:${digits}` });
    }

    if (trailing) {
      segments.push({ type: 'text', value: trailing });
    }

    lastIndex = index + raw.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

// "The firm has received five reports of the handle breaking. No injuries have been reported." Not
// "no serious injuries", "no other injuries" or none "in the United States", which leave some.
const NO_INJURIES =
  /\bno (?:(?:incidents|fires?) or )?injuries(?: or [\w ]+?)? have (?:been )?reported\b(?! in\b)/i;

/** Whether CPSC's injuries field describes actual injuries, or incidents without saying nobody was hurt. */
export function hasReportedInjuries(injuries: string | null | undefined): boolean {
  const text = injuries?.trim();
  if (!text || NO_INJURIES.test(text)) return false;
  return !/^(?:none|no\b[^.]*?(?:injur|incident|report))/i.test(text);
}

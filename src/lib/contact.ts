export type ContactSegment =
  | { type: 'text'; value: string }
  | { type: 'url'; label: string; href: string }
  | { type: 'email'; label: string; href: string }
  | { type: 'phone'; label: string; href: string };

// Matches full URLs, bare www. domains, email addresses, or North American phone numbers.
const CONTACT_TOKEN =
  /(https?:\/\/[^\s<>()]+|www\.[^\s<>()]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\b\d{3})[-.\s]\d{3}[-.\s]\d{4}\b)/g;

const TRAILING_PUNCTUATION = /[.,;:!?)]+$/;

/**
 * Splits a CPSC consumer contact paragraph into plain text and clickable phone, email, and
 * website segments without using innerHTML.
 */
export function parseContactSegments(text: string): ContactSegment[] {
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
    } else if (/^www\./i.test(trimmed)) {
      segments.push({ type: 'url', label: trimmed, href: `https://${trimmed}` });
    } else if (trimmed.includes('@')) {
      segments.push({ type: 'email', label: trimmed, href: `mailto:${trimmed}` });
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

/** Returns true when CPSC's injuries field describes actual incidents rather than "None reported". */
export function hasReportedInjuries(injuries: string | null | undefined): boolean {
  if (!injuries) return false;
  const normalized = injuries.trim().toLowerCase();
  if (!normalized) return false;
  return !/^(none|no\b[^.]*?(?:injur|incident|report))/i.test(normalized);
}

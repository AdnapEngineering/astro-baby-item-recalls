import { splitTitle } from './recall-title';

// The search island imports this, so like search.ts it must not reach recalls.ts or zod.

/** The parts of a title that a row leaves to its hazard labels and the recall's own page. */
const LEFT_OUT = /^(?:risks? of|failure to)\b|\b(?:hazards?|violat\w+)\b/i;
/** Words that say nothing about who recalled what. */
const PLAIN = new Set(
  'a an the and or of for with in its recall recalls recalled expand expands expanded'.split(' ')
);

/** The words of a text without marks, capitals or a plural s, to tell whether two say the same. */
const words = (text: string) =>
  text
    .replace(/['’™®]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word && !PLAIN.has(word))
    .map(word => word.replace(/s$/, ''));

/**
 * The line under a list row's heading: the agency's title, word for word, without the hazard and the
 * rule it breaks. They come before the shop or the importer, which a phone then had no room for, and
 * often nothing else on the row names the company. Empty when it would only repeat the heading.
 */
export function rowLine(title: string, heading: string): string {
  if (!heading) return '';
  const [first = '', ...rest] = title.split(/;\s*/);
  const line = [splitTitle(first).product, ...rest.filter(part => !LEFT_OUT.test(part))].join('; ');
  const named = new Set(words(heading));
  return words(line).some(word => !named.has(word)) ? line : '';
}

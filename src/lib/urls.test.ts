import { describe, expect, it } from 'vitest';
import { safeHttpUrl } from './urls';

describe('safeHttpUrl', () => {
  it('keeps http and https URLs, trimmed', () => {
    expect(safeHttpUrl('https://www.cpsc.gov/a.jpg?x=1')).toBe('https://www.cpsc.gov/a.jpg?x=1');
    expect(safeHttpUrl(' HTTP://example.com/a \n')).toBe('HTTP://example.com/a');
  });

  it.each([
    'javascript:alert(1)',
    ' JavaScript:alert(1)',
    'java\nscript:alert(1)',
    'data:image/svg+xml,%3Csvg/%3E',
    'file:///etc/passwd',
    '/Recalls/2026/crib',
    '//example.com/a.jpg',
    'www.cpsc.gov/a.jpg',
    'https://',
    ' ',
    '',
    null,
    undefined,
  ])('rejects %j', value => {
    expect(safeHttpUrl(value)).toBeNull();
  });
});

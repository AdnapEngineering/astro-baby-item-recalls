import { describe, expect, it } from 'vitest';
import { hasReportedInjuries, parseContactSegments } from './contact';

describe('parseContactSegments', () => {
  it('links phone numbers, emails, and URLs while preserving surrounding text and punctuation', () => {
    const input =
      'Call Acme toll-free at 800-555-1234, email help@acme.example, or visit www.acme.example/recall.';
    expect(parseContactSegments(input)).toEqual([
      { type: 'text', value: 'Call Acme toll-free at ' },
      { type: 'phone', label: '800-555-1234', href: 'tel:8005551234' },
      { type: 'text', value: ', email ' },
      { type: 'email', label: 'help@acme.example', href: 'mailto:help@acme.example' },
      { type: 'text', value: ', or visit ' },
      { type: 'url', label: 'www.acme.example/recall', href: 'https://www.acme.example/recall' },
      { type: 'text', value: '.' },
    ]);
  });

  it('handles https URLs and parenthesized area codes', () => {
    const input = 'Visit https://example.com/safety or call (888) 123-4567.';
    expect(parseContactSegments(input)).toEqual([
      { type: 'text', value: 'Visit ' },
      { type: 'url', label: 'https://example.com/safety', href: 'https://example.com/safety' },
      { type: 'text', value: ' or call ' },
      { type: 'phone', label: '(888) 123-4567', href: 'tel:8881234567' },
      { type: 'text', value: '.' },
    ]);
  });

  it.each([
    ['1-800-555-0142', 'tel:18005550142'],
    ['1-888-327-4236', 'tel:18883274236'],
    ['(800) 555-0142', 'tel:8005550142'],
  ])('links %s in an NHTSA corrective action', (label, href) => {
    const before = 'Acme will mail owners new labels, free of charge. Owners may call Acme at ';
    const after = ". Acme's number for this recall is 24C-001.";
    expect(parseContactSegments(before + label + after)).toEqual([
      { type: 'text', value: before },
      { type: 'phone', label, href },
      { type: 'text', value: after },
    ]);
  });

  it('returns a single text segment when no contact links are present', () => {
    expect(parseContactSegments('Contact the retailer for a refund.')).toEqual([
      { type: 'text', value: 'Contact the retailer for a refund.' },
    ]);
  });
});

describe('hasReportedInjuries', () => {
  it('returns false for empty or none-reported values', () => {
    expect(hasReportedInjuries(null)).toBe(false);
    expect(hasReportedInjuries('')).toBe(false);
    expect(hasReportedInjuries('None reported')).toBe(false);
    expect(hasReportedInjuries('No injuries have been reported.')).toBe(false);
  });

  it('returns true when incidents or injuries are described', () => {
    expect(hasReportedInjuries('The firm has received 3 reports of falls.')).toBe(true);
    expect(hasReportedInjuries('One infant suffered a minor bruise.')).toBe(true);
  });
});

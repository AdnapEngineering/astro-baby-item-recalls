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

  it.each([
    ['tonies.com', 'https://tonies.com'],
    ['mushie.com/pages/recalls', 'https://mushie.com/pages/recalls'],
    ['springflower.com.cn/product-recall', 'https://springflower.com.cn/product-recall'],
  ])('links %s, a website without www', (label, href) => {
    expect(parseContactSegments(`Email help@acme.com or visit ${label}.`)).toEqual([
      { type: 'text', value: 'Email ' },
      { type: 'email', label: 'help@acme.com', href: 'mailto:help@acme.com' },
      { type: 'text', value: ' or visit ' },
      { type: 'url', label, href },
      { type: 'text', value: '.' },
    ]);
  });

  it.each([
    ['at800-631-1272 from 9 a.m.to 5 p.m.', '800-631-1272'],
    ['at 833-422-2028from 9 a.m.', '833-422-2028'],
    ['at 860- 906-6285 from 10 a.m.', '860- 906-6285'],
    ['at (800)555-0142 any time', '(800)555-0142'],
  ])('links the phone number CPSC ran into its neighbours: %j', (text, label) => {
    const links = parseContactSegments(text).filter(({ type }) => type !== 'text');
    expect(links).toEqual([{ type: 'phone', label, href: `tel:${label.replace(/\D/g, '')}` }]);
  });

  it('separates the address of recall 10014 from the word stuck to it', () => {
    const text =
      'online at https://www.besrey.com/pages/product-recalls-safety-alertsor www.besrey.com and';
    const page = 'https://www.besrey.com/pages/product-recalls-safety-alerts';
    expect(parseContactSegments(text)).toEqual([
      { type: 'text', value: 'online at ' },
      { type: 'url', label: page, href: page },
      { type: 'text', value: ' or ' },
      { type: 'url', label: 'www.besrey.com', href: 'https://www.besrey.com' },
      { type: 'text', value: ' and' },
    ]);
  });

  it('leaves other addresses that end in "or" alone', () => {
    const href = 'https://acme.example/baby-monitor';
    expect(parseContactSegments(`${href} www.acme.example`)[0]).toEqual({
      type: 'url',
      label: href,
      href,
    });
  });

  it('leaves longer numbers alone', () => {
    const text = 'Lot 1800-555-01422 and item 12345-678-9012.';
    expect(parseContactSegments(text)).toEqual([{ type: 'text', value: text }]);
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

  it.each([
    'The firm has received five reports of the handle breaking. No injuries have been reported.',
    'One report of the wheel detaching. No injuries or property damage have been reported.',
    'Two reports of melting. No fire or injuries have been reported.',
  ])('returns false for incidents that hurt nobody: %s', text => {
    expect(hasReportedInjuries(text)).toBe(false);
  });

  it.each([
    'Three reports of falls, including a broken arm. No other injuries have been reported.',
    'One report of a burned finger. No serious injuries have been reported.',
    'Two injuries abroad. No incidents or injuries have been reported in the United States.',
    'Two children were trapped: a boy (no injuries sustained) and a girl with minor injuries.',
  ])('returns true when "no injuries" leaves some: %s', text => {
    expect(hasReportedInjuries(text)).toBe(true);
  });

  it('returns true when incidents or injuries are described', () => {
    expect(hasReportedInjuries('The firm has received 3 reports of falls.')).toBe(true);
    expect(hasReportedInjuries('One infant suffered a minor bruise.')).toBe(true);
  });
});

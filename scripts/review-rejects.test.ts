import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecallItem } from '../src/lib/recalls';
import {
  reportRejects,
  reportUnsorted,
  rejectsForReview,
  unsortedForReview,
} from './review-rejects';

const today = new Date('2026-12-10T12:00:00Z');

function item(id: number, overrides: Partial<RecallItem>): RecallItem {
  return { RecallID: id, Title: `Recall ${id}`, RecallDate: '2026-12-08T00:00:00', ...overrides };
}

const childHazard = [{ Name: 'Poses a burn hazard to young children' }];

describe('rejectsForReview', () => {
  it('lists recent rejected recalls whose hazard names children, newest first', () => {
    const items = [
      item(1, { Title: 'Topkay Lighters Recalled', Hazards: childHazard }),
      item(2, { Title: 'Acme Recalls Cribs', Hazards: childHazard }), // kept by the filter
      item(3, { Title: 'Acme Recalls Lawn Mowers', Hazards: [{ Name: 'Blade can detach' }] }),
      item(4, {
        Title: 'LED Tea Lights Recalled',
        RecallDate: '2026-12-09T00:00:00',
        Hazards: childHazard,
      }),
      item(5, {
        Title: 'Old Lighters Recalled',
        RecallDate: '2026-11-01T00:00:00',
        Hazards: childHazard,
      }),
    ];
    expect(rejectsForReview(items, today).map(r => r.RecallID)).toEqual([4, 1]);
  });
});

describe('unsortedForReview', () => {
  it('lists recent kept recalls that no type claims, or only "Other toys"', () => {
    const items = [
      item(1, { Title: "Acme Recalls Children's Hammocks" }), // no type
      item(2, { Title: 'Acme Recalls Toy Trucks', RecallDate: '2026-12-09T00:00:00' }), // Other toys
      item(3, { Title: 'Acme Recalls Cribs' }), // typed
      item(4, { Title: 'Acme Recalls Lawn Mowers' }), // not a children's product
      item(5, { Title: "Old Children's Hammocks Recalled", RecallDate: '2026-11-01T00:00:00' }),
    ];
    expect(unsortedForReview(items, today).map(r => r.RecallID)).toEqual([2, 1]);
  });
});

describe('the reports', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('writes a linked list to the GitHub step summary', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    dir = mkdtempSync(join(tmpdir(), 'summary-'));
    const file = join(dir, 'summary.md');
    reportRejects(
      [
        item(1, {
          Title: 'Topkay Lighters Recalled',
          URL: 'https://www.cpsc.gov/Recalls/2026/topkay',
        }),
        item(2, { Title: 'LED Lights Recalled' }),
      ],
      file
    );
    const summary = readFileSync(file, 'utf8');
    expect(summary).toContain('whose hazard mentions children: 2');
    expect(summary).toContain(
      '- 2026-12-08 [Topkay Lighters Recalled](https://www.cpsc.gov/Recalls/2026/topkay)'
    );
    expect(summary).toContain('- 2026-12-08 LED Lights Recalled');
  });

  it('says where an unsorted recall is listed now', () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    dir = mkdtempSync(join(tmpdir(), 'summary-'));
    const file = join(dir, 'summary.md');
    reportUnsorted(
      [
        item(1, { Title: 'Acme Recalls Toy Trucks' }),
        item(2, { Title: "Acme Recalls Children's Hammocks" }),
      ],
      file
    );
    const summary = readFileSync(file, 'utf8');
    expect(summary).toContain('that fit no product type: 2');
    expect(summary).toContain('- 2026-12-08 Acme Recalls Toy Trucks (Other toys)');
    expect(summary).toContain("- 2026-12-08 Acme Recalls Children's Hammocks (no type)");
  });
});

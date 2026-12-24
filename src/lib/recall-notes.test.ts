import { describe, expect, it } from 'vitest';
import { RECALL_NOTES } from './recall-notes';

describe('RECALL_NOTES', () => {
  it.each(Object.entries(RECALL_NOTES))('%s is complete', (number, note) => {
    // As the database has them, without the dash CPSC prints.
    expect(number).toMatch(/^\d{5}$/);
    expect(note.remedy.join()).not.toBe('');
    for (const text of [note.lead, note.advice]) expect(text).toMatch(/\.$/);
    if (note.warning) {
      expect(note.warning.number).toMatch(/^\d\d-\d{3}$/);
      expect(note.warning.date).toMatch(/^20\d\d-\d\d-\d\dT00:00:00$/);
      expect(note.warning.url).toMatch(/^https:\/\/www\.cpsc\.gov\/Warnings\/20\d\d\/[\w-]+$/);
    }
  });

  it('never leaves a plain "Refund" on a recall whose refund has ended', () => {
    // 26069 still has one, for some of the mattresses, and says which.
    const plain = Object.values(RECALL_NOTES).filter(({ remedy }) => remedy.join() === 'Refund');
    expect(plain).toEqual([]);
  });
});

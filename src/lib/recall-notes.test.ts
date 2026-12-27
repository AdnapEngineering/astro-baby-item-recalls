import { describe, expect, it } from 'vitest';
import { RECALL_NOTES } from './recall-notes';

describe('RECALL_NOTES', () => {
  it('gives each recall by its number, in whole sentences, with the warning it comes from', () => {
    for (const [number, note] of Object.entries(RECALL_NOTES)) {
      // As the database has them, without the dash CPSC prints.
      expect(number).toMatch(/^\d{5}$/);
      expect(note.remedy.join(), number).not.toBe('');
      for (const text of [note.lead, note.advice]) expect(text, number).toMatch(/\.$/);
      if (!note.warning) continue;
      expect(note.warning.number, number).toMatch(/^\d\d-\d{3}$/);
      // The address is made from the date, so a wrong one leads nowhere.
      expect(new Date(note.warning.date).getTime(), number).not.toBeNaN();
      expect(note.warning.url, number).toMatch(/\/Warnings\/20\d\d\/CPSC-Warns-[\w-]+$/);
    }
  });

  it('never leaves a plain "Refund" on a recall whose refund has ended', () => {
    // 26069 still has one, for some of the mattresses, and says which.
    const plain = Object.values(RECALL_NOTES).filter(({ remedy }) => remedy.join() === 'Refund');
    expect(plain).toEqual([]);
  });
});

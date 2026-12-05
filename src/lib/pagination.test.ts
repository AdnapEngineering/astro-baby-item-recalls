import { describe, expect, it } from 'vitest';
import { pageWindow } from './pagination';

describe('pageWindow', () => {
  it('returns all pages when the count is small', () => {
    expect(pageWindow(1, 2)).toEqual([1, 2]);
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('inserts ellipses for large page counts at the start, middle, and end', () => {
    expect(pageWindow(1, 12)).toEqual([1, 2, 'ellipsis', 12]);
    expect(pageWindow(6, 12)).toEqual([1, 'ellipsis', 5, 6, 7, 'ellipsis', 12]);
    expect(pageWindow(12, 12)).toEqual([1, 'ellipsis', 11, 12]);
  });

  it('avoids a redundant ellipsis when adjacent to the boundary', () => {
    expect(pageWindow(3, 12)).toEqual([1, 2, 3, 4, 'ellipsis', 12]);
    expect(pageWindow(10, 12)).toEqual([1, 'ellipsis', 9, 10, 11, 12]);
  });
});

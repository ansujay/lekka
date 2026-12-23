import { describe, expect, it } from 'vitest';
import { nextSegment } from './PeriodSelector';

describe('nextSegment (radio group keys)', () => {
  it('arrows move and wrap; Home and End jump; other keys do nothing', () => {
    expect(nextSegment('ArrowRight', 0, 6)).toBe(1);
    expect(nextSegment('ArrowDown', 5, 6)).toBe(0);
    expect(nextSegment('ArrowLeft', 0, 6)).toBe(5);
    expect(nextSegment('ArrowUp', 3, 6)).toBe(2);
    expect(nextSegment('Home', 4, 6)).toBe(0);
    expect(nextSegment('End', 1, 6)).toBe(5);
    expect(nextSegment('Enter', 1, 6)).toBe(-1);
    expect(nextSegment('a', 1, 6)).toBe(-1);
  });
});

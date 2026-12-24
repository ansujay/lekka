import { describe, expect, it } from 'vitest';
import { detentOffsets, halfHeight, rubberBand, settle } from './sheetMath';

const VH = 852;
const FULL = VH - 47 - 10; // 795
const D = detentOffsets(['half', 'full'], VH, FULL);
const HALF = D[1]?.offset ?? 0;

describe('sheet detents', () => {
  it('half is 50% of the viewport, at least 360, at most full', () => {
    expect(halfHeight(852, FULL)).toBe(426);
    expect(halfHeight(600, 500)).toBe(360);
    expect(halfHeight(600, 300)).toBe(300);
  });
  it('orders detents top to bottom', () => {
    expect(D.map((d) => d.detent)).toEqual(['full', 'half']);
    expect(D[0]?.offset).toBe(0);
    expect(HALF).toBe(FULL - 426);
    expect(detentOffsets(['full'], VH, FULL)).toEqual([{ detent: 'full', offset: 0 }]);
  });
  it('rubber-bands above the top at 0.3x only', () => {
    expect(rubberBand(100, 0)).toBe(100);
    expect(rubberBand(-100, 0)).toBeCloseTo(-30);
  });
});

describe('settle', () => {
  it('snaps to the nearest detent when slow', () => {
    expect(settle(40, 0, D, FULL)).toEqual({ detent: 'full' });
    expect(settle(HALF - 40, 0, D, FULL)).toEqual({ detent: 'half' });
    expect(settle(HALF / 2 - 5, 0, D, FULL)).toEqual({ detent: 'full' });
  });
  it('projects velocity into the choice', () => {
    expect(settle(HALF / 2 - 20, 400, D, FULL)).toEqual({ detent: 'half' });
  });
  it('a fast flick down moves one detent lower, then dismisses', () => {
    expect(settle(20, 1200, D, FULL)).toEqual({ detent: 'half' });
    expect(settle(HALF, 1200, D, FULL)).toBe('dismiss');
  });
  it('a fast flick up expands', () => {
    expect(settle(HALF - 10, -1200, D, FULL)).toEqual({ detent: 'full' });
    expect(settle(HALF + 40, -1200, D, FULL)).toEqual({ detent: 'half' });
  });
  it('dismisses past 40% of the lowest detent height', () => {
    const visible = FULL - HALF;
    expect(settle(HALF + visible * 0.39, 0, D, FULL)).toEqual({ detent: 'half' });
    expect(settle(HALF + visible * 0.41, 0, D, FULL)).toBe('dismiss');
  });
  it('a single full detent only dismisses by distance or speed', () => {
    const one = detentOffsets(['full'], VH, FULL);
    expect(settle(100, 0, one, FULL)).toEqual({ detent: 'full' });
    expect(settle(FULL * 0.5, 0, one, FULL)).toBe('dismiss');
    expect(settle(10, 900, one, FULL)).toBe('dismiss');
  });
});

describe('fit detent', () => {
  it('shows exactly the content height, capped at full', () => {
    expect(detentOffsets(['fit'], VH, FULL, 300)).toEqual([{ detent: 'fit', offset: FULL - 300 }]);
    expect(detentOffsets(['fit'], VH, FULL, FULL + 200)).toEqual([{ detent: 'fit', offset: 0 }]);
  });
  it('is the whole panel when the content height is unknown', () => {
    expect(detentOffsets(['fit'], VH, FULL)).toEqual([{ detent: 'fit', offset: 0 }]);
  });
  it('a drag down past 40% of the fitted height dismisses; less springs back', () => {
    const fit = detentOffsets(['fit'], VH, FULL, 300);
    const top = fit[0]?.offset ?? 0;
    expect(settle(top + 100, 0, fit, FULL)).toEqual({ detent: 'fit' });
    expect(settle(top + 130, 0, fit, FULL)).toBe('dismiss');
  });
});

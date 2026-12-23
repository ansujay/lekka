import { describe, expect, it } from 'vitest';
import { periodContaining } from '../../core/periods';
import { toLocalDate } from '../../core/dates';
import {
  axisLabel,
  barPath,
  chartDomain,
  isOver,
  labelPlacement,
  labelIndices,
  longLabel,
  maxBarsFor,
  MAX_BAR,
  MAX_BARS,
  MAX_SLOT,
  MIN_SLOT,
  niceCeil,
  slotAt,
  slotLayout,
  stepIndex,
  tipStart,
  yFor,
} from './chartMath';

const p = (type: Parameters<typeof periodContaining>[0], d: string) => periodContaining(type, toLocalDate(d));

describe('bar count and slot layout', () => {
  it('fits as many bars as the width allows, at least one', () => {
    expect(maxBarsFor(0)).toBe(1);
    expect(maxBarsFor(Number.NaN)).toBe(1);
    expect(maxBarsFor(10)).toBe(1);
    expect(maxBarsFor(MIN_SLOT * 12)).toBe(12);
    expect(maxBarsFor(343)).toBe(Math.floor(343 / MIN_SLOT));
    expect(maxBarsFor(100_000)).toBe(MAX_BARS);
  });

  it('does not stretch bars when there are few periods', () => {
    const few = slotLayout(343, 3);
    expect(few.slot).toBe(MAX_SLOT);
    expect(few.barWidth).toBe(MAX_BAR);
    expect(few.x0).toBe(343 - 3 * MAX_SLOT); // right-aligned: now at the edge
  });

  it('fills the width exactly when bars are many', () => {
    const w = 343;
    const n = maxBarsFor(w);
    const l = slotLayout(w, n);
    expect(l.slot).toBeGreaterThanOrEqual(MIN_SLOT);
    expect(l.x0 + l.slot * n).toBeLessThanOrEqual(w + 1e-9);
    expect(l.barWidth).toBe(Math.min(MAX_BAR, l.slot - 6));
  });

  it('maps an x position to a slot, or null outside the bars', () => {
    const l = slotLayout(343, 3);
    expect(slotAt(0, l, 3)).toBeNull();
    expect(slotAt(l.x0 + 1, l, 3)).toBe(0);
    expect(slotAt(342, l, 3)).toBe(2);
    expect(slotAt(343 + 5, l, 3)).toBeNull();
  });
});

describe('scale', () => {
  it('rounds up to nice numbers', () => {
    expect(niceCeil(0)).toBe(0);
    expect(niceCeil(-5)).toBe(0);
    expect(niceCeil(1)).toBe(1);
    expect(niceCeil(1.2)).toBe(2);
    expect(niceCeil(2.3)).toBe(2.5);
    expect(niceCeil(4.1)).toBe(5);
    expect(niceCeil(7)).toBe(10);
    expect(niceCeil(2_266_500)).toBe(2_500_000);
    expect(niceCeil(100)).toBe(100);
  });

  it('floors unsigned charts at zero', () => {
    expect(chartDomain([120, 300, 50], false)).toEqual({ lo: 0, hi: 500 });
    expect(chartDomain([], false)).toEqual({ lo: 0, hi: 1 });
    expect(chartDomain([0, 0], true)).toEqual({ lo: 0, hi: 1 });
  });

  it('keeps zero inside a signed domain with room for negative bars', () => {
    expect(chartDomain([300, -120], true)).toEqual({ lo: -200, hi: 500 });
    expect(chartDomain([-30, -80], true)).toEqual({ lo: -100, hi: 0 });
    expect(chartDomain([40, 90], true)).toEqual({ lo: 0, hi: 100 });
  });

  it('places values between the plot edges, zero on the baseline', () => {
    const d = chartDomain([300, -120], true);
    expect(yFor(d.hi, d, 10, 110)).toBe(10);
    expect(yFor(d.lo, d, 10, 110)).toBe(110);
    const zero = yFor(0, d, 10, 110);
    expect(zero).toBeCloseTo(10 + (500 / 700) * 100, 9);
    expect(yFor(300, d, 10, 110)).toBeLessThan(zero);
    expect(yFor(-120, d, 10, 110)).toBeGreaterThan(zero);
  });
});

describe('bar paths', () => {
  it('rounds the far end upward and downward', () => {
    expect(barPath(0, 100, 50, 20, 4)).toContain('V54');
    expect(barPath(0, 100, 150, 20, 4)).toContain('V146');
  });
  it('clamps the radius for tiny bars and allows none', () => {
    expect(barPath(0, 100, 99, 20, 4)).toContain('a1 1');
    expect(barPath(0, 100, 50, 20, 0)).toBe('M0 100V50H20V100Z');
  });
});

describe('axis labels', () => {
  it('uses dates for D, W and 2W', () => {
    expect(axisLabel('D', p('D', '2026-12-23'))).toBe('23 Dec');
    expect(axisLabel('W', p('W', '2026-12-23'))).toBe('21 Dec');
    expect(axisLabel('2W', p('2W', '2026-12-23'))).toMatch(/^\d{1,2} [A-Z][a-z]{2}$/);
  });
  it('uses month initials for M', () => {
    expect(axisLabel('M', p('M', '2026-12-23'))).toBe('D');
    expect(axisLabel('M', p('M', '2026-01-02'))).toBe('J');
    expect(axisLabel('M', p('M', '2026-05-02'))).toBe('M');
  });
  it("uses \"Q4 '26\" for 3M", () => {
    expect(axisLabel('3M', p('3M', '2026-12-23'))).toBe("Q4 '26");
    expect(axisLabel('3M', p('3M', '2027-01-01'))).toBe("Q1 '27");
    expect(axisLabel('3M', p('3M', '2009-05-01'))).toBe("Q2 '09");
  });
  it('uses the year for Y', () => {
    expect(axisLabel('Y', p('Y', '2026-12-23'))).toBe('2026');
  });
  it('spells periods out for the readout', () => {
    expect(longLabel('M', p('M', '2026-12-23'))).toBe('December 2026');
    expect(longLabel('3M', p('3M', '2026-12-23'))).toBe('Q4 2026');
    expect(longLabel('W', p('W', '2026-12-23'))).toBe('Week of 21 Dec 2026');
    expect(longLabel('D', p('D', '2026-12-23'))).toBe('23 Dec 2026');
    expect(longLabel('Y', p('Y', '2026-12-23'))).toBe('2026');
  });
});

describe('label skipping', () => {
  it('labels every bar when they are wide enough, newest always included', () => {
    expect(labelIndices('M', 5, 30)).toEqual([0, 1, 2, 3, 4]);
    const sparse = labelIndices('D', 14, MIN_SLOT);
    expect(sparse.at(-1)).toBe(13);
  });
  it('skips labels so wide ones do not overlap', () => {
    const idx = labelIndices('D', 14, MIN_SLOT);
    for (let i = 1; i < idx.length; i++) {
      expect(((idx[i] ?? 0) - (idx[i - 1] ?? 0)) * MIN_SLOT).toBeGreaterThanOrEqual(40);
    }
    expect(idx.length).toBeLessThan(14);
  });
  it('handles zero bars', () => {
    expect(labelIndices('Y', 0, 30)).toEqual([]);
  });
});

describe('keyboard stepping', () => {
  it('starts at the newest bar and clamps at the ends', () => {
    expect(stepIndex(null, 'ArrowLeft', 5)).toBe(4);
    expect(stepIndex(null, 'ArrowRight', 5)).toBe(4);
    expect(stepIndex(2, 'ArrowLeft', 5)).toBe(1);
    expect(stepIndex(0, 'ArrowLeft', 5)).toBe(0);
    expect(stepIndex(4, 'ArrowRight', 5)).toBe(4);
    expect(stepIndex(2, 'Home', 5)).toBe(0);
    expect(stepIndex(2, 'End', 5)).toBe(4);
    expect(stepIndex(2, 'a', 5)).toBeNull();
    expect(stepIndex(null, 'ArrowLeft', 0)).toBeNull();
  });
});

describe('budget colour, projection tip and label placement', () => {
  it('colours a Budget bar by the figure as displayed, like the headline', () => {
    expect(isOver(-100)).toBe(true);
    expect(isOver(-50)).toBe(true); // shows "₹1 over"
    expect(isOver(-49)).toBe(false); // shows "₹0 under"
    expect(isOver(0)).toBe(false);
    expect(isOver(250)).toBe(false);
  });

  it('starts the tip at the actual, or at zero when the projection crosses zero', () => {
    expect(tipStart(100, 150)).toBe(100);
    expect(tipStart(-100, -150)).toBe(-100);
    expect(tipStart(100, 40)).toBe(100);
    expect(tipStart(100, -50)).toBe(0);
    expect(tipStart(-100, 50)).toBe(0);
    expect(tipStart(0, -50)).toBe(0);
  });

  it('centres labels under their bar, nudging only the edge ones inside', () => {
    const width = 220;
    const layout = slotLayout(width, 10); // slot 22, x0 0
    expect(labelPlacement('M', 4, layout, width)).toEqual({ x: 99, anchor: 'middle' });
    // "Q4 '26" is wider than the last slot: pinned to the right edge, not centred on the previous bar.
    expect(labelPlacement('3M', 9, layout, width)).toEqual({ x: width, anchor: 'end' });
    expect(labelPlacement('3M', 0, layout, width)).toEqual({ x: 0, anchor: 'start' });
    // A single-letter month fits centred even at the edges.
    expect(labelPlacement('M', 9, layout, width).anchor).toBe('middle');
  });
});

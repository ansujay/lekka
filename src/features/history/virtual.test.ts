import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { HeightCache, indexAt, prefixSums, rangeContains, totalOf, windowRange } from './virtual';

describe('prefixSums / indexAt', () => {
  it('builds offsets with the total last', () => {
    const o = prefixSums([10, 20, 30]);
    expect([...o]).toEqual([0, 10, 30, 60]);
    expect(totalOf(o)).toBe(60);
    expect(totalOf(prefixSums([]))).toBe(0);
  });

  it('finds the item containing y, clamped to the list', () => {
    const o = prefixSums([10, 20, 30]);
    expect(indexAt(o, -5)).toBe(0);
    expect(indexAt(o, 0)).toBe(0);
    expect(indexAt(o, 9.9)).toBe(0);
    expect(indexAt(o, 10)).toBe(1);
    expect(indexAt(o, 29)).toBe(1);
    expect(indexAt(o, 30)).toBe(2);
    expect(indexAt(o, 1e9)).toBe(2);
    expect(indexAt(prefixSums([]), 0)).toBe(-1);
  });

  it('skips zero-height items to the last one at that offset', () => {
    const o = prefixSums([10, 0, 0, 10]);
    expect(indexAt(o, 10)).toBe(3);
  });

  it('agrees with a linear scan (property)', async () => {
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 200 }), { minLength: 1, maxLength: 300 }), fc.double({ min: -50, max: 70_000, noNaN: true }), (hs, y) => {
        const o = prefixSums(hs);
        let want = 0;
        for (let i = 0; i < hs.length; i++) if ((o[i] ?? 0) <= y) want = i;
        expect(indexAt(o, y)).toBe(want);
      }),
    );
  });
});

describe('windowRange', () => {
  const o = prefixSums(Array.from({ length: 1000 }, () => 50)); // 50,000 px

  it('covers the viewport plus overscan', () => {
    expect(windowRange(o, 0, 800, 0)).toEqual({ start: 0, end: 17 });
    expect(windowRange(o, 1000, 1800, 200)).toEqual({ start: 16, end: 41 });
  });

  it('clamps at both ends', () => {
    expect(windowRange(o, -500, 300, 100)).toEqual({ start: 0, end: 9 });
    expect(windowRange(o, 49_500, 50_500, 100)).toEqual({ start: 988, end: 1000 });
    expect(windowRange(prefixSums([]), 0, 100, 10)).toEqual({ start: 0, end: 0 });
    expect(windowRange(o, 60_000, 61_000, 0)).toEqual({ start: 0, end: 0 });
  });

  it('every item intersecting the band is inside the range (property)', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 120 }), { minLength: 1, maxLength: 400 }),
        fc.integer({ min: 0, max: 30_000 }),
        fc.integer({ min: 100, max: 1200 }),
        fc.integer({ min: 0, max: 900 }),
        (hs, top, h, over) => {
          const off = prefixSums(hs);
          const r = windowRange(off, top, top + h, over);
          for (let i = 0; i < hs.length; i++) {
            const a = off[i] ?? 0;
            const b = off[i + 1] ?? 0;
            const hit = b > top - over && a < top + h + over;
            if (hit) expect(i >= r.start && i < r.end, `item ${i}`).toBe(true);
          }
        },
      ),
    );
  });

  it('rangeContains', () => {
    expect(rangeContains({ start: 2, end: 10 }, { start: 3, end: 9 })).toBe(true);
    expect(rangeContains({ start: 2, end: 10 }, { start: 1, end: 9 })).toBe(false);
  });
});

describe('HeightCache', () => {
  it('estimates from defaults, then from the running average of each class', () => {
    const c = new HeightCache<'a' | 'b'>({ a: 50, b: 30 });
    expect(c.get('x', 'a')).toBe(50);
    expect(c.set('x', 'a', 60)).toBe(true);
    expect(c.set('y', 'a', 70)).toBe(true);
    expect(c.get('x', 'a')).toBe(60);
    expect(c.get('unmeasured', 'a')).toBe(65);
    expect(c.get('unmeasured', 'b')).toBe(30);
  });

  it('ignores sub-pixel noise and re-measures replace the old value in the average', () => {
    const c = new HeightCache<'a'>({ a: 50 });
    c.set('x', 'a', 60);
    const v = c.version;
    expect(c.set('x', 'a', 60.2)).toBe(false);
    expect(c.version).toBe(v);
    expect(c.set('x', 'a', 80)).toBe(true);
    expect(c.estimate('a')).toBe(80);
    expect(c.set('x', 'a', Number.NaN)).toBe(false);
    c.clear();
    expect(c.has('x')).toBe(false);
    expect(c.estimate('a')).toBe(50);
  });
});

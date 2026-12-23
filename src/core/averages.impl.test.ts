// The per-index averages cache (docs/core-api.md R15): the once-a-minute tick
// must not recompute averages, and the cache must never change a result.
import { describe, expect, it } from 'vitest';
import { averages } from './averages';
import { fixedClock, momentOf } from './clock';
import { toLocalDate } from './dates';
import { buildIndex } from './index-data';
import { chartPoints, insights } from './insights';
import { fixtureA } from './test-support/fixtures';
import { PERIOD_TYPES } from './types';

const d = toLocalDate;

describe('averages cache', () => {
  it('returns the same object while today stays in the same period, for the same index', () => {
    const ix = buildIndex(fixtureA());
    for (const type of PERIOD_TYPES) {
      const a = averages(ix, type, d('2026-12-23'));
      expect(averages(ix, type, d('2026-12-23')), type).toBe(a);
    }
    // Same month, another day: M is reused, D is not.
    expect(averages(ix, 'M', d('2026-12-24'))).toBe(averages(ix, 'M', d('2026-12-23')));
    expect(averages(ix, 'D', d('2026-12-24'))).not.toBe(averages(ix, 'D', d('2026-12-23')));
  });

  it('a cached result equals a fresh one, across period changes and back', () => {
    const data = fixtureA();
    const warm = buildIndex(data);
    for (const type of PERIOD_TYPES) {
      for (const day of ['2026-12-23', '2027-01-04', '2026-12-23', '2026-11-30', '2027-02-01']) {
        // A new index has an empty cache, so this is the uncached value.
        expect(averages(warm, type, d(day)), `${type} ${day}`).toEqual(averages(buildIndex(data), type, d(day)));
      }
    }
  });

  it('is per index: new data gives new averages', () => {
    const data = fixtureA();
    const a = averages(buildIndex(data), 'M', d('2026-12-23'));
    const b = averages(buildIndex({ ...data, entries: data.entries.filter((e) => e.id !== 'E2') }), 'M', d('2026-12-23'));
    expect(b.figures?.spending).not.toBe(a.figures?.spending);
  });

  it('insights and chartPoints share the averages across ticks; only the projection moves', () => {
    const ix = buildIndex(fixtureA());
    const morning = insights(ix, 'M', momentOf(fixedClock('2026-12-23', 0.25)));
    const evening = insights(ix, 'M', momentOf(fixedClock('2026-12-23', 0.75)));
    expect(evening.averages).toBe(morning.averages);
    expect(evening.figures.spending).toBe(morning.figures.spending);
    expect(evening.projection.spending).toBeLessThan(morning.projection.spending);
    const pts = chartPoints(ix, 'M', momentOf(fixedClock('2026-12-23', 0.75)), 12);
    expect(pts[pts.length - 1]?.projection?.spending).toBe(evening.projection.spending);
  });
});

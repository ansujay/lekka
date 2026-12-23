// The Insights screen's computations at the size the brief expects (5,500
// entries): a model for every period type plus the chart points.
import { describe, expect, it } from 'vitest';
import { fixedClock, momentOf } from '../../core/clock';
import { addDays, epochDay, fromEpochDay, toLocalDate } from '../../core/dates';
import { buildIndex } from '../../core/index-data';
import { chartPoints, insights } from '../../core/insights';
import { seedTags } from '../../core/tags';
import { prng, series } from '../../core/test-support/fixtures';
import { PERIOD_TYPES, type Entry } from '../../core/types';
import { MAX_BARS } from './chartMath';

describe('Insights performance (5,500 entries)', () => {
  const today = toLocalDate('2026-12-23');
  const r = prng(7);
  const tags = seedTags();
  const exp = tags.filter((t) => t.kind === 'expense');
  const entries: Entry[] = [];
  for (let i = 0; i < 5500; i++) {
    const t = exp[Math.floor(r() * exp.length)];
    if (!t) throw new Error('no tag');
    entries.push({
      id: `e${i}`,
      kind: 'expense',
      tagId: t.id,
      amountMinor: 100 + Math.floor(r() * 400000),
      date: fromEpochDay(epochDay(today) - Math.floor(r() * 2400)),
      createdAt: i,
      updatedAt: i,
    });
  }
  const list = [
    series('s1', 'income', 'seed-income-salary', 6_000_000, 'monthly', addDays(today, -2400)),
    series('s2', 'expense', 'seed-expense-home', 2_000_000, 'monthly', addDays(today, -2300)),
    series('s3', 'expense', 'seed-expense-utilities', 150_000, 'weekly', addDays(today, -1000)),
  ];
  const ix = buildIndex({ tags, entries, series: list });
  const moment = momentOf(fixedClock(today, 0.4));

  it('computes every period type and its chart in well under a frame budget', () => {
    const times: Record<string, number> = {};
    const t0 = performance.now();
    for (const type of PERIOD_TYPES) {
      const t = performance.now();
      const m = insights(ix, type, moment);
      const pts = chartPoints(ix, type, moment, MAX_BARS);
      times[type] = performance.now() - t;
      expect(m.summary).toHaveLength(4);
      expect(pts.length).toBeGreaterThan(0);
    }
    const total = performance.now() - t0;
    console.log(`insights+chartPoints per type (ms): ${JSON.stringify(times, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))}; total ${total.toFixed(1)}`);
    for (const [type, ms] of Object.entries(times)) expect(ms, `${type} ${ms.toFixed(1)} ms`).toBeLessThan(250);
  });
});

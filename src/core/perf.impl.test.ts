import { describe, expect, it } from 'vitest';
import { averages } from './averages';
import { parseBackup, serializeBackup } from './backup';
import { addDays, fromEpochDay, epochDay, toLocalDate } from './dates';
import { figuresForPeriod, figuresForRange } from './figures';
import { historyCard, historySummaries } from './history';
import type { HistoryQuery } from './history';
import { buildIndex } from './index-data';
import { mergeDatasets } from './merge';
import { periodContaining } from './periods';
import { prng, series, tag } from './test-support/fixtures';
import { seedTags } from './tags';
import type { Dataset, Entry, Frequency, PeriodType, Series } from './types';
import { defaultSettings, PERIOD_TYPES } from './types';

const TODAY = toLocalDate('2026-12-23');
const SAFETY = 5;

/** 6,000 live entries over ~2,500 days, 200 series, seeded. */
export function synthetic(seed = 42): Dataset {
  const r = prng(seed);
  const tags = seedTags();
  const exp = tags.filter((t) => t.kind === 'expense');
  const inc = tags.filter((t) => t.kind === 'income');
  const start = epochDay(TODAY) - 2500;
  const entries: Entry[] = [];
  for (let i = 0; i < 6000; i++) {
    const income = r() < 0.05;
    const t = (income ? inc : exp)[Math.floor(r() * (income ? inc.length : exp.length))] ?? tag('x', 'x', 'expense', 0);
    entries.push({
      id: `e${i.toString(36)}-${Math.floor(r() * 1e9).toString(36)}`,
      kind: income ? 'income' : 'expense',
      tagId: t.id,
      amountMinor: 100 + Math.floor(r() * 500000),
      date: fromEpochDay(start + Math.floor(r() * 2510)),
      createdAt: i,
      updatedAt: i,
      ...(r() < 0.4 ? { memo: `memo ${Math.floor(r() * 300)}` } : {}),
    });
  }
  const freqs: Frequency[] = ['daily', 'weekly', 'monthly', 'monthly', 'monthly', 'quarterly', 'yearly', 'yearly'];
  const list: Series[] = [];
  for (let i = 0; i < 200; i++) {
    const income = r() < 0.1;
    const t = (income ? inc : exp)[Math.floor(r() * (income ? inc.length : exp.length))] ?? tag('x', 'x', 'expense', 0);
    const s = fromEpochDay(start + Math.floor(r() * 2400));
    const end = r() < 0.5 ? { endDate: addDays(s, Math.floor(r() * 1500)) } : {};
    list.push(series(`s${i}`, income ? 'income' : 'expense', t.id, 1000 + Math.floor(r() * 5000000), freqs[Math.floor(r() * freqs.length)] ?? 'monthly', s, end));
  }
  return { tags, entries, series: list };
}

function time(fn: () => unknown, reps = 5): number {
  fn(); // warm-up
  let best = Infinity;
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now();
    fn();
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

describe('performance budgets §15 (6,000 entries, 200 series, ×5 safety)', () => {
  const ds = synthetic();
  const ix = buildIndex(ds);
  const q: HistoryQuery = { grouping: 'date', view: 'all', search: '' };
  const results: Record<string, number> = {};
  const check = (name: string, budget: number, fn: () => unknown): void => {
    const ms = time(fn);
    results[name] = ms;
    expect(ms, `${name} ${ms.toFixed(2)} ms`).toBeLessThan(budget * SAFETY);
  };

  it('meets every budget', () => {
    expect(ix.entries).toHaveLength(6000);
    check('buildIndex', 10, () => buildIndex(ds));
    for (const t of PERIOD_TYPES) check(`figuresForPeriod ${t}`, 5, () => figuresForPeriod(ix, periodContaining(t, TODAY)));
    for (const [t, budget] of [['D', 50], ['M', 10]] as [PeriodType, number][]) {
      check(`averages ${t}`, budget, () => averages(ix, t, TODAY));
      check(`figuresForRange ${t}`, budget, () => figuresForRange(ix, t, ix.earliestDate ?? TODAY, TODAY));
      check(`historySummaries ${t}`, budget, () => historySummaries(ix, t, q, TODAY));
      check(`historySummaries ${t} search`, budget, () => historySummaries(ix, t, { ...q, search: 'memo 1' }, TODAY));
    }
    for (const t of PERIOD_TYPES) {
      check(`historyCard ${t} date`, 5, () => historyCard(ix, periodContaining(t, TODAY), q));
      check(`historyCard ${t} tag`, 5, () => historyCard(ix, periodContaining(t, TODAY), { ...q, grouping: 'tag' }));
    }
    const other: Dataset = { ...ds, entries: ds.entries.map((e, i) => (i % 3 === 0 ? { ...e, updatedAt: e.updatedAt + 1, amountMinor: 1 } : e)) };
    check('mergeDatasets', 100, () => mergeDatasets(ds, other));
    const settings = defaultSettings('dev');
    check('serializeBackup', 100, () => serializeBackup(ds, settings, 1));
    const text = serializeBackup(ds, settings, 1);
    check('parseBackup', 100, () => parseBackup(text));
    // Visible in `vitest run --reporter=verbose` output; used for the Phase 2 report.
    console.log(Object.entries(results).map(([k, v]) => `${k.padEnd(32)} ${v.toFixed(3)} ms`).join('\n'));
  });
});

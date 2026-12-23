import { describe, expect, it } from 'vitest';
import { toLocalDate } from './dates';
import { historyCard, historySummaries } from './history';
import type { HistoryDateCard, HistoryQuery, HistoryTagCard } from './history';
import { buildIndex } from './index-data';
import { periodFromKey } from './periods';
import { entry, fixtureA, series, tag } from './test-support/fixtures';

const d = toLocalDate;
const TOL = 6;
const ds = fixtureA();
const ix = buildIndex(ds);
const q = (over: Partial<HistoryQuery> = {}): HistoryQuery => ({ grouping: 'date', view: 'all', search: '', ...over });
const dateCard = (key: string, over: Partial<HistoryQuery> = {}): HistoryDateCard =>
  historyCard(ix, periodFromKey(key), q(over)) as HistoryDateCard;

describe('Fixture A history §16.5', () => {
  it('M December by date', () => {
    const c = dateCard('M:2026-12-01');
    expect(c.income).toBe(6500000);
    expect(c.spending).toBeCloseTo(2231158.333333, TOL);
    expect(c.rowCount).toBe(10);
    expect(c.repeating?.count).toBe(1);
    expect(c.repeating?.income).toBe(0);
    expect(c.repeating?.spending).toBeCloseTo(4158.333333, TOL);
    expect(c.repeating?.rows[0]).toMatchObject({ type: 'share', seriesId: 'S3', seriesAmount: 49900, frequency: 'yearly', key: 's:S3' });
    expect(c.days.map((x) => `${x.date.slice(5)}:${x.rows.map((r) => (r.type === 'entry' ? r.entryId : r.seriesId)).join(',')}`)).toEqual([
      '12-30:E6', '12-23:E5', '12-21:S4', '12-14:S4', '12-10:E7', '12-07:S4', '12-05:S2', '12-02:E4', '12-01:S1',
    ]);
  });

  it.each([
    [{ view: 'nonRecurring' as const }, 500000, 197000, 4],
    [{ view: 'recurring' as const }, 6000000, 2034158.333333, 6],
    [{ search: 'fun' }, 0, 124158.333333, 2],
    [{ search: '  RENT ' }, 0, 2000000, 1],
    [{ search: 'zzz' }, 0, 0, 0],
  ])('query %o', (over, income, spending, rows) => {
    const c = dateCard('M:2026-12-01', over);
    expect(c.income).toBeCloseTo(income, TOL);
    expect(c.spending).toBeCloseTo(spending, TOL);
    expect(c.rowCount).toBe(rows);
  });

  it('M December by tag', () => {
    const c = historyCard(ix, periodFromKey('M:2026-12-01'), q({ grouping: 'tag' })) as HistoryTagCard;
    expect(c.tags.map((g) => g.tagId)).toEqual(['salary', 'home', 'fun', 'food']);
    const pct = c.tags.map((g) => g.percent);
    expect(pct[0]).toBeCloseTo(100, TOL);
    expect(pct[1]).toBeCloseTo(89.639537, TOL);
    expect(pct[2]).toBeCloseTo(5.564748, TOL);
    expect(pct[3]).toBeCloseTo(4.795715, TOL);
    expect(c.tags[2]?.rows.map((r) => r.key)).toEqual(['s:S3', 'e:E6']);
  });

  it('D view', () => {
    const c = dateCard('D:2026-12-23');
    expect(c.income).toBeCloseTo(197260.273973, TOL);
    expect(c.spending).toBeCloseTo(97890.136986, TOL);
    expect(c.rowCount).toBe(4);
    expect(c.repeating?.count).toBe(3);
    expect(c.repeating?.income).toBeCloseTo(197260.273973, TOL);
    expect(c.repeating?.spending).toBeCloseTo(65890.136986, TOL);
    expect(c.repeating?.rows.map((r) => r.seriesId)).toEqual(['S1', 'S2', 'S3']);
    expect(c.days.map((x) => x.date)).toEqual(['2026-12-23']);
  });

  it('Y view', () => {
    const c = dateCard('Y:2026-01-01');
    expect(c.repeating).toBeNull();
    expect(c.rowCount).toBe(17);
    expect(c.income).toBe(18500000);
    expect(c.spending).toBe(6534900);
  });

  it('history range', () => {
    expect(historySummaries(ix, 'M', q(), d('2026-12-23')).map((s) => s.period.key)).toEqual([
      'M:2026-12-01', 'M:2026-11-01', 'M:2026-10-01',
    ]);
    const ix2 = buildIndex({ ...ds, entries: [...ds.entries, entry('E9', 'expense', 'food', 100, '2027-02-10')] });
    const s = historySummaries(ix2, 'M', q(), d('2026-12-23'));
    expect(s.map((x) => x.period.key)).toEqual(['M:2027-02-01', 'M:2027-01-01', 'M:2026-12-01', 'M:2026-11-01', 'M:2026-10-01']);
    expect(s[1]?.rowCount).toBe(3);
    expect(historySummaries(ix, 'M', q({ search: 'zzz' }), d('2026-12-23'))).toEqual([]);
    expect(historySummaries(buildIndex({ tags: [], entries: [], series: [] }), 'M', q(), d('2026-12-23'))).toEqual([]);
  });
});

describe('twelve rows', () => {
  const only = buildIndex({
    tags: [tag('t', 'T', 'expense', 0)],
    entries: [],
    series: [series('m', 'expense', 't', 200000, 'monthly', '2026-01-31')],
  });
  it('Y, M and D views', () => {
    const y = historyCard(only, periodFromKey('Y:2026-01-01'), q()) as HistoryDateCard;
    expect(y.rowCount).toBe(12);
    expect(y.spending).toBe(2400000);
    expect(y.days.map((x) => x.date).reverse()[1]).toBe('2026-02-28');
    const m = historyCard(only, periodFromKey('M:2026-02-01'), q()) as HistoryDateCard;
    expect(m.days.map((x) => x.date)).toEqual(['2026-02-28']);
    const dd = historyCard(only, periodFromKey('D:2026-02-28'), q()) as HistoryDateCard;
    expect(dd.days).toEqual([]);
    expect(dd.repeating?.rows[0]?.amount).toBeCloseTo(6575.342466, TOL);
  });
});

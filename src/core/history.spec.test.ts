// Independent spec tests for history.ts (docs/core-api.md §11, §16.5; BRIEF §7.4; decisions #6).
import { describe, expect, it } from 'vitest';
import { historyCard, historySummaries } from './history';
import type {
  EntryRow, HistoryCard, HistoryDateCard, HistoryQuery, HistoryRow, HistoryTagCard, OccurrenceRow, ShareRow,
} from './history';
import { buildIndex, tagOf } from './index-data';
import type { DatasetIndex } from './index-data';
import { figuresForPeriod } from './figures';
import { periodFromKey, periodsBetween } from './periods';
import { maxDate } from './dates';
import type { Period } from './periods';
import { contributionMode } from './recurrence';
import { PERIOD_TYPES } from './types';
import type { HistoryGrouping, HistoryView, PeriodType } from './types';
import {
  A_TAGS, d, expectMoney, fixtureA, mkDataset, mkEntry, mkSeries, mkTag, randomDataset,
} from './__spec__/fixtures';

const TODAY = d('2026-12-23');
const q = (grouping: HistoryGrouping, view: HistoryView = 'all', search = ''): HistoryQuery => ({ grouping, view, search });
const dateCard = (ix: DatasetIndex, key: string, view: HistoryView = 'all', search = ''): HistoryDateCard => {
  const c = historyCard(ix, periodFromKey(key), q('date', view, search));
  expect(c.grouping).toBe('date');
  return c as HistoryDateCard;
};
const tagCard = (ix: DatasetIndex, key: string, view: HistoryView = 'all', search = ''): HistoryTagCard => {
  const c = historyCard(ix, periodFromKey(key), q('tag', view, search));
  expect(c.grouping).toBe('tag');
  return c as HistoryTagCard;
};
function rowsOf(card: HistoryCard): HistoryRow[] {
  return card.grouping === 'date'
    ? [...(card.repeating?.rows ?? []), ...card.days.flatMap((x) => x.rows)]
    : card.tags.flatMap((g) => g.rows);
}
const c = (n: number): number => 1_790_000_000_000 + n * 1000; // Fixture A createdAt

describe('Fixture A, M view, December, Group by Date (§16.5)', () => {
  const ix = buildIndex(fixtureA());
  const card = dateCard(ix, 'M:2026-12-01');

  it('totals and row count', () => {
    expect(card.period.key).toBe('M:2026-12-01');
    expect(card.income).toBe(6500000);
    expectMoney(card.spending, 2231158.333333333);
    expect(card.rowCount).toBe(10);
  });

  it('Repeating group holds the S3 share only', () => {
    expect(card.repeating).not.toBeNull();
    expect(card.repeating?.count).toBe(1);
    expect(card.repeating?.income).toBe(0);
    expectMoney(card.repeating?.spending ?? NaN, 49900 / 12);
    const row = card.repeating?.rows[0] as ShareRow;
    expect(row).toMatchObject({
      type: 'share', key: 's:S3', kind: 'expense', tagId: 'fun', memo: 'Streaming', seriesId: 'S3',
      seriesAmount: 49900, frequency: 'yearly',
    });
    expectMoney(row.amount, 49900 / 12);
  });

  it('days, newest first, with the right rows; E8 (deleted) never appears', () => {
    expect(card.days.map((x) => [x.date, x.rows.map((r) => r.key)])).toEqual([
      ['2026-12-30', ['e:E6']],
      ['2026-12-23', ['e:E5']],
      ['2026-12-21', ['o:S4:2026-12-21']],
      ['2026-12-14', ['o:S4:2026-12-14']],
      ['2026-12-10', ['e:E7']],
      ['2026-12-07', ['o:S4:2026-12-07']],
      ['2026-12-05', ['o:S2:2026-12-05']],
      ['2026-12-02', ['e:E4']],
      ['2026-12-01', ['o:S1:2026-12-01']],
    ]);
  });

  it('row shapes', () => {
    const all = rowsOf(card);
    const e4 = all.find((r) => r.key === 'e:E4') as EntryRow;
    expect(e4).toMatchObject({
      type: 'entry', kind: 'expense', tagId: 'food', memo: 'Lunch', amount: 45000, entryId: 'E4',
      date: '2026-12-02', createdAt: c(4),
    });
    const e5 = all.find((r) => r.key === 'e:E5') as EntryRow;
    expect('memo' in e5 && e5.memo !== undefined).toBe(false);
    const s2 = all.find((r) => r.key === 'o:S2:2026-12-05') as OccurrenceRow;
    expect(s2).toMatchObject({
      type: 'occurrence', kind: 'expense', tagId: 'home', memo: 'Rent', amount: 2000000, seriesId: 'S2',
      date: '2026-12-05', frequency: 'monthly',
    });
    const s1 = all.find((r) => r.key === 'o:S1:2026-12-01') as OccurrenceRow;
    // A row's amount is what it contributes to the card total: the full income, not the budget part.
    expect(s1).toMatchObject({ kind: 'income', amount: 6000000, tagId: 'salary' });
    expect(all.some((r) => r.key.includes('E8'))).toBe(false);
  });

  it.each<[HistoryView, string, number, number, number]>([
    ['nonRecurring', '', 500000, 197000, 4],
    ['recurring', '', 6000000, 2034158.333333333, 6],
    ['all', 'fun', 0, 124158.333333333, 2],
    ['all', '  RENT ', 0, 2000000, 1],
    ['all', 'zzz', 0, 0, 0],
    ['all', '   ', 6500000, 2231158.333333333, 10], // whitespace-only = no search
    ['all', 'lunch', 0, 45000, 1],
    ['all', 'LuNcH', 0, 45000, 1],
    ['all', 'lun ch', 0, 0, 0], // one substring, not split into words
    ['all', 'ood', 0, 107000, 5], // tag "Food": E5, S4 ×3, E4
    ['all', 'bonus', 500000, 0, 1],
    ['all', 'sal', 6500000, 0, 2],
    ['recurring', 'fun', 0, 49900 / 12, 1],
    ['nonRecurring', 'fun', 0, 120000, 1],
  ])('view %s, search %j → income %d, spending %d, rows %d', (view, search, income, spending, rows) => {
    const x = dateCard(ix, 'M:2026-12-01', view, search);
    expectMoney(x.income, income);
    expectMoney(x.spending, spending);
    expect(x.rowCount).toBe(rows);
    const y = tagCard(ix, 'M:2026-12-01', view, search);
    expectMoney(y.income, income);
    expectMoney(y.spending, spending);
    expect(y.rowCount).toBe(rows);
  });

  it('search "zzz": card has no rows; the period is omitted from summaries', () => {
    const x = dateCard(ix, 'M:2026-12-01', 'all', 'zzz');
    expect(x.repeating).toBeNull();
    expect(x.days).toEqual([]);
    expect(historySummaries(ix, 'M', q('date', 'all', 'zzz'), TODAY)).toEqual([]);
  });

  it('nonRecurring: no Repeating group; recurring: no entry rows', () => {
    expect(dateCard(ix, 'M:2026-12-01', 'nonRecurring').repeating).toBeNull();
    const rec = dateCard(ix, 'M:2026-12-01', 'recurring');
    expect(rowsOf(rec).every((r) => r.type !== 'entry')).toBe(true);
    expect(rec.repeating?.count).toBe(1);
  });
});

describe('Fixture A, M view, December, Group by Tag (§16.5)', () => {
  const ix = buildIndex(fixtureA());
  const card = tagCard(ix, 'M:2026-12-01');
  const spending = 2000000 + 49900 / 12 + 30000 + 197000;

  it('groups in order with percentages of the totals shown', () => {
    expect(card.tags.map((g) => [g.tagId, g.kind])).toEqual([
      ['salary', 'income'], ['home', 'expense'], ['fun', 'expense'], ['food', 'expense'],
    ]);
    const [salary, home, fun, food] = card.tags;
    expect(salary?.total).toBe(6500000);
    expectMoney(salary?.percent ?? NaN, 100);
    expect(home?.total).toBe(2000000);
    expectMoney(home?.percent ?? NaN, 2000000 / spending * 100); // 89.639537
    expectMoney(fun?.total ?? NaN, 120000 + 49900 / 12);
    expectMoney(fun?.percent ?? NaN, (120000 + 49900 / 12) / spending * 100); // 5.564748
    expect(food?.total).toBe(107000);
    expectMoney(food?.percent ?? NaN, 107000 / spending * 100); // 4.795715
  });

  it('rows within a group: share rows first, then dated rows newest first', () => {
    const keys = (id: string) => card.tags.find((g) => g.tagId === id)?.rows.map((r) => r.key);
    expect(keys('fun')).toEqual(['s:S3', 'e:E6']);
    expect(keys('food')).toEqual(['e:E5', 'o:S4:2026-12-21', 'o:S4:2026-12-14', 'o:S4:2026-12-07', 'e:E4']);
    expect(keys('salary')).toEqual(['e:E7', 'o:S1:2026-12-01']);
    expect(keys('home')).toEqual(['o:S2:2026-12-05']);
  });

  it('percentages follow the search (decisions #6)', () => {
    const x = tagCard(ix, 'M:2026-12-01', 'all', 'fun');
    expect(x.tags.map((g) => g.tagId)).toEqual(['fun']);
    expectMoney(x.tags[0]?.percent ?? NaN, 100);
    const nr = tagCard(ix, 'M:2026-12-01', 'nonRecurring');
    // nonRecurring December: Salary E7 500000; Fun E6 120000; Food E4+E5 77000 → of 197000.
    expect(nr.tags.map((g) => g.tagId)).toEqual(['salary', 'fun', 'food']);
    expectMoney(nr.tags[1]?.percent ?? NaN, 120000 / 197000 * 100);
    expectMoney(nr.tags[2]?.percent ?? NaN, 77000 / 197000 * 100);
  });
});

describe('Fixture A, other views (§16.5)', () => {
  const ix = buildIndex(fixtureA());

  it('D view 2026-12-23: Repeating holds S1, S2, S3 shares; S4 has ended', () => {
    const card = dateCard(ix, 'D:2026-12-23');
    expectMoney(card.income, 6000000 * 12 / 365); // 197260.273973
    expectMoney(card.spending, 2000000 * 12 / 365 + 49900 / 365 + 32000); // 97890.136986
    expect(card.rowCount).toBe(4);
    expect(card.repeating?.count).toBe(3);
    expect(card.repeating?.rows.map((r) => r.key)).toEqual(['s:S1', 's:S2', 's:S3']);
    expectMoney(card.repeating?.income ?? NaN, 6000000 * 12 / 365);
    expectMoney(card.repeating?.spending ?? NaN, 2000000 * 12 / 365 + 49900 / 365); // 65890.136986
    expect(card.repeating?.rows[0]).toMatchObject({ seriesAmount: 6000000, frequency: 'monthly', kind: 'income' });
    expect(card.days.map((x) => [x.date, x.rows.map((r) => r.key)])).toEqual([['2026-12-23', ['e:E5']]]);
  });

  it('Y view 2026: no Repeating group, 17 rows, every occurrence its own row', () => {
    const card = dateCard(ix, 'Y:2026-01-01');
    expect(card.repeating).toBeNull();
    expect(card.rowCount).toBe(17);
    expect(card.income).toBe(18500000);
    expect(card.spending).toBe(6534900);
    const keys = rowsOf(card).map((r) => r.key).sort();
    expect(keys).toEqual([
      'e:E1', 'e:E2', 'e:E3', 'e:E4', 'e:E5', 'e:E6', 'e:E7',
      'o:S1:2026-10-01', 'o:S1:2026-11-01', 'o:S1:2026-12-01',
      'o:S2:2026-10-05', 'o:S2:2026-11-05', 'o:S2:2026-12-05',
      'o:S3:2026-11-15',
      'o:S4:2026-12-07', 'o:S4:2026-12-14', 'o:S4:2026-12-21',
    ]);
    expect(rowsOf(card).find((r) => r.key === 'o:S3:2026-11-15')?.amount).toBe(49900);
  });

  it('3M view Q4: S3 is a share (47 of 92 days), the rest occurrences', () => {
    const card = dateCard(ix, '3M:2026-10-01');
    expect(card.repeating?.rows.map((r) => r.key)).toEqual(['s:S3']);
    expectMoney(card.repeating?.spending ?? NaN, 12475 * 47 / 92);
    expect(card.rowCount).toBe(17);
  });

  it('W view of 12-21: S4 occurrence on 12-21, E6 is outside the week', () => {
    const card = dateCard(ix, 'W:2026-12-21');
    expect(rowsOf(card).map((r) => r.key).sort()).toEqual(['e:E5', 'o:S4:2026-12-21', 's:S1', 's:S2', 's:S3']);
  });

  it('a period with nothing in it', () => {
    const card = dateCard(ix, 'M:2026-09-01');
    expect(card.rowCount).toBe(0);
    expect(card.income).toBe(0);
    expect(card.spending).toBe(0);
    expect(card.repeating).toBeNull();
    expect(card.days).toEqual([]);
    expect(tagCard(ix, 'M:2026-09-01').tags).toEqual([]);
  });
});

describe('twelve rows (§16.5)', () => {
  const ix = buildIndex(mkDataset([mkTag('t', 'Rent', 'expense', 0)], [],
    [mkSeries('m', 'expense', 't', 200000, 'monthly', '2026-01-31')]));
  it('Y view: twelve occurrence rows on the clamped dates', () => {
    const card = dateCard(ix, 'Y:2026-01-01');
    expect(card.rowCount).toBe(12);
    expect(card.spending).toBe(2400000);
    expect(card.days.map((x) => x.date)).toEqual([
      '2026-12-31', '2026-11-30', '2026-10-31', '2026-09-30', '2026-08-31', '2026-07-31',
      '2026-06-30', '2026-05-31', '2026-04-30', '2026-03-31', '2026-02-28', '2026-01-31',
    ]);
    expect(rowsOf(card).every((r) => r.type === 'occurrence' && r.amount === 200000)).toBe(true);
    expect(tagCard(ix, 'Y:2026-01-01').tags[0]?.rows).toHaveLength(12);
  });
  it('M view February: one row dated 02-28', () => {
    const card = dateCard(ix, 'M:2026-02-01');
    expect(card.days.map((x) => [x.date, x.rows.map((r) => r.key)])).toEqual([['2026-02-28', ['o:m:2026-02-28']]]);
  });
  it('D view 02-28: one share row in Repeating, no day rows', () => {
    const card = dateCard(ix, 'D:2026-02-28');
    expect(card.days).toEqual([]);
    expect(card.repeating?.count).toBe(1);
    expectMoney(card.repeating?.rows[0]?.amount ?? NaN, 200000 * 12 / 365); // 6575.342466
  });
  it('D view before the start: nothing', () => {
    expect(dateCard(ix, 'D:2026-01-30').rowCount).toBe(0);
  });
});

describe('historySummaries range', () => {
  it('Fixture A, M: Dec, Nov, Oct', () => {
    const ix = buildIndex(fixtureA());
    const s = historySummaries(ix, 'M', q('date'), TODAY);
    expect(s.map((x) => [x.period.key, x.rowCount])).toEqual([
      ['M:2026-12-01', 10],
      ['M:2026-11-01', 5], // S1, S2 occurrences, S3 share, E2, E3
      ['M:2026-10-01', 3], // S1, S2 occurrences, E1 (S3 not yet active)
    ]);
  });
  it('a later future-dated one-off extends the range; future periods hold repeating items', () => {
    const ds = fixtureA();
    const ix = buildIndex(mkDataset(ds.tags,
      [...ds.entries, mkEntry('F', 'expense', 'food', 1000, '2027-02-10')], ds.series));
    const s = historySummaries(ix, 'M', q('date'), TODAY);
    expect(s.map((x) => x.period.key)).toEqual(['M:2027-02-01', 'M:2027-01-01', 'M:2026-12-01', 'M:2026-11-01', 'M:2026-10-01']);
    expect(s[1]?.rowCount).toBe(3); // S1, S2 occurrences and the S3 share
    expectMoney(s[1]?.spending ?? NaN, 2000000 + 49900 / 12);
  });
  it('repeating items alone do not extend History past the current period', () => {
    const ix = buildIndex(fixtureA());
    expect(historySummaries(ix, 'M', q('date'), d('2026-11-10')).map((x) => x.period.key))
      // newest = later of the current period (Nov) and the latest one-off (E6, Dec)
      .toEqual(['M:2026-12-01', 'M:2026-11-01', 'M:2026-10-01']);
    expect(historySummaries(ix, 'Y', q('date'), TODAY).map((x) => x.period.key)).toEqual(['Y:2026-01-01']);
  });
  it('D view runs from the latest one-off back to the first record', () => {
    const s = historySummaries(buildIndex(fixtureA()), 'D', q('date'), TODAY);
    // Every day from 10-01 has the S1 share; newest is E6's day 12-30. 31 + 30 + 30 = 91 days.
    expect(s).toHaveLength(91);
    expect(s[0]?.period.key).toBe('D:2026-12-30');
    expect(s[90]?.period.key).toBe('D:2026-10-01');
  });
  it('search narrows the list', () => {
    const s = historySummaries(buildIndex(fixtureA()), 'M', q('tag', 'all', 'streaming'), TODAY);
    expect(s.map((x) => x.period.key)).toEqual(['M:2026-12-01', 'M:2026-11-01']);
    expect(s.every((x) => x.rowCount === 1)).toBe(true);
  });
  it('empty when there is no data', () => {
    expect(historySummaries(buildIndex(mkDataset(A_TAGS)), 'M', q('date'), TODAY)).toEqual([]);
  });
});

describe('ordering rules (§11.2)', () => {
  const tags = [
    mkTag('tb', 'Bravo', 'expense', 0), mkTag('ta', 'Alpha', 'expense', 1),
    mkTag('tz', 'Zulu', 'expense', 1), mkTag('ti', 'Income', 'income', 5),
  ];
  const ix = buildIndex(mkDataset(tags, [
    mkEntry('e2', 'expense', 'ta', 300, '2026-12-10', { createdAt: 5 }),
    mkEntry('e1', 'expense', 'ta', 300, '2026-12-10', { createdAt: 5 }),
    mkEntry('e3', 'expense', 'tb', 100, '2026-12-10', { createdAt: 9 }),
    mkEntry('e4', 'income', 'ti', 1, '2026-12-10', { createdAt: 1 }),
  ], [
    mkSeries('sB', 'expense', 'tz', 100, 'monthly', '2026-11-10'),
    mkSeries('sA', 'expense', 'tz', 100, 'monthly', '2026-11-10'),
    mkSeries('sC', 'expense', 'tb', 500, 'monthly', '2026-11-10'),
    mkSeries('yB', 'expense', 'tz', 1200, 'yearly', '2026-01-01'),
    mkSeries('yA', 'expense', 'tb', 1200, 'yearly', '2026-01-01'),
    mkSeries('yI', 'income', 'ti', 12, 'yearly', '2026-01-01'),
  ]));

  it('rows within a day: entries by createdAt desc then id; then occurrences by amount desc then series id', () => {
    const card = dateCard(ix, 'M:2026-12-01');
    expect(card.days.map((x) => x.rows.map((r) => r.key))).toEqual([
      ['e:e3', 'e:e1', 'e:e2', 'e:e4', 'o:sC:2026-12-10', 'o:sA:2026-12-10', 'o:sB:2026-12-10'],
    ]);
  });

  it('Repeating rows: income first, then by amount desc then series id', () => {
    const card = dateCard(ix, 'M:2026-12-01');
    expect(card.repeating?.rows.map((r) => r.key)).toEqual(['s:yI', 's:yA', 's:yB']);
  });

  it('tag groups: income first, then by total desc, ties by tag order (order, then id)', () => {
    // Dec totals: tb = e3 100 + sC 500 + yA 100 = 700; ta = 600; tz = sA 100 + sB 100 + yB 100 = 300.
    const card = tagCard(ix, 'M:2026-12-01');
    expect(card.tags.map((g) => g.tagId)).toEqual(['ti', 'tb', 'ta', 'tz']);
    // Remove e3 and sC: tb = 100, ta = 600, tz = 300 → ta, tz, tb.
    const ix2 = buildIndex(mkDataset(tags, ix.dataset.entries.filter((e) => e.id !== 'e3'),
      ix.dataset.series.filter((s) => s.id !== 'sC')));
    expect(tagCard(ix2, 'M:2026-12-01').tags.map((g) => g.tagId)).toEqual(['ti', 'ta', 'tz', 'tb']);
    // Equal totals: ta (order 1, id 'ta') before tz (order 1, id 'tz'); tb (order 0) before both.
    const tie = buildIndex(mkDataset(tags, [
      mkEntry('x1', 'expense', 'tz', 50, '2026-12-01'),
      mkEntry('x2', 'expense', 'ta', 50, '2026-12-01'),
      mkEntry('x3', 'expense', 'tb', 50, '2026-12-01'),
    ]));
    expect(tagCard(tie, 'M:2026-12-01').tags.map((g) => g.tagId)).toEqual(['tb', 'ta', 'tz']);
  });

  it('rows within a tag group: shares first, then dated rows newest first, day order inside a date', () => {
    const ix3 = buildIndex(mkDataset(tags, [
      ...ix.dataset.entries,
      mkEntry('late', 'expense', 'tb', 1, '2026-12-20', { createdAt: 1 }),
    ], ix.dataset.series));
    const g = tagCard(ix3, 'M:2026-12-01').tags.find((x) => x.tagId === 'tb');
    expect(g?.rows.map((r) => r.key)).toEqual(['s:yA', 'e:late', 'e:e3', 'o:sC:2026-12-10']);
  });
});

describe('search (decisions #6)', () => {
  it('matches the CURRENT tag name, and series memos', () => {
    const ds = fixtureA();
    const renamed = mkDataset(ds.tags.map((t) => (t.id === 'fun' ? { ...t, name: 'Leisure', updatedAt: 99 } : t)),
      ds.entries, ds.series);
    const ix = buildIndex(renamed);
    expect(dateCard(ix, 'M:2026-12-01', 'all', 'fun').rowCount).toBe(0);
    expect(dateCard(ix, 'M:2026-12-01', 'all', 'leis').rowCount).toBe(2);
    expect(dateCard(ix, 'M:2026-12-01', 'all', 'stream').rowCount).toBe(1);
  });
  it('rows of a soft-deleted or archived tag are still shown and searchable', () => {
    const ix = buildIndex(mkDataset(
      [mkTag('g', 'Ghost', 'expense', 0, { deletedAt: 3, updatedAt: 3 }), mkTag('a', 'Attic', 'expense', 1, { archivedAt: 2 })],
      [mkEntry('e', 'expense', 'g', 100, '2026-12-01'), mkEntry('f', 'expense', 'a', 200, '2026-12-02')],
    ));
    expect(dateCard(ix, 'M:2026-12-01').rowCount).toBe(2);
    expect(dateCard(ix, 'M:2026-12-01', 'all', 'ghost').spending).toBe(100);
    expect(dateCard(ix, 'M:2026-12-01', 'all', 'attic').spending).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Invariants of §11.3 plus the ordering rules, checked generically.
// ---------------------------------------------------------------------------

function tagRank(ix: DatasetIndex, id: string, kind: 'expense' | 'income'): [number, string] {
  const t = tagOf(ix, id, kind);
  return [t.order, t.id];
}
const cmpTag = (a: [number, string], b: [number, string]): number =>
  a[0] !== b[0] ? a[0] - b[0] : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;

function dayOrderOk(rows: readonly (EntryRow | OccurrenceRow)[]): boolean {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1] as EntryRow | OccurrenceRow;
    const b = rows[i] as EntryRow | OccurrenceRow;
    if (a.type === 'occurrence' && b.type === 'entry') return false;
    if (a.type === 'entry' && b.type === 'entry') {
      if (a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.entryId > b.entryId)) return false;
    }
    if (a.type === 'occurrence' && b.type === 'occurrence') {
      if (a.amount < b.amount || (a.amount === b.amount && a.seriesId > b.seriesId)) return false;
    }
  }
  return true;
}
function shareOrderOk(rows: readonly ShareRow[], incomeFirst: boolean): boolean {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1] as ShareRow;
    const b = rows[i] as ShareRow;
    if (incomeFirst && a.kind === 'expense' && b.kind === 'income') return false;
    if (incomeFirst && a.kind !== b.kind) continue;
    if (a.amount < b.amount || (a.amount === b.amount && a.seriesId > b.seriesId)) return false;
  }
  return true;
}

function checkCard(ix: DatasetIndex, p: Period, view: HistoryView, search: string): void {
  const label = `${p.key} ${view} ${JSON.stringify(search)}`;
  const byDate = historyCard(ix, p, q('date', view, search)) as HistoryDateCard;
  const byTag = historyCard(ix, p, q('tag', view, search)) as HistoryTagCard;
  const needle = search.trim().toLowerCase();
  for (const card of [byDate, byTag]) {
    const rows = rowsOf(card);
    // 1. totals = Σ rows
    expectMoney(card.income, rows.filter((r) => r.kind === 'income').reduce((s, r) => s + r.amount, 0), `${label} income`);
    expectMoney(card.spending, rows.filter((r) => r.kind === 'expense').reduce((s, r) => s + r.amount, 0), `${label} spending`);
    expect(card.rowCount, label).toBe(rows.length);
    expect(new Set(rows.map((r) => r.key)).size, `${label} unique keys`).toBe(rows.length);
    for (const r of rows) {
      expect(r.amount, label).toBeGreaterThan(0);
      if (view === 'nonRecurring') expect(r.type).toBe('entry');
      if (view === 'recurring') expect(r.type).not.toBe('entry');
      if (r.type === 'entry') {
        expect(r.key).toBe(`e:${r.entryId}`);
        expect(p.start <= r.date && r.date <= p.end).toBe(true);
      } else if (r.type === 'occurrence') {
        expect(r.key).toBe(`o:${r.seriesId}:${r.date}`);
        expect(contributionMode(r.frequency, p.type)).toBe('occurrence');
        expect(p.start <= r.date && r.date <= p.end).toBe(true);
      } else {
        expect(r.key).toBe(`s:${r.seriesId}`);
        expect(contributionMode(r.frequency, p.type)).toBe('share');
      }
      if (needle !== '') {
        const memo = (r.memo ?? '').toLowerCase();
        const name = tagOf(ix, r.tagId, r.kind).name.toLowerCase();
        expect(memo.includes(needle) || name.includes(needle), `${label} ${r.key} matches`).toBe(true);
      }
    }
  }
  // Date grouping structure and order
  if (byDate.repeating !== null) {
    const rr = byDate.repeating;
    expect(rr.count).toBe(rr.rows.length);
    expect(rr.count).toBeGreaterThanOrEqual(1);
    expectMoney(rr.income, rr.rows.filter((r) => r.kind === 'income').reduce((s, r) => s + r.amount, 0));
    expectMoney(rr.spending, rr.rows.filter((r) => r.kind === 'expense').reduce((s, r) => s + r.amount, 0));
    expect(rr.rows.every((r) => r.type === 'share')).toBe(true);
    expect(shareOrderOk(rr.rows, true), `${label} repeating order`).toBe(true);
  }
  for (let i = 0; i < byDate.days.length; i++) {
    const day = byDate.days[i];
    if (day === undefined) continue;
    expect(day.rows.length).toBeGreaterThan(0);
    if (i > 0) expect((byDate.days[i - 1]?.date ?? '') > day.date, `${label} days newest first`).toBe(true);
    for (const r of day.rows) {
      expect(r.date).toBe(day.date);
      expect(r.type).not.toBe('share');
    }
    expect(dayOrderOk(day.rows), `${label} day ${day.date} order`).toBe(true);
  }
  // Tag grouping structure and order
  let seenExpense = false;
  for (let i = 0; i < byTag.tags.length; i++) {
    const g = byTag.tags[i];
    if (g === undefined) continue;
    if (g.kind === 'expense') seenExpense = true;
    else expect(seenExpense, `${label} income groups first`).toBe(false);
    expect(g.rows.every((r) => r.tagId === g.tagId && r.kind === g.kind)).toBe(true);
    expectMoney(g.total, g.rows.reduce((s, r) => s + r.amount, 0));
    const denom = g.kind === 'income' ? byTag.income : byTag.spending;
    expectMoney(g.percent, denom === 0 ? 0 : (g.total / denom) * 100);
    const prev = byTag.tags[i - 1];
    if (prev !== undefined && prev.kind === g.kind) {
      const ok = prev.total > g.total + 1e-9
        || (Math.abs(prev.total - g.total) <= 1e-9 && cmpTag(tagRank(ix, prev.tagId, prev.kind), tagRank(ix, g.tagId, g.kind)) < 0);
      expect(ok, `${label} group order ${prev.tagId} before ${g.tagId}`).toBe(true);
    }
    const shares = g.rows.filter((r): r is ShareRow => r.type === 'share');
    const dated = g.rows.filter((r): r is EntryRow | OccurrenceRow => r.type !== 'share');
    expect(g.rows.slice(0, shares.length).every((r) => r.type === 'share'), `${label} shares first`).toBe(true);
    expect(shareOrderOk(shares, false)).toBe(true);
    for (let j = 1; j < dated.length; j++) {
      const a = dated[j - 1] as EntryRow | OccurrenceRow;
      const b = dated[j] as EntryRow | OccurrenceRow;
      expect(a.date >= b.date).toBe(true);
    }
    const byDay = new Map<string, (EntryRow | OccurrenceRow)[]>();
    for (const r of dated) byDay.set(r.date, [...(byDay.get(r.date) ?? []), r]);
    for (const rs of byDay.values()) expect(dayOrderOk(rs), `${label} tag group day order`).toBe(true);
  }
  // 7. percents sum to 100
  for (const kind of ['income', 'expense'] as const) {
    const total = kind === 'income' ? byTag.income : byTag.spending;
    if (total > 0) {
      expectMoney(byTag.tags.filter((g) => g.kind === kind).reduce((s, g) => s + g.percent, 0), 100);
    }
  }
  // 5. both groupings agree
  expectMoney(byDate.income, byTag.income);
  expectMoney(byDate.spending, byTag.spending);
  expect(byDate.rowCount).toBe(byTag.rowCount);
  expect(rowsOf(byDate).map((r) => r.key).sort()).toEqual(rowsOf(byTag).map((r) => r.key).sort());
}

function checkAll(
  ix: DatasetIndex, t: PeriodType, today: string, periods: readonly Period[], checkSummaries = true,
): void {
  const searches = ['', 'fun', 'LUNCH', 'o', 'zzz', ' rent '];
  for (const p of periods) {
    const fig = figuresForPeriod(ix, p);
    for (const search of searches) {
      for (const view of ['all', 'nonRecurring', 'recurring'] as const) checkCard(ix, p, view, search);
      const all = historyCard(ix, p, q('date', 'all', search));
      const nr = historyCard(ix, p, q('date', 'nonRecurring', search));
      const rec = historyCard(ix, p, q('date', 'recurring', search));
      // 4. all = nonRecurring + recurring
      expectMoney(all.income, nr.income + rec.income);
      expectMoney(all.spending, nr.spending + rec.spending);
      expect(all.rowCount).toBe(nr.rowCount + rec.rowCount);
      if (search === '') {
        // 2. History and Insights always agree
        expectMoney(all.income, fig.income, `${p.key} income = figures`);
        expectMoney(all.spending, fig.spending, `${p.key} spending = figures`);
        // 3. nonRecurring spending = variableSpending exactly
        expect(nr.spending).toBe(fig.variableSpending);
      }
    }
  }
  // 6. summaries equal the cards; a period is listed iff rowCount >= 1
  if (!checkSummaries) return;
  for (const grouping of ['date', 'tag'] as const) {
    for (const view of ['all', 'nonRecurring', 'recurring'] as const) {
      for (const search of ['', 'lunch', 'zzz']) {
        const sums = historySummaries(ix, t, q(grouping, view, search), d(today));
        const listed = new Map(sums.map((s) => [s.period.key, s]));
        for (let i = 1; i < sums.length; i++) {
          expect((sums[i - 1]?.period.start ?? '') > (sums[i]?.period.start ?? ''), 'newest first').toBe(true);
        }
        const newest = ix.latestEntryDate === null ? d(today) : maxDate(d(today), ix.latestEntryDate);
        const range = ix.earliestDate === null ? [] : periodsBetween(t, ix.earliestDate, newest);
        for (const p of range) {
          const card = historyCard(ix, p, q(grouping, view, search));
          const s = listed.get(p.key);
          if (card.rowCount >= 1) {
            expect(s, `${p.key} listed`).toBeDefined();
            expectMoney(s?.income ?? NaN, card.income);
            expectMoney(s?.spending ?? NaN, card.spending);
            expect(s?.rowCount).toBe(card.rowCount);
            expect(s?.rowCount).toBeGreaterThanOrEqual(1);
          } else {
            expect(s, `${p.key} omitted`).toBeUndefined();
          }
        }
        expect(sums.length).toBe(range.filter((p) => historyCard(ix, p, q(grouping, view, search)).rowCount >= 1).length);
      }
    }
  }
}

describe('§11.3 invariants on Fixture A, every period type', () => {
  const ix = buildIndex(fixtureA());
  for (const t of PERIOD_TYPES) {
    it(`${t}`, () => {
      const periods = periodsBetween(t, d('2026-09-25'), d('2027-01-20'));
      checkAll(ix, t, '2026-12-23', t === 'D' ? periods.filter((_, i) => i % 3 === 0) : periods);
    });
  }
});

describe('§11.3 invariants on a seeded random dataset', () => {
  const ix = buildIndex(randomDataset(20261223, 220, 12));
  for (const t of PERIOD_TYPES) {
    it(`${t}`, () => {
      const all = periodsBetween(t, d('2025-05-25'), d('2027-04-05'));
      // sample at most ~25 periods to keep the run short
      const step = Math.max(1, Math.floor(all.length / 25));
      checkAll(ix, t, '2026-12-23', all.filter((_, i) => i % step === 0), t !== 'D');
    });
  }
});

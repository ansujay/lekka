import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { localDateTimeInZone } from '../dates';
import type { LocalDate } from '../types';
import { istFirst, londonCsv, nudgetFile } from '../test-support/nudget';
import { bestMidnightOffset, detectSeries, zoneReader } from './detect';
import { parseNudgetFile } from './parse';
import { planNudgetImport } from './review';

const IST = 'Asia/Kolkata';

function detect(kind: 'expense' | 'income', rows: readonly (readonly [string, string, string, string])[], tz = IST) {
  return detectSeries(parseNudgetFile(nudgetFile(kind, rows)).rows, tz);
}

const broadband = (y: number, m: number) => [istFirst(y, m), '2000', 'Home  ', 'Broadband'] as const;
const newestApril = ['2026-04-10 06:00:00 +0000', '50', 'Food ', ''] as const;
const newestMarch = ['2026-03-10 06:00:00 +0000', '50', 'Food ', ''] as const;

describe('detectSeries: docs/core-api.md §16.8 (Asia/Kolkata)', () => {
  it('a row at 19:00 UTC is a one-off on the next local day (00:30 IST), not a candidate', () => {
    const d = detect('expense', [['2026-03-14 19:00:00 +0000', '90', 'Food ', '']]);
    expect(d.series).toEqual([]);
    expect(d.oneOffs.map((o) => [o.date, o.flag])).toEqual([['2026-03-15', undefined]]);
  });

  it('18:30:00 +0000 rows are IST midnight on the 1st: one open-ended monthly series when they reach the newest month', () => {
    const d = detect('expense', [broadband(2026, 1), broadband(2026, 2), broadband(2026, 3), newestMarch]);
    expect(istFirst(2026, 1)).toBe('2025-12-31 18:30:00 +0000');
    expect(d.series).toHaveLength(1);
    expect(d.series[0]).toMatchObject({
      kind: 'expense',
      tagKey: 'home',
      memo: 'Broadband',
      monthlyAmountMinor: 200000,
      startDate: '2026-01-01',
      lastMonth: '2026-03-01',
      lane: 0,
      spread: false,
    });
    expect(d.series[0]?.endDate).toBeUndefined();
    expect(d.newestMonth).toBe('2026-03-01');
  });

  it('the same rows when the newest month is April end on the last day of March', () => {
    const d = detect('expense', [broadband(2026, 1), broadband(2026, 2), broadband(2026, 3), newestApril]);
    expect(d.series[0]?.endDate).toBe('2026-03-31');
  });

  it('spread rows grouped by the amount rounded to the paisa, whatever the precision (decisions #7)', () => {
    const long = '41.583378904109589041095890410958904109';
    const d = detect('expense', [
      [istFirst(2026, 1), long, 'Fun \uFE0F', 'Streaming'],
      [istFirst(2026, 2), '41.58337890410958904', 'Fun\uFE0F ', 'Streaming'],
      [istFirst(2026, 3), long, 'Fun ', 'Streaming'],
    ]);
    expect(d.series).toHaveLength(1);
    expect(d.series[0]).toMatchObject({ monthlyAmountMinor: 4158, spread: true, spreadAmountText: long });
    expect(d.series[0]?.rows).toHaveLength(3);
  });

  it('a gap splits a series; a lone month in the newest month is a flagged one-off', () => {
    const row = (m: number) => [istFirst(2026, m), '500', 'Fitness ', 'Gym'] as const;
    const d = detect('expense', [row(1), row(2), row(4)]);
    expect(d.series.map((s) => [s.startDate, s.endDate])).toEqual([['2026-01-01', '2026-02-28']]);
    expect(d.oneOffs.map((o) => [o.date, o.flag])).toEqual([['2026-04-01', 'singleInNewestMonth']]);
  });

  it('two identical rows in each of two months make two parallel series (lanes 0 and 1)', () => {
    const row = (m: number) => [istFirst(2026, m), '1200', 'Education ', 'Tuition'] as const;
    const d = detect('expense', [row(1), row(1), row(2), row(2)]);
    expect(d.series.map((s) => [s.lane, s.startDate, s.rows.length])).toEqual([
      [0, '2026-01-01', 2],
      [1, '2026-01-01', 2],
    ]);
  });

  it('a lane with extra rows in some months only: the parallel lane follows its own months', () => {
    const row = (m: number) => [istFirst(2026, m), '100', 'Kids ', 'Club'] as const;
    // Jan ×2, Feb ×2, Mar ×1, Apr ×2 → lane 0 Jan–Apr; lane 1 Jan–Feb, plus Apr alone (newest month).
    const d = detect('expense', [row(1), row(1), row(2), row(2), row(3), row(4), row(4)]);
    expect(d.series.map((s) => [s.lane, s.startDate, s.endDate])).toEqual([
      [0, '2026-01-01', undefined],
      [1, '2026-01-01', '2026-02-28'],
    ]);
    expect(d.oneOffs.map((o) => [o.date, o.flag])).toEqual([['2026-04-01', 'singleInNewestMonth']]);
  });

  it('"Fun \\uFE0F" and "Fun" are the same tag', () => {
    const plan = planNudgetImport(
      [nudgetFile('expense', [['2026-01-05 10:00:00 +0000', '5', 'Fun \uFE0F', ''], ['2026-01-06 10:00:00 +0000', '5', 'Fun', '']])],
      { tz: IST, existingTags: [] },
    );
    expect(plan.tags.map((t) => [t.name, t.uses])).toEqual([['Fun', 2]]);
    expect(new Set(plan.entries.map((e) => e.tagId)).size).toBe(1);
  });
});

describe('detectSeries: other rules', () => {
  it('an amount change ends one series and starts another', () => {
    const row = (m: number, a: string) => [istFirst(2026, m), a, 'Utilities ', 'Power'] as const;
    const d = detect('expense', [row(1, '800'), row(2, '800'), row(3, '950'), row(4, '950')]);
    expect(d.series.map((s) => [s.monthlyAmountMinor, s.startDate, s.endDate])).toEqual([
      [80000, '2026-01-01', '2026-02-28'],
      [95000, '2026-03-01', undefined],
    ]);
  });

  it('groups by memo: same tag and amount with different memos are different series', () => {
    const d = detect('expense', [
      [istFirst(2026, 1), '100', 'Home ', 'A'],
      [istFirst(2026, 2), '100', 'Home ', 'A'],
      [istFirst(2026, 1), '100', 'Home ', 'B'],
      [istFirst(2026, 2), '100', 'Home ', 'B'],
      [istFirst(2026, 1), '100', 'Home ', ''],
      [istFirst(2026, 2), '100', 'Home ', ''],
    ]);
    expect(d.series.map((s) => s.memo ?? null).sort()).toEqual(['A', 'B', null].sort());
  });

  it('groups tags case-insensitively', () => {
    const d = detect('expense', [
      [istFirst(2026, 1), '100', 'Home ', 'Rent'],
      [istFirst(2026, 2), '100', 'home', 'Rent'],
    ]);
    expect(d.series).toHaveLength(1);
  });

  it('a lone midnight-on-the-1st row before the newest month is a plain one-off', () => {
    const d = detect('expense', [[istFirst(2026, 1), '5000', 'Gift ', 'Donation'], newestApril]);
    expect(d.series).toEqual([]);
    expect(d.oneOffs.find((o) => o.row.memo === 'Donation')).toEqual(
      expect.objectContaining({ date: '2026-01-01' }),
    );
    expect(d.oneOffs.find((o) => o.row.memo === 'Donation')?.flag).toBeUndefined();
  });

  it('midnight on another day is a one-off flagged midnightNotFirst', () => {
    const d = detect('expense', [['2026-02-13 18:30:00 +0000', '650', 'Food ', 'Dinner'], ['2026-03-13 18:30:00 +0000', '650', 'Food ', 'Dinner']]);
    expect(d.series).toEqual([]);
    expect(d.oneOffs.map((o) => [o.date, o.flag])).toEqual([
      ['2026-02-14', 'midnightNotFirst'],
      ['2026-03-14', 'midnightNotFirst'],
    ]);
  });

  it('a one-off with more than two decimals is flagged fractionalAmount', () => {
    const d = detect('expense', [['2026-02-11 11:11:11 +0000', '123.456', 'Transport ', 'Toll']]);
    expect(d.oneOffs[0]).toMatchObject({ flag: 'fractionalAmount' });
    expect(d.oneOffs[0]?.row.amountMinor).toBe(12346);
  });

  it('one second past midnight is not a candidate', () => {
    const d = detect('expense', [
      ['2025-12-31 18:30:01 +0000', '100', 'Home ', 'X'],
      ['2026-01-31 18:30:01 +0000', '100', 'Home ', 'X'],
    ]);
    expect(d.series).toEqual([]);
  });

  it('a series can span a year boundary', () => {
    const row = (y: number, m: number) => [istFirst(y, m), '100', 'Home ', 'X'] as const;
    const d = detect('expense', [row(2025, 11), row(2025, 12), row(2026, 1)]);
    expect(d.series.map((s) => [s.startDate, s.lastMonth])).toEqual([['2025-11-01', '2026-01-01']]);
  });

  it('kinds are never mixed', () => {
    const rows = [
      ...parseNudgetFile(nudgetFile('expense', [broadband(2026, 1), broadband(2026, 2)])).rows,
      ...parseNudgetFile(nudgetFile('income', [broadband(2026, 1), broadband(2026, 2)])).rows,
    ];
    const d = detectSeries(rows, IST);
    expect(d.series.map((s) => s.kind).sort()).toEqual(['expense', 'income']);
  });

  it('reports the date range and the newest month across all rows', () => {
    const d = detect('expense', [broadband(2026, 1), ['2026-03-31 20:00:00 +0000', '5', 'Food ', '']]);
    expect(d.firstDate).toBe('2026-01-01');
    expect(d.lastDate).toBe('2026-04-01');
    expect(d.newestMonth).toBe('2026-04-01');
  });

  it('no rows', () => {
    expect(detectSeries([], IST)).toEqual({
      local: [],
      oneOffs: [],
      series: [],
      newestMonth: null,
      referenceMonth: null,
      newestSeriesMonth: null,
      candidateRows: 0,
      firstDate: null,
      lastDate: null,
    });
  });

  it('throws RangeError for an unknown time zone (a caller bug)', () => {
    expect(() => detect('expense', [broadband(2026, 1)], 'Not/AZone')).toThrow(RangeError);
  });
});

describe('detectSeries: time zones with DST (Europe/London fixture)', () => {
  const rows = parseNudgetFile(londonCsv).rows;

  it('finds the rent series across both DST changes (23:00 UTC in BST, 00:00 UTC in GMT)', () => {
    const d = detectSeries(rows, 'Europe/London');
    expect(d.series).toHaveLength(1);
    expect(d.series[0]).toMatchObject({ memo: 'Rent', startDate: '2025-09-01', lastMonth: '2026-04-01', monthlyAmountMinor: 120000 });
    expect(d.series[0]?.endDate).toBeUndefined();
    expect(d.series[0]?.rows).toHaveLength(8);
  });

  it('dates one-offs by London wall-clock time', () => {
    const d = detectSeries(rows, 'Europe/London');
    const coffee = d.oneOffs.filter((o) => o.row.memo === 'Coffee').map((o) => [o.row.amountMinor, o.date]);
    expect(coffee).toEqual([
      [1500, '2026-04-01'], // 23:30 UTC on 31 Mar = 00:30 BST
      [1200, '2026-03-31'], // 22:59:59 UTC = 23:59:59 BST
    ]);
  });

  it('read in the wrong zone, the same rows are not at midnight and stay one-offs (nothing is hard-coded to a zone)', () => {
    const d = detectSeries(rows, 'Asia/Kolkata');
    expect(d.series).toEqual([]);
    expect(d.oneOffs).toHaveLength(rows.length);
  });
});

describe('zoneReader (cached local conversion) agrees with localDateTimeInZone', () => {
  const zones = [
    'Asia/Kolkata',
    'Europe/London',
    'America/New_York',
    'America/Santiago', // DST changes at local midnight
    'Australia/Lord_Howe', // 30-minute DST
    'Asia/Kathmandu', // +05:45
    'Pacific/Apia', // skipped a whole day in 2011
    'UTC',
  ];
  const instantArb = fc.integer({ min: Date.UTC(2005, 0, 1) / 1000, max: Date.UTC(2030, 0, 1) / 1000 }).map((s) => s * 1000);

  it('on random instants, read in batches that share days', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...zones), fc.array(instantArb, { minLength: 1, maxLength: 30 }), (tz, instants) => {
        const read = zoneReader(tz);
        // Neighbours within the same days as the random instants, to exercise the cache.
        for (const t of instants.flatMap((x) => [x, x + 3_600_000, x - 7_200_000])) {
          const l = localDateTimeInZone(t, tz);
          expect(read(t)).toEqual({ date: l.date, midnight: l.hour === 0 && l.minute === 0 && l.second === 0 });
        }
      }),
      { numRuns: 300 },
    );
  });

  it('around every hour of known DST-change days', () => {
    const days: [string, number][] = [
      ['Europe/London', Date.UTC(2026, 2, 29)],
      ['Europe/London', Date.UTC(2026, 9, 25)],
      ['America/Santiago', Date.UTC(2025, 8, 7)],
      ['America/Santiago', Date.UTC(2025, 3, 6)],
      ['Australia/Lord_Howe', Date.UTC(2025, 9, 4)],
      ['Pacific/Apia', Date.UTC(2011, 11, 29)],
    ];
    for (const [tz, day] of days) {
      const read = zoneReader(tz);
      for (let t = day - 86_400_000; t < day + 2 * 86_400_000; t += 15 * 60_000) {
        const l = localDateTimeInZone(t, tz);
        expect(read(t), `${tz} ${new Date(t).toISOString()}`).toEqual({
          date: l.date,
          midnight: l.hour === 0 && l.minute === 0 && l.second === 0,
        });
      }
    }
  });
});

describe('detectSeries: the reference month for "still active"', () => {
  const rows = [broadband(2026, 1), broadband(2026, 2), broadband(2026, 3), newestMarch] as const;
  const future = ['2026-05-20 06:00:00 +0000', '9000', 'Travel ', 'Flights, booked ahead'] as const;

  it('a future-dated one-off makes every series look ended unless today is given', () => {
    const d = detect('expense', [...rows, future]);
    expect(d.newestMonth).toBe('2026-05-01');
    expect(d.referenceMonth).toBe('2026-05-01');
    expect(d.newestSeriesMonth).toBe('2026-03-01');
    expect(d.series[0]?.endDate).toBe('2026-03-31');
  });

  it('with today, rows after its month are ignored for the end-date rule', () => {
    const d = detectSeries(parseNudgetFile(nudgetFile('expense', [...rows, future])).rows, IST, '2026-03-18' as LocalDate);
    expect(d.newestMonth).toBe('2026-05-01');
    expect(d.referenceMonth).toBe('2026-03-01');
    expect(d.series[0]?.endDate).toBeUndefined();
    expect(d.candidateRows).toBe(3);
  });

  it('today later than the file changes nothing (an old export): the brief rule holds', () => {
    const d = detectSeries(parseNudgetFile(nudgetFile('expense', [broadband(2026, 1), broadband(2026, 2), newestApril])).rows, IST, '2026-09-01' as LocalDate);
    expect(d.referenceMonth).toBe('2026-04-01');
    expect(d.series[0]?.endDate).toBe('2026-02-28');
  });

  it('a lone candidate at or after the reference month is flagged', () => {
    const d = detectSeries(parseNudgetFile(nudgetFile('expense', [broadband(2026, 3), future])).rows, IST, '2026-03-18' as LocalDate);
    expect(d.oneOffs.find((o) => o.row.memo === 'Broadband')?.flag).toBe('singleInNewestMonth');
  });
});

describe('bestMidnightOffset: a check on the chosen zone', () => {
  it('finds +05:30 for rows stamped 18:30:00 +0000 on the last day of the month', () => {
    const p = parseNudgetFile(nudgetFile('expense', [broadband(2026, 1), broadband(2026, 2), broadband(2026, 3), newestMarch]));
    expect(bestMidnightOffset(p.rows)).toEqual({ offsetMinutes: 330, rows: 3 });
    // In the right zone the counts agree; in the wrong zone nothing is a candidate.
    expect(detectSeries(p.rows, IST).candidateRows).toBe(3);
    expect(detectSeries(p.rows, 'Europe/London').candidateRows).toBe(0);
  });

  it('a DST zone is not suspect: its rows split over two offsets, each fewer than the zone finds', () => {
    const p = parseNudgetFile(londonCsv);
    const best = bestMidnightOffset(p.rows);
    expect(best.rows).toBeLessThan(detectSeries(p.rows, 'Europe/London').candidateRows);
  });

  it('negative offsets, and nothing when no row can be a midnight on the 1st', () => {
    const west = parseNudgetFile(nudgetFile('expense', [['2026-02-01 05:00:00 +0000', '10', 'Home ', 'Rent']]));
    expect(bestMidnightOffset(west.rows)).toEqual({ offsetMinutes: -300, rows: 1 });
    const none = parseNudgetFile(nudgetFile('expense', [['2026-02-14 05:00:07 +0000', '10', 'Home ', 'Rent'], newestApril]));
    expect(bestMidnightOffset(none.rows)).toEqual({ offsetMinutes: 0, rows: 0 });
  });
});

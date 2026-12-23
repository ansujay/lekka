import { describe, expect, it } from 'vitest';
import { toLocalDate } from './dates';
import { spendingPortion } from './money';
import { periodContaining, periodFromKey } from './periods';
import {
  activeDays,
  contributionMode,
  countOccurrences,
  nextOccurrenceOnOrAfter,
  occurrencesBetween,
  seriesContribution,
} from './recurrence';
import { series } from './test-support/fixtures';
import type { Frequency, Series } from './types';
import { FREQUENCIES, PERIOD_TYPES } from './types';

const d = toLocalDate;
const TOL = 6; // toBeCloseTo digits: |diff| < 5e-7

function occ(s: Series, from: string, to: string): string[] {
  return occurrencesBetween(s, d(from), d(to));
}
const mk = (f: Frequency, start: string, amount = 100, extra: Partial<Series> = {}): Series =>
  series('s', 'expense', 't', amount, f, start, extra);

describe('occurrences §16.2', () => {
  it('monthly from the 31st clamps per month and never drifts', () => {
    expect(occ(mk('monthly', '2026-01-31'), '2026-01-01', '2026-12-31')).toEqual([
      '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30',
      '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30', '2026-12-31',
    ]);
    expect(occ(mk('monthly', '2028-01-31'), '2028-01-01', '2028-04-30')).toEqual([
      '2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30',
    ]);
  });

  it('yearly from a leap day', () => {
    expect(occ(mk('yearly', '2028-02-29'), '2028-01-01', '2032-12-31')).toEqual([
      '2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29',
    ]);
  });

  it('quarterly from the 30th', () => {
    expect(occ(mk('quarterly', '2026-11-30'), '2026-01-01', '2027-12-31')).toEqual([
      '2026-11-30', '2027-02-28', '2027-05-30', '2027-08-30', '2027-11-30',
    ]);
  });

  it('weekly', () => {
    const s = mk('weekly', '2026-12-07');
    expect(occ(s, '2026-12-01', '2026-12-31')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    expect(occ(s, '2026-12-21', '2027-01-03')).toEqual(['2026-12-21', '2026-12-28']);
  });

  it('respects endDate', () => {
    expect(occ(mk('monthly', '2026-01-31', 100, { endDate: d('2026-02-28') }), '2026-01-01', '2026-12-31')).toEqual([
      '2026-01-31', '2026-02-28',
    ]);
    expect(occ(mk('monthly', '2026-01-31', 100, { endDate: d('2026-02-27') }), '2026-01-01', '2026-12-31')).toEqual([
      '2026-01-31',
    ]);
    expect(occ(mk('monthly', '2026-03-01', 100, { endDate: d('2026-02-01') }), '2026-01-01', '2026-12-31')).toEqual([]);
  });

  it('daily from 2020 finds one occurrence in a day', () => {
    const s = mk('daily', '2020-01-01');
    expect(occ(s, '2026-12-23', '2026-12-23')).toEqual(['2026-12-23']);
    expect(countOccurrences(s, d('2026-01-01'), d('2026-12-31'))).toBe(365);
  });

  it('countOccurrences equals occurrencesBetween length', () => {
    for (const f of FREQUENCIES) {
      const s = mk(f, '2025-01-31', 100, { endDate: d('2027-03-15') });
      for (const t of PERIOD_TYPES) {
        for (const day of ['2024-12-31', '2025-01-31', '2026-02-28', '2027-03-15', '2027-03-16']) {
          const p = periodContaining(t, d(day));
          expect(countOccurrences(s, p.start, p.end)).toBe(occurrencesBetween(s, p.start, p.end).length);
        }
      }
    }
  });
});

describe('modes', () => {
  it('matches the table in §5.2', () => {
    const table: Record<Frequency, string> = {
      daily: 'oooooo',
      weekly: 'sooooo',
      monthly: 'sssooo',
      quarterly: 'ssssoo',
      yearly: 'ssssso',
    };
    for (const f of FREQUENCIES) {
      expect(PERIOD_TYPES.map((t) => (contributionMode(f, t) === 'occurrence' ? 'o' : 's')).join('')).toBe(table[f]);
    }
  });
});

describe('shares §16.3', () => {
  const c = (s: Series, key: string): number => seriesContribution(s, periodFromKey(key));
  const y499 = mk('yearly', '2020-01-01', 49900);
  const m60k = mk('monthly', '2020-01-01', 6000000);

  it('yearly ₹499', () => {
    expect(c(y499, 'M:2026-12-01')).toBeCloseTo(49900 / 12, TOL);
    expect(c(y499, '3M:2026-10-01')).toBeCloseTo(12475, TOL);
    expect(c(y499, 'D:2026-12-23')).toBeCloseTo(136.712329, TOL);
    expect(c(y499, 'Y:2026-01-01')).toBe(49900);
  });

  it('monthly ₹60,000', () => {
    expect(c(m60k, 'D:2026-12-23')).toBeCloseTo(197260.273973, TOL);
    expect(spendingPortion(c(m60k, 'D:2026-12-23'), 20)).toBeCloseTo(157808.219178, TOL);
    expect(c(m60k, 'W:2026-12-21')).toBeCloseTo(1380821.917808, TOL);
    expect(c(m60k, '2W:2026-12-21')).toBeCloseTo(2761643.835616, TOL);
    expect(c(m60k, '2W:2029-12-31')).toBeCloseTo(1380821.917808, TOL);
    expect(c(mk('monthly', '2030-01-04', 6000000), '2W:2029-12-31')).toBeCloseTo(591780.821918, TOL);
    expect(c(mk('monthly', '2026-12-17', 6000000), 'W:2026-12-14')).toBeCloseTo(789041.09589, TOL);
  });

  it('other shares', () => {
    expect(c(mk('quarterly', '2020-01-01', 300000), 'M:2026-12-01')).toBeCloseTo(100000, TOL);
    expect(c(mk('yearly', '2026-03-16', 120000), 'M:2026-03-01')).toBeCloseTo(5161.290323, TOL);
    expect(c(mk('weekly', '2020-01-01', 10000), 'D:2026-12-23')).toBeCloseTo(1428.571429, TOL);
    const daily = mk('daily', '2020-01-01', 10000);
    expect(c(daily, 'D:2026-12-23')).toBe(10000);
    expect(c(daily, 'W:2026-12-21')).toBe(70000);
    expect(c(daily, 'M:2026-12-01')).toBe(310000);
    const s3 = mk('yearly', '2026-11-15', 49900);
    expect(c(s3, 'M:2027-02-01')).toBeCloseTo(4158.333333, TOL);
    expect(c(s3, 'M:2027-03-01')).toBeCloseTo(4158.333333, TOL);
    const ended = mk('yearly', '2026-11-15', 49900, { endDate: d('2026-12-10') });
    expect(c(ended, 'M:2026-12-01')).toBeCloseTo(1341.397849, TOL);
    expect(activeDays(ended, d('2026-12-01'), d('2026-12-31'))).toBe(10);
    expect(c(mk('monthly', '2027-01-01', 100, { endDate: d('2026-12-01') }), 'D:2027-01-01')).toBe(0);
  });
});

describe('nextOccurrenceOnOrAfter (R17)', () => {
  const next = (s: Series, date: string): string | null => nextOccurrenceOnOrAfter(s, d(date));

  it('finds the first occurrence on or after the date, including the date itself', () => {
    const s = mk('monthly', '2026-06-05');
    expect(next(s, '2026-12-23')).toBe('2027-01-05');
    expect(next(s, '2026-12-05')).toBe('2026-12-05');
    expect(next(s, '2026-12-06')).toBe('2027-01-05');
  });

  it('returns the start when the date is before it', () => {
    expect(next(mk('weekly', '2026-06-05'), '2026-01-01')).toBe('2026-06-05');
  });

  it('clamps at month ends and steps by the frequency', () => {
    expect(next(mk('monthly', '2026-01-31'), '2027-02-01')).toBe('2027-02-28');
    expect(next(mk('yearly', '2028-02-29'), '2029-01-01')).toBe('2029-02-28');
    expect(next(mk('quarterly', '2026-01-31'), '2026-12-23')).toBe('2027-01-31');
    expect(next(mk('weekly', '2026-12-01'), '2026-12-23')).toBe('2026-12-29');
    expect(next(mk('daily', '2026-12-01'), '2026-12-23')).toBe('2026-12-23');
  });

  it('is null when the series ends before the next occurrence', () => {
    const s = mk('monthly', '2026-06-05', 100, { endDate: d('2026-12-31') });
    expect(next(s, '2026-12-23')).toBeNull();
    expect(next(s, '2026-12-05')).toBe('2026-12-05');
    expect(next(mk('monthly', '2026-06-05', 100, { endDate: d('2026-12-04') }), '2026-12-05')).toBeNull();
  });
});

// Independent spec tests for dates.ts and clock.ts (docs/core-api.md §2.3, §3, §16.1).
import { afterEach, describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  addDays, addMonthsClamped, daysInMonth, daysInclusive, diffDays, epochDay, fromEpochDay, fromYmd,
  isLeapYear, isLocalDate, isoWeekday, localDateTimeInZone, maxDate, minDate, toLocalDate, ymd,
} from './dates';
import { fixedClock, momentOf } from './clock';
import { d } from './__spec__/fixtures';

describe('isLocalDate / toLocalDate', () => {
  it.each([
    ['2026-12-23', true],
    ['2026-02-29', false], // 2026 is not a leap year
    ['2028-02-29', true],
    ['2026-2-9', false],
    ['2000-02-29', true], // divisible by 400
    ['2100-02-29', false], // divisible by 100, not 400
    ['1900-01-01', true],
    ['1899-12-31', false], // below the 1900–2999 range
    ['2999-12-31', true],
    ['3000-01-01', false],
    ['2026-13-01', false],
    ['2026-00-10', false],
    ['2026-04-31', false],
    ['2026-01-00', false],
    [' 2026-01-01', false],
    ['2026-01-01 ', false],
    ['2026-01-01T00:00', false],
    ['20260101', false],
    ['2026/01/01', false],
    ['', false],
    ['２０２６-01-01', false], // full-width digits
  ])('isLocalDate(%j) = %s', (s, ok) => {
    expect(isLocalDate(s)).toBe(ok);
  });

  it('toLocalDate brands a valid date and throws RangeError otherwise', () => {
    expect(toLocalDate('2026-12-23')).toBe('2026-12-23');
    expect(() => toLocalDate('2026-02-29')).toThrow(RangeError);
    expect(() => toLocalDate('not a date')).toThrow(RangeError);
  });
});

describe('ymd / fromYmd', () => {
  it('splits and builds', () => {
    expect(ymd(d('2026-12-23'))).toEqual({ y: 2026, m: 12, d: 23 });
    expect(ymd(d('2028-02-29'))).toEqual({ y: 2028, m: 2, d: 29 });
    expect(fromYmd(2026, 1, 5)).toBe('2026-01-05');
    expect(fromYmd(1900, 1, 1)).toBe('1900-01-01');
  });
  it('throws RangeError instead of wrapping', () => {
    expect(() => fromYmd(2026, 2, 29)).toThrow(RangeError);
    expect(() => fromYmd(2026, 2, 30)).toThrow(RangeError);
    expect(() => fromYmd(2026, 13, 1)).toThrow(RangeError);
    expect(() => fromYmd(2026, 0, 1)).toThrow(RangeError);
    expect(() => fromYmd(2026, 4, 31)).toThrow(RangeError);
    expect(() => fromYmd(2026, 1, 0)).toThrow(RangeError);
  });
});

describe('epoch days and arithmetic', () => {
  it('epochDay reference values', () => {
    expect(epochDay(d('1970-01-01'))).toBe(0);
    expect(epochDay(d('2026-12-23'))).toBe(20810);
    expect(epochDay(d('1969-12-31'))).toBe(-1);
    expect(epochDay(d('2000-03-01'))).toBe(11017); // 30 years ≈ 10957 + 60 days (Jan 31 + Feb 29)
  });
  it('fromEpochDay inverts epochDay', () => {
    expect(fromEpochDay(0)).toBe('1970-01-01');
    expect(fromEpochDay(20810)).toBe('2026-12-23');
    expect(fromEpochDay(-1)).toBe('1969-12-31');
  });
  it('addDays across month, year and leap boundaries, both directions', () => {
    expect(addDays(d('2026-12-31'), 1)).toBe('2027-01-01');
    expect(addDays(d('2027-01-01'), -1)).toBe('2026-12-31');
    expect(addDays(d('2028-02-28'), 1)).toBe('2028-02-29');
    expect(addDays(d('2028-02-29'), 1)).toBe('2028-03-01');
    expect(addDays(d('2026-02-28'), 1)).toBe('2026-03-01');
    expect(addDays(d('2026-03-01'), -1)).toBe('2026-02-28');
    expect(addDays(d('2026-12-23'), 0)).toBe('2026-12-23');
    expect(addDays(d('2026-01-01'), 365)).toBe('2027-01-01');
    expect(addDays(d('2028-01-01'), 365)).toBe('2028-12-31'); // leap year has 366 days
    expect(addDays(d('2026-12-23'), -20810)).toBe('1970-01-01');
  });
  it('diffDays and daysInclusive', () => {
    expect(diffDays(d('2026-12-23'), d('2026-12-23'))).toBe(0);
    expect(diffDays(d('2026-12-01'), d('2026-12-23'))).toBe(22);
    expect(diffDays(d('2026-12-23'), d('2026-12-01'))).toBe(-22);
    expect(diffDays(d('2028-02-01'), d('2028-03-01'))).toBe(29);
    expect(diffDays(d('2026-01-01'), d('2027-01-01'))).toBe(365);
    expect(daysInclusive(d('2026-12-23'), d('2026-12-23'))).toBe(1);
    expect(daysInclusive(d('2026-12-01'), d('2026-12-31'))).toBe(31);
    expect(daysInclusive(d('2026-12-24'), d('2026-12-23'))).toBe(0);
    expect(daysInclusive(d('2027-01-01'), d('2026-01-01'))).toBe(0);
  });
  it('isoWeekday: Monday = 1 … Sunday = 7', () => {
    expect(isoWeekday(d('2026-12-23'))).toBe(3);
    expect(isoWeekday(d('2026-12-21'))).toBe(1);
    expect(isoWeekday(d('2026-12-27'))).toBe(7);
    expect(isoWeekday(d('2024-01-01'))).toBe(1);
    expect(isoWeekday(d('2027-01-01'))).toBe(5);
    expect(isoWeekday(d('1970-01-01'))).toBe(4);
  });
  it('isLeapYear and daysInMonth', () => {
    expect([1900, 2000, 2024, 2026, 2028, 2100].map(isLeapYear))
      .toEqual([false, true, true, false, true, false]);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => daysInMonth(2026, m)))
      .toEqual([31, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
  });
  it('minDate / maxDate', () => {
    expect(minDate(d('2026-12-01'), d('2026-11-30'))).toBe('2026-11-30');
    expect(maxDate(d('2026-12-01'), d('2026-11-30'))).toBe('2026-12-01');
    expect(minDate(d('2026-12-01'), d('2026-12-01'))).toBe('2026-12-01');
  });
});

describe('addMonthsClamped', () => {
  it.each([
    ['2026-01-31', 1, '2026-02-28'],
    ['2026-01-31', 2, '2026-03-31'], // not the 28th: clamped from the anchor
    ['2026-01-31', 3, '2026-04-30'],
    ['2028-01-31', 1, '2028-02-29'],
    ['2028-02-29', 12, '2029-02-28'],
    ['2028-02-29', 48, '2032-02-29'],
    ['2026-01-15', 0, '2026-01-15'],
    ['2026-11-30', 3, '2027-02-28'],
    ['2026-12-31', 1, '2027-01-31'],
    ['2026-03-31', -1, '2026-02-28'],
    ['2026-01-15', -1, '2025-12-15'],
    ['2026-01-31', -13, '2024-12-31'],
    ['2026-05-31', -3, '2026-02-28'],
    ['2024-03-31', -1, '2024-02-29'],
  ])('addMonthsClamped(%s, %i) = %s', (a, n, want) => {
    expect(addMonthsClamped(d(a), n)).toBe(want);
  });

  it('property: day is min(anchor day, days in target month); month index moves by n', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1950, max: 2900 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 }),
        fc.integer({ min: -600, max: 600 }),
        (y, m, day, n) => {
          const dd = Math.min(day, daysInMonth(y, m));
          const anchor = fromYmd(y, m, dd);
          const out = ymd(addMonthsClamped(anchor, n));
          const idx = y * 12 + (m - 1) + n;
          expect(out.y * 12 + (out.m - 1)).toBe(idx);
          expect(out.d).toBe(Math.min(dd, daysInMonth(out.y, out.m)));
        },
      ),
    );
  });
});

describe('date properties', () => {
  const dayArb = fc.integer({ min: epochDayOf(1900, 1, 1), max: epochDayOf(2999, 12, 31) });
  function epochDayOf(y: number, m: number, dd: number): number {
    return Date.UTC(y, m - 1, dd) / 86_400_000;
  }

  it('fromEpochDay/epochDay round trip and agree with Date.UTC', async () => {
    await fc.assert(
      fc.property(dayArb, (n) => {
        const s = fromEpochDay(n);
        expect(isLocalDate(s)).toBe(true);
        expect(epochDay(s)).toBe(n);
        expect(s).toBe(new Date(n * 86_400_000).toISOString().slice(0, 10));
      }),
    );
  });

  it('addDays/diffDays are consistent and string order equals day order', async () => {
    await fc.assert(
      fc.property(dayArb, fc.integer({ min: -5000, max: 5000 }), (n, k) => {
        const a = fromEpochDay(n);
        const m = n + k;
        fc.pre(m >= epochDayOf(1900, 1, 1) && m <= epochDayOf(2999, 12, 31));
        const b = addDays(a, k);
        expect(diffDays(a, b)).toBe(k);
        expect(a < b).toBe(k > 0);
        expect(daysInclusive(a, b)).toBe(k >= 0 ? k + 1 : 0);
        expect(isoWeekday(b)).toBe((((isoWeekday(a) - 1 + k) % 7) + 7) % 7 + 1);
      }),
    );
  });
});

describe('time zone and DST independence', () => {
  // Node re-reads process.env.TZ when it is assigned. (No @types/node in the app tsconfig.)
  const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
  const original = env.TZ;
  afterEach(() => {
    if (original === undefined) delete env.TZ;
    else env.TZ = original;
  });

  it.each(['America/New_York', 'Australia/Lord_Howe', 'Pacific/Apia', 'Asia/Kolkata', 'UTC'])(
    'date arithmetic is the same when the process zone is %s',
    (tz) => {
      env.TZ = tz;
      // US DST starts 2026-03-08 and ends 2026-11-01; AU DST changes 2026-04-05 / 2026-10-04.
      expect(addDays(d('2026-03-07'), 1)).toBe('2026-03-08');
      expect(addDays(d('2026-03-08'), 1)).toBe('2026-03-09');
      expect(addDays(d('2026-11-01'), 1)).toBe('2026-11-02');
      expect(addDays(d('2026-04-05'), 1)).toBe('2026-04-06');
      expect(addDays(d('2026-10-04'), -1)).toBe('2026-10-03');
      expect(diffDays(d('2026-03-01'), d('2026-04-01'))).toBe(31);
      expect(diffDays(d('2026-10-25'), d('2026-11-08'))).toBe(14);
      expect(epochDay(d('2026-12-23'))).toBe(20810);
      expect(isoWeekday(d('2026-03-08'))).toBe(7);
      expect(addMonthsClamped(d('2026-01-31'), 2)).toBe('2026-03-31');
    },
  );
});

describe('localDateTimeInZone', () => {
  it('converts an instant to wall-clock parts (contract example)', () => {
    expect(localDateTimeInZone(Date.UTC(2026, 1, 28, 18, 30, 0), 'Asia/Kolkata'))
      .toEqual({ date: '2026-03-01', hour: 0, minute: 0, second: 0 });
  });
  it('uses h23: midnight is hour 0, never 24', () => {
    expect(localDateTimeInZone(Date.UTC(2026, 0, 1, 0, 0, 0), 'UTC'))
      .toEqual({ date: '2026-01-01', hour: 0, minute: 0, second: 0 });
    expect(localDateTimeInZone(Date.UTC(2026, 2, 14, 19, 0, 0), 'Asia/Kolkata'))
      .toEqual({ date: '2026-03-15', hour: 0, minute: 30, second: 0 });
  });
  it('honours DST in the target zone', () => {
    // 2026-03-08 07:00 UTC is 03:00 EDT (clocks jump from 02:00 EST).
    expect(localDateTimeInZone(Date.UTC(2026, 2, 8, 6, 30, 5), 'America/New_York'))
      .toEqual({ date: '2026-03-08', hour: 1, minute: 30, second: 5 });
    expect(localDateTimeInZone(Date.UTC(2026, 2, 8, 7, 30, 5), 'America/New_York'))
      .toEqual({ date: '2026-03-08', hour: 3, minute: 30, second: 5 });
  });
  it('throws RangeError for an unknown zone', () => {
    expect(() => localDateTimeInZone(0, 'Mars/Olympus_Mons')).toThrow(RangeError);
  });
});

describe('clock', () => {
  it('fixedClock gives a constant reading, and momentOf copies it', () => {
    const clock = fixedClock('2026-12-23', 0.5);
    expect(clock.today()).toBe('2026-12-23');
    expect(clock.dayFraction()).toBe(0.5);
    // now defaults to UTC midnight of today + dayFraction × 86 400 000.
    expect(clock.now()).toBe(Date.UTC(2026, 11, 23) + 43_200_000);
    expect(momentOf(clock)).toEqual({ now: Date.UTC(2026, 11, 23) + 43_200_000, today: '2026-12-23', dayFraction: 0.5 });
  });
  it('fixedClock defaults dayFraction to 0 and accepts an explicit now', () => {
    const clock = fixedClock('2026-12-23');
    expect(clock.dayFraction()).toBe(0);
    expect(clock.now()).toBe(Date.UTC(2026, 11, 23));
    expect(fixedClock('2026-12-23', 0.25, 12345).now()).toBe(12345);
  });
  it('fixedClock rounds the derived now to an integer', () => {
    const now = fixedClock('2026-12-23', 1 / 3).now();
    expect(Number.isInteger(now)).toBe(true);
    expect(now).toBe(Date.UTC(2026, 11, 23) + Math.round(86_400_000 / 3));
  });
  it('momentOf re-reads if today changes during the read (midnight)', () => {
    let calls = 0;
    const flipping = {
      now: () => 1,
      today: () => {
        calls++;
        return calls === 1 ? d('2026-12-23') : d('2026-12-24');
      },
      dayFraction: () => 0,
    };
    const m = momentOf(flipping);
    // Whatever the read order, the moment must be self-consistent with the newer day.
    expect(m.today).toBe('2026-12-24');
  });
});

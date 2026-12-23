import { describe, expect, it } from 'vitest';
import { toLocalDate } from '../../core/dates';
import { entry, series } from '../../core/test-support/fixtures';
import {
  cleanAmount,
  clampFrom,
  defaultFrom,
  entryPatch,
  formOf,
  fromProblem,
  problemOf,
  sameForm,
  seriesPlan,
  spendingRupees,
  suggestedEnd,
} from './editForm';

const d = toLocalDate;
const TODAY = d('2026-12-23');

describe('one-off', () => {
  const e = entry('e1', 'expense', 'food', 28_000, '2026-12-14', { memo: 'lunch' });
  const init = formOf({ type: 'entry', entry: e });

  it('starts clean and reads the record', () => {
    expect(init).toMatchObject({ tagId: 'food', memo: 'lunch', date: '2026-12-14', amount: '280' });
    expect(sameForm(init, { ...init }, 'expense', 'entry')).toBe(true);
    // Whitespace-only memo changes are not changes.
    expect(sameForm(init, { ...init, memo: ' lunch ' }, 'expense', 'entry')).toBe(true);
    // Series-only fields do not make a one-off dirty.
    expect(sameForm(init, { ...init, endDate: '2027-01-01' }, 'expense', 'entry')).toBe(true);
  });

  it('patches only what changed; an emptied memo is removed', () => {
    expect(entryPatch(e, init, init)).toEqual({});
    expect(entryPatch(e, init, { ...init, amount: '300', date: '2026-12-15', tagId: 'home', memo: '' })).toEqual({
      amountMinor: 30_000,
      date: '2026-12-15',
      tagId: 'home',
      memo: undefined,
    });
  });

  it('keeps an imported fractional amount when the rupee field is untouched', () => {
    const odd = entry('e2', 'expense', 'food', 4_158, '2026-12-14');
    const f = formOf({ type: 'entry', entry: odd });
    expect(f.amount).toBe('42');
    expect(entryPatch(odd, f, { ...f, memo: 'x' })).toEqual({ memo: 'x' });
  });

  it('income split: 0 removes the field', () => {
    const inc = entry('i1', 'income', 'pay', 100_000, '2026-12-01', { savingsPct: 20 });
    const f = formOf({ type: 'entry', entry: inc });
    expect(f.savingsPct).toBe(20);
    expect(entryPatch(inc, f, { ...f, savingsPct: 0 })).toEqual({ savingsPct: undefined });
    expect(sameForm(f, { ...f, savingsPct: 30 }, 'income', 'entry')).toBe(false);
  });

  it('validation', () => {
    expect(problemOf(init, 'entry')).toBeNull();
    expect(problemOf({ ...init, tagId: null }, 'entry')).toBe('tag');
    expect(problemOf({ ...init, amount: '' }, 'entry')).toBe('amount');
    expect(problemOf({ ...init, amount: '0' }, 'entry')).toBe('amount');
    expect(problemOf({ ...init, date: '' }, 'entry')).toBe('date');
  });

  it('cleans typed amounts', () => {
    expect(cleanAmount('0012a3')).toBe('123');
    expect(cleanAmount('0')).toBe('0');
    expect(cleanAmount('1,23,456')).toBe('123456');
    expect(cleanAmount('12345678901')).toBe('123456789');
  });
});

describe('series', () => {
  const s = series('s1', 'expense', 'home', 2_000_000, 'monthly', '2026-06-05', { memo: 'Rent' });
  const init = formOf({ type: 'series', series: s });

  it('tag and memo edits never ask', () => {
    const p = seriesPlan(s, init, { ...init, memo: 'Flat', tagId: 'util' }, TODAY);
    expect(p).toEqual({ whole: { memo: 'Flat', tagId: 'util' }, changes: {}, ask: false });
  });

  it('amount or frequency on a series that started before today asks', () => {
    expect(seriesPlan(s, init, { ...init, amount: '22000' }, TODAY)).toEqual({
      whole: {},
      changes: { amountMinor: 2_200_000 },
      ask: true,
    });
    expect(seriesPlan(s, init, { ...init, frequency: 'quarterly' }, TODAY).ask).toBe(true);
  });

  it('a series starting today or later does not ask', () => {
    const fresh = series('s2', 'expense', 'home', 1_000, 'monthly', '2026-12-23');
    const f = formOf({ type: 'series', series: fresh });
    expect(seriesPlan(fresh, f, { ...f, amount: '20' }, TODAY).ask).toBe(false);
    // Moving a past start to today in the same edit: nothing before today to keep.
    const init = formOf({ type: 'series', series: s });
    expect(seriesPlan(s, init, { ...init, date: TODAY, amount: '20' }, TODAY).ask).toBe(false);
  });

  it('stopping is setting an End Date; clearing it removes the field', () => {
    expect(seriesPlan(s, init, { ...init, endDate: '2026-12-31' }, TODAY).whole).toEqual({ endDate: '2026-12-31' });
    const ended = series('s3', 'expense', 'home', 1_000, 'monthly', '2026-01-01', { endDate: d('2026-06-30') });
    const f = formOf({ type: 'series', series: ended });
    expect(seriesPlan(ended, f, { ...f, endDate: '' }, TODAY).whole).toEqual({ endDate: undefined });
    expect(problemOf({ ...init, endDate: '2026-01-01' }, 'series')).toBe('endDate');
    expect(problemOf({ ...init, endDate: '' }, 'series')).toBeNull();
  });

  it('From date: defaults to the next due date inside the series, and is checked', () => {
    // Monthly from 5 Jun: next due on or after 23 Dec is 5 Jan.
    expect(defaultFrom(d('2026-06-05'), null, TODAY, 'monthly')).toBe('2027-01-05');
    // An occurrence falling today is today.
    expect(defaultFrom(d('2026-06-23'), null, TODAY, 'monthly')).toBe('2026-12-23');
    // Month-end clamping: started 31 Aug, December's is the 31st.
    expect(defaultFrom(d('2026-08-31'), null, TODAY, 'monthly')).toBe('2026-12-31');
    expect(defaultFrom(d('2026-06-05'), null, TODAY, 'daily')).toBe('2026-12-23');
    // No occurrence left before the End Date: fall back to today, held inside the series.
    expect(defaultFrom(d('2026-06-05'), d('2026-12-31'), TODAY, 'monthly')).toBe('2026-12-23');
    expect(defaultFrom(d('2026-06-05'), d('2026-09-30'), TODAY, 'monthly')).toBe('2026-09-30');
    expect(defaultFrom(d('2026-12-23'), null, TODAY, 'daily')).toBe('2026-12-24');
    expect(clampFrom(TODAY, d('2026-06-05'), null)).toBe('2026-12-23');
    expect(clampFrom(TODAY, d('2026-12-23'), null)).toBe('2026-12-24');
    expect(clampFrom(TODAY, d('2026-06-05'), d('2026-09-30'))).toBe('2026-09-30');
    expect(fromProblem('2026-12-23', d('2026-06-05'), null)).toBeNull();
    expect(fromProblem('2026-06-05', d('2026-06-05'), null)).toBe('beforeStart');
    expect(fromProblem('2027-01-01', d('2026-06-05'), d('2026-12-31'))).toBe('afterEnd');
    expect(fromProblem('', d('2026-06-05'), null)).toBe('invalid');
  });

  it('helpers', () => {
    expect(spendingRupees(60_000, 20)).toBe(48_000);
    expect(suggestedEnd('2027-02-01', TODAY)).toBe('2027-02-01');
    expect(suggestedEnd('2026-02-01', TODAY)).toBe('2026-12-23');
  });
});

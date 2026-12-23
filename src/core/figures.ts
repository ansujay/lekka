// Figures for a period and for a run of periods (docs/core-api.md §7).
import { indexCalc, lowerBound, upperBound } from './index-data';
import type { DatasetIndex } from './index-data';
import { spendingPortion } from './money';
import { periodsBetween } from './periods';
import type { Period } from './periods';
import { compilePeriod, contributionOf } from './recurrence';
import type { SeriesCalc } from './recurrence';
import type { Entry, Kind, LocalDate, Money, PeriodType } from './types';

export interface Figures {
  readonly income: Money;
  readonly budget: Money;
  readonly spending: Money;
  readonly variableSpending: Money;
  readonly underOver: Money;
  readonly savings: Money;
}

export interface TagFigures {
  readonly tagId: string;
  readonly kind: Kind;
  readonly total: Money;
  readonly variable: Money;
}

export interface PeriodFigures extends Figures {
  readonly period: Period;
  readonly byTag: readonly TagFigures[];
}

export const ZERO_FIGURES: Figures = Object.freeze({
  income: 0,
  budget: 0,
  spending: 0,
  variableSpending: 0,
  underOver: 0,
  savings: 0,
});

/** Sums entries[i0, i1) and every indexed series for period p. */
function accumulate(ix: DatasetIndex, p: Period, i0: number, i1: number): PeriodFigures {
  const calc = indexCalc(ix);
  const n = calc.slots.length;
  const totals = new Float64Array(n);
  const variables = new Float64Array(n);
  let income = 0;
  let budget = 0;
  let spending = 0;
  let variable = 0;

  for (let i = i0; i < i1; i++) {
    const e = ix.entries[i] as Entry;
    const slot = calc.entrySlot[i] as number;
    totals[slot] = (totals[slot] as number) + e.amountMinor;
    variables[slot] = (variables[slot] as number) + e.amountMinor;
    if (e.kind === 'income') {
      income += e.amountMinor;
      budget += spendingPortion(e.amountMinor, e.savingsPct);
    } else {
      spending += e.amountMinor;
      variable += e.amountMinor;
    }
  }

  const cp = compilePeriod(p);
  const series = calc.series;
  for (let j = 0; j < series.length; j++) {
    const cs = series[j] as SeriesCalc;
    const c = contributionOf(cs, cp);
    if (c === 0) continue;
    const s = cs.series;
    const slot = calc.seriesSlot[j] as number;
    totals[slot] = (totals[slot] as number) + c;
    if (s.kind === 'income') {
      income += c;
      budget += spendingPortion(c, s.savingsPct);
    } else {
      spending += c;
    }
  }

  const byTag: TagFigures[] = [];
  for (let k = 0; k < n; k++) {
    const total = totals[k] as number;
    if (total > 0) {
      const sl = calc.slots[k] as { tagId: string; kind: Kind };
      byTag.push({ tagId: sl.tagId, kind: sl.kind, total, variable: variables[k] as number });
    }
  }

  return {
    period: p,
    income,
    budget,
    spending,
    variableSpending: variable,
    underOver: budget - spending,
    savings: income - spending,
    byTag,
  };
}

/** Figures for one period. O(log n + entries in period + series). */
export function figuresForPeriod(ix: DatasetIndex, p: Period): PeriodFigures {
  return accumulate(ix, p, lowerBound(ix.entries, p.start), upperBound(ix.entries, p.end));
}

/** Figures for every period of `type` from the one containing `from` to the one containing `to`. */
export function figuresForRange(ix: DatasetIndex, type: PeriodType, from: LocalDate, to: LocalDate): PeriodFigures[] {
  const periods = periodsBetween(type, from, to);
  const first = periods[0];
  if (!first) return [];
  const out: PeriodFigures[] = [];
  const entries = ix.entries;
  let i = lowerBound(entries, first.start);
  for (const p of periods) {
    const i0 = i;
    while (i < entries.length && (entries[i] as Entry).date <= p.end) i++;
    out.push(accumulate(ix, p, i0, i));
  }
  return out;
}

/** The tag's figures in `f`, or zeros (kind 'expense' unless given) if absent. */
export function tagFigures(f: PeriodFigures, tagId: string, kind?: Kind): TagFigures {
  for (const t of f.byTag) if (t.tagId === tagId && (kind === undefined || t.kind === kind)) return t;
  return { tagId, kind: kind ?? 'expense', total: 0, variable: 0 };
}

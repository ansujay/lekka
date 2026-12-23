// Projections per brief §6.4 and comparison direction (docs/core-api.md §9).
import type { Averages } from './averages';
import { tagAverage } from './averages';
import { tagFigures } from './figures';
import type { PeriodFigures } from './figures';
import { roundRupees } from './money';
import type { Kind, Money } from './types';

export interface Projection {
  readonly fractionRemaining: number;
  readonly spending: Money;
  readonly income: Money;
  readonly budget: Money;
  readonly underOver: Money;
  readonly savings: Money;
}

/** Projection for a period. `fraction` is 0 for a past period. */
export function project(current: PeriodFigures, avg: Averages, fraction: number): Projection {
  const avgVariable = avg.count > 0 && avg.figures ? avg.figures.variableSpending : 0;
  const spending = current.spending + avgVariable * fraction;
  return {
    fractionRemaining: fraction,
    spending,
    income: current.income,
    budget: current.budget,
    underOver: current.budget - spending,
    savings: current.income - spending,
  };
}

/** Per-tag projection: expense total + avg variable × fraction; income: actual total. */
export function projectTag(current: PeriodFigures, avg: Averages, tagId: string, kind: Kind, fraction: number): Money {
  const actual = tagFigures(current, tagId, kind).total;
  if (kind === 'income' || avg.count === 0) return actual;
  return actual + tagAverage(avg, tagId, kind).variable * fraction;
}

export type Direction = 'up' | 'down' | 'flat' | 'none';

/** Direction of `value` against `average`, compared as displayed (whole rupees). */
export function direction(value: Money, average: Money | null): Direction {
  if (average === null) return 'none';
  const v = roundRupees(value);
  const a = roundRupees(average);
  return v > a ? 'up' : v < a ? 'down' : 'flat';
}

// Wording for the Insights cards. Pure: every figure comes from core and is
// only formatted here (BRIEF §7.3, docs/decisions.md #3 and #5).
import type { Direction } from '../../core/projections';
import { formatMoney, roundRupees } from '../../core/money';
import type { Money, PeriodType } from '../../core/types';

export const PERIOD_OPTIONS: readonly { readonly type: PeriodType; readonly short: string; readonly name: string }[] = [
  { type: 'D', short: 'D', name: 'Day' },
  { type: 'W', short: 'W', name: 'Week' },
  { type: '2W', short: '2W', name: 'Fortnight' },
  { type: 'M', short: 'M', name: 'Month' },
  { type: '3M', short: '3M', name: 'Quarter' },
  { type: 'Y', short: 'Y', name: 'Year' },
];

/** "day", "week", "fortnight", "month", "quarter", "year". */
export function unitName(type: PeriodType): string {
  return (PERIOD_OPTIONS.find((o) => o.type === type)?.name ?? 'Month').toLowerCase();
}

/** "by end of month". */
export function byEnd(type: PeriodType): string {
  return `by end of ${unitName(type)}`;
}

/** "this month" (the day reads "today"). */
export function thisUnit(type: PeriodType): string {
  return type === 'D' ? 'today' : `this ${unitName(type)}`;
}

/**
 * The comparison sentence, or '' when there is no complete previous period
 * (decisions #3): "Up from an average of ₹1,000."
 */
export function comparison(dir: Direction, average: Money | null, symbol: string): string {
  if (average === null || dir === 'none') return '';
  const avg = formatMoney(average, symbol);
  switch (dir) {
    case 'up':
      return `Up from an average of ${avg}.`;
    case 'down':
      return `Down from an average of ${avg}.`;
    case 'flat':
      return `In line with an average of ${avg}.`;
  }
}

export type SummaryMeasure = 'budget' | 'spending' | 'income' | 'savings';

export const MEASURE_NAME: Readonly<Record<SummaryMeasure, string>> = {
  budget: 'Budget',
  spending: 'Spending',
  income: 'Income',
  savings: 'Savings',
};

/** The projection sentence of a summary card, without the comparison. */
export function projectionSentence(
  measure: SummaryMeasure,
  type: PeriodType,
  projected: Money,
  symbol: string,
): string {
  const end = byEnd(type);
  const amount = formatMoney(Math.abs(projected), symbol);
  // Signed as displayed: −₹0.40 reads as ₹0, not "₹0 over".
  const negative = roundRupees(projected) < 0;
  switch (measure) {
    case 'budget':
      return `You are projected to finish ${amount} ${negative ? 'over' : 'under'} budget ${end}.`;
    case 'spending':
      return `You are projected to spend ${amount} ${end}.`;
    case 'income':
      return `You are projected to earn ${amount} ${end}.`;
    case 'savings':
      return negative
        ? `You are projected to overspend your income by ${amount} ${end}.`
        : `You are projected to save ${amount} ${end}.`;
  }
}

/** Whether the arrow's direction is good news (colour), per measure. */
export function isGood(measure: SummaryMeasure, dir: Direction): boolean | null {
  if (dir === 'none' || dir === 'flat') return null;
  return measure === 'spending' ? dir === 'down' : dir === 'up';
}

/** Direction in words, for the accessible name of the arrow. */
export function directionWord(dir: Direction): string {
  switch (dir) {
    case 'up':
      return 'above average';
    case 'down':
      return 'below average';
    case 'flat':
      return 'in line with average';
    case 'none':
      return 'no average yet';
  }
}

/** "61%" of variable spending; "<1%" never shows 0 for a real share. */
export function percent(share: number): string {
  const p = Math.round(share * 100);
  return p === 0 && share > 0 ? '<1%' : `${p}%`;
}

/** Signed money for a change: "+₹1,000" / "−₹1,000". */
export function signedMoney(paise: Money, symbol: string): string {
  const s = formatMoney(Math.abs(paise), symbol);
  return roundRupees(paise) < 0 ? `\u2212${s}` : `+${s}`;
}

// Insights screen model (docs/core-api.md §10).
import { averages, tagAverage } from './averages';
import type { Averages } from './averages';
import type { Moment } from './clock';
import { figuresForPeriod, figuresForRange } from './figures';
import type { PeriodFigures } from './figures';
import { tagOf } from './index-data';
import type { DatasetIndex } from './index-data';
import { roundRupees } from './money';
import { fractionRemaining, periodContaining, prevPeriod } from './periods';
import type { Period } from './periods';
import { direction, project, projectTag } from './projections';
import type { Direction, Projection } from './projections';
import { compareTags } from './tags';
import type { Money, PeriodType } from './types';

export type SummaryMeasure = 'budget' | 'spending' | 'income' | 'savings';

export interface SummaryCard {
  readonly measure: SummaryMeasure;
  readonly actual: Money;
  readonly projected: Money;
  readonly average: Money | null;
  readonly direction: Direction;
}

export interface TagCard {
  readonly tagId: string;
  readonly actual: Money;
  readonly variable: Money;
  readonly projected: Money;
  readonly average: Money | null;
  readonly direction: Direction;
}

export interface Highlights {
  readonly mostSpendy: { tagId: string; variable: Money; share: number } | null;
  readonly biggestDrop: { tagId: string; projected: Money; average: Money; change: Money } | null;
  readonly biggestJump: { tagId: string; projected: Money; average: Money; change: Money } | null;
}

export interface InsightsModel {
  readonly period: Period;
  readonly figures: PeriodFigures;
  readonly averages: Averages;
  readonly projection: Projection;
  readonly summary: readonly SummaryCard[];
  readonly highlights: Highlights;
  readonly tagCards: readonly TagCard[];
}

function summaryCard(measure: SummaryMeasure, f: PeriodFigures, pr: Projection, avg: Averages): SummaryCard {
  const key = measure === 'budget' ? 'underOver' : measure;
  const actual = f[key];
  const projected = pr[key];
  const average = avg.figures ? avg.figures[key] : null;
  return { measure, actual, projected, average, direction: direction(projected, average) };
}

function highlights(ix: DatasetIndex, f: PeriodFigures, avg: Averages, fraction: number): Highlights {
  const byOrder = (ids: Iterable<string>): string[] =>
    [...new Set(ids)].sort((a, b) => compareTags(tagOf(ix, a, 'expense'), tagOf(ix, b, 'expense')));

  let mostSpendy: Highlights['mostSpendy'] = null;
  if (f.variableSpending > 0) {
    const spendy = f.byTag.filter((t) => t.kind === 'expense' && t.variable > 0);
    for (const id of byOrder(spendy.map((t) => t.tagId))) {
      const t = spendy.find((x) => x.tagId === id);
      if (t && (mostSpendy === null || t.variable > mostSpendy.variable)) {
        mostSpendy = { tagId: id, variable: t.variable, share: t.variable / f.variableSpending };
      }
    }
  }

  let biggestDrop: Highlights['biggestDrop'] = null;
  let biggestJump: Highlights['biggestJump'] = null;
  if (avg.count > 0) {
    const ids = byOrder([
      ...f.byTag.filter((t) => t.kind === 'expense').map((t) => t.tagId),
      ...avg.byTag.filter((t) => t.kind === 'expense').map((t) => t.tagId),
    ]);
    for (const tagId of ids) {
      const projected = projectTag(f, avg, tagId, 'expense', fraction);
      const average = tagAverage(avg, tagId, 'expense').total;
      const change = projected - average;
      if (Math.abs(roundRupees(change)) < 1) continue;
      if (change < 0 && (biggestDrop === null || change < biggestDrop.change)) {
        biggestDrop = { tagId, projected, average, change };
      }
      if (change > 0 && (biggestJump === null || change > biggestJump.change)) {
        biggestJump = { tagId, projected, average, change };
      }
    }
  }
  return { mostSpendy, biggestDrop, biggestJump };
}

export function insights(ix: DatasetIndex, type: PeriodType, m: Moment): InsightsModel {
  const period = periodContaining(type, m.today);
  const figures = figuresForPeriod(ix, period);
  const avg = averages(ix, type, m.today);
  const fraction = fractionRemaining(period, m);
  const projection = project(figures, avg, fraction);
  const summary = (['budget', 'spending', 'income', 'savings'] as const).map((k) =>
    summaryCard(k, figures, projection, avg),
  );

  const tagCards: TagCard[] = figures.byTag
    .filter((t) => t.kind === 'expense' && t.total > 0)
    .sort((a, b) => compareTags(tagOf(ix, a.tagId, 'expense'), tagOf(ix, b.tagId, 'expense')))
    .map((t) => {
      const projected = projectTag(figures, avg, t.tagId, 'expense', fraction);
      const average = avg.count > 0 ? tagAverage(avg, t.tagId, 'expense').total : null;
      return {
        tagId: t.tagId,
        actual: t.total,
        variable: t.variable,
        projected,
        average,
        direction: direction(projected, average),
      };
    });

  return {
    period,
    figures,
    averages: avg,
    projection,
    summary,
    highlights: highlights(ix, figures, avg, fraction),
    tagCards,
  };
}

export interface ChartPoint {
  readonly period: Period;
  readonly figures: PeriodFigures;
  readonly projection?: Projection;
}

/** The last `maxBars` periods ending with the current one, never before the earliest data. */
export function chartPoints(ix: DatasetIndex, type: PeriodType, m: Moment, maxBars: number): ChartPoint[] {
  const current = periodContaining(type, m.today);
  let first = current;
  if (ix.earliestDate !== null) {
    const floor = periodContaining(type, ix.earliestDate).start;
    for (let n = 1; n < maxBars && first.start > floor; n++) first = prevPeriod(first);
  }
  const all = figuresForRange(ix, type, first.start, current.start);
  const avg = averages(ix, type, m.today);
  const fraction = fractionRemaining(current, m);
  return all.map((figures) =>
    figures.period.key === current.key
      ? { period: figures.period, figures, projection: project(figures, avg, fraction) }
      : { period: figures.period, figures },
  );
}

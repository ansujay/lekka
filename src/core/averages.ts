// Averages per decisions #3 (docs/core-api.md §8).
import { figuresForRange } from './figures';
import type { Figures } from './figures';
import type { DatasetIndex } from './index-data';
import { periodContaining, prevPeriod } from './periods';
import type { Period } from './periods';
import type { Kind, LocalDate, Money, PeriodType } from './types';

export interface TagAverage {
  readonly tagId: string;
  readonly kind: Kind;
  readonly total: Money;
  readonly variable: Money;
}

export interface Averages {
  readonly type: PeriodType;
  readonly count: number;
  readonly first: Period | null;
  readonly last: Period | null;
  readonly figures: Figures | null;
  readonly byTag: readonly TagAverage[];
}

// One result per (index, period type), kept while `today` stays in the same
// period (R15). The result depends on `today` only through the current
// period's key, and an index is immutable, so the cached value is exactly
// what a fresh call would compute: the function stays pure for its callers.
// The once-a-minute tick therefore recomputes projections only.
const cache = new WeakMap<DatasetIndex, Map<PeriodType, { readonly key: string; readonly value: Averages }>>();

/** Averages for a period type as of `today`. */
export function averages(ix: DatasetIndex, type: PeriodType, today: LocalDate): Averages {
  const current = periodContaining(type, today);
  let byType = cache.get(ix);
  if (!byType) {
    byType = new Map();
    cache.set(ix, byType);
  }
  const hit = byType.get(type);
  if (hit && hit.key === current.key) return hit.value;
  const value = computeAverages(ix, type, current);
  byType.set(type, { key: current.key, value });
  return value;
}

function computeAverages(ix: DatasetIndex, type: PeriodType, current: Period): Averages {
  const none: Averages = { type, count: 0, first: null, last: null, figures: null, byTag: [] };
  if (ix.earliestDate === null) return none;
  const first = periodContaining(type, ix.earliestDate);
  if (first.start >= current.start) return none;
  const last = prevPeriod(current);
  const all = figuresForRange(ix, type, first.start, last.start);
  const count = all.length;

  let income = 0;
  let budget = 0;
  let spending = 0;
  let variableSpending = 0;
  let underOver = 0;
  let savings = 0;
  // Keyed by tag id, then kind: avoids building a string key per (period, tag).
  const tags = new Map<string, Partial<Record<Kind, { tagId: string; kind: Kind; total: number; variable: number }>>>();
  const order: { tagId: string; kind: Kind; total: number; variable: number }[] = [];
  for (const f of all) {
    income += f.income;
    budget += f.budget;
    spending += f.spending;
    variableSpending += f.variableSpending;
    underOver += f.underOver;
    savings += f.savings;
    for (const t of f.byTag) {
      let byKind = tags.get(t.tagId);
      if (!byKind) {
        byKind = {};
        tags.set(t.tagId, byKind);
      }
      const acc = byKind[t.kind];
      if (acc) {
        acc.total += t.total;
        acc.variable += t.variable;
      } else {
        const fresh = { tagId: t.tagId, kind: t.kind, total: t.total, variable: t.variable };
        byKind[t.kind] = fresh;
        order.push(fresh);
      }
    }
  }

  const byTag: TagAverage[] = [];
  for (const t of order) {
    byTag.push({ tagId: t.tagId, kind: t.kind, total: t.total / count, variable: t.variable / count });
  }
  return {
    type,
    count,
    first,
    last,
    figures: {
      income: income / count,
      budget: budget / count,
      spending: spending / count,
      variableSpending: variableSpending / count,
      underOver: underOver / count,
      savings: savings / count,
    },
    byTag,
  };
}

/** The tag's average, or zeros if absent or when count is 0. */
export function tagAverage(a: Averages, tagId: string, kind?: Kind): TagAverage {
  for (const t of a.byTag) if (t.tagId === tagId && (kind === undefined || t.kind === kind)) return t;
  return { tagId, kind: kind ?? 'expense', total: 0, variable: 0 };
}

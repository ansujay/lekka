// History row model, filters, search and grouping (docs/core-api.md §11).
import { lowerBound, seriesCalcs, tagOf, upperBound } from './index-data';
import type { DatasetIndex } from './index-data';
import { periodContaining, periodsBetween } from './periods';
import type { Period } from './periods';
import { fromEpochDay } from './dates';
import { compilePeriod, contributionOf, isOccurrenceMode, occurrencesBetween } from './recurrence';
import type { PeriodCalc, SeriesCalc } from './recurrence';
import { compareTags } from './tags';
import type {
  EpochMs,
  Entry,
  Frequency,
  HistoryGrouping,
  HistoryView,
  Kind,
  LocalDate,
  Money,
  Paise,
  PeriodType,
  Series,
} from './types';

export interface HistoryQuery {
  readonly grouping: HistoryGrouping;
  readonly view: HistoryView;
  readonly search: string;
}

interface RowBase {
  readonly key: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly memo?: string;
  readonly amount: Money;
}

export interface EntryRow extends RowBase {
  readonly type: 'entry';
  readonly entryId: string;
  readonly date: LocalDate;
  readonly createdAt: EpochMs;
}

export interface OccurrenceRow extends RowBase {
  readonly type: 'occurrence';
  readonly seriesId: string;
  readonly date: LocalDate;
  readonly frequency: Frequency;
}

export interface ShareRow extends RowBase {
  readonly type: 'share';
  readonly seriesId: string;
  readonly seriesAmount: Paise;
  readonly frequency: Frequency;
}

export type HistoryRow = EntryRow | OccurrenceRow | ShareRow;

export interface HistoryCardSummary {
  readonly period: Period;
  readonly income: Money;
  readonly spending: Money;
  readonly rowCount: number;
}

export interface HistoryDay {
  readonly date: LocalDate;
  readonly rows: readonly (EntryRow | OccurrenceRow)[];
}

export interface RepeatingGroup {
  readonly count: number;
  readonly income: Money;
  readonly spending: Money;
  readonly rows: readonly ShareRow[];
}

export interface HistoryDateCard extends HistoryCardSummary {
  readonly grouping: 'date';
  readonly repeating: RepeatingGroup | null;
  readonly days: readonly HistoryDay[];
}

export interface HistoryTagGroup {
  readonly tagId: string;
  readonly kind: Kind;
  readonly total: Money;
  readonly percent: number;
  readonly rows: readonly HistoryRow[];
}

export interface HistoryTagCard extends HistoryCardSummary {
  readonly grouping: 'tag';
  readonly tags: readonly HistoryTagGroup[];
}

export type HistoryCard = HistoryDateCard | HistoryTagCard;

// ---------------------------------------------------------------------------
// Filtering

/** Per-call filter state: lower-cases each memo and tag name at most once. */
class Filter {
  private readonly q: string;
  private readonly keepEntries: boolean;
  private readonly keepSeries: boolean;
  private readonly tagMatch = new Map<string, boolean>();
  private readonly seriesMatch = new Map<string, boolean>();

  constructor(
    private readonly ix: DatasetIndex,
    query: HistoryQuery,
  ) {
    this.q = query.search.trim().toLowerCase();
    this.keepEntries = query.view !== 'recurring';
    this.keepSeries = query.view !== 'nonRecurring';
  }

  private textMatches(memo: string | undefined, tagId: string, kind: Kind): boolean {
    if (memo !== undefined && memo.toLowerCase().includes(this.q)) return true;
    const k = `${kind}:${tagId}`;
    let m = this.tagMatch.get(k);
    if (m === undefined) {
      m = tagOf(this.ix, tagId, kind).name.toLowerCase().includes(this.q);
      this.tagMatch.set(k, m);
    }
    return m;
  }

  entry(e: Entry): boolean {
    if (!this.keepEntries) return false;
    return this.q === '' || this.textMatches(e.memo, e.tagId, e.kind);
  }

  series(s: Series): boolean {
    if (!this.keepSeries) return false;
    if (this.q === '') return true;
    let m = this.seriesMatch.get(s.id);
    if (m === undefined) {
      m = this.textMatches(s.memo, s.tagId, s.kind);
      this.seriesMatch.set(s.id, m);
    }
    return m;
  }

  get seriesEnabled(): boolean {
    return this.keepSeries;
  }
}

/**
 * Card totals, summed in one canonical order (entries in index order, then
 * series by id, each series' kept rows as one sum) so that historyCard and
 * historySummaries produce bit-identical figures.
 */
function summarise(ix: DatasetIndex, p: Period, i0: number, i1: number, f: Filter): HistoryCardSummary {
  let income = 0;
  let spending = 0;
  let rowCount = 0;
  for (let i = i0; i < i1; i++) {
    const e = ix.entries[i] as Entry;
    if (!f.entry(e)) continue;
    rowCount++;
    if (e.kind === 'income') income += e.amountMinor;
    else spending += e.amountMinor;
  }
  if (f.seriesEnabled) {
    const cp = compilePeriod(p);
    for (const cs of seriesCalcs(ix)) {
      const amount = contributionOf(cs, cp);
      if (amount === 0) continue;
      const s = cs.series;
      if (!f.series(s)) continue;
      // In occurrence mode the contribution is amountMinor × count, exactly.
      rowCount += isOccurrenceMode(cs, cp) ? amount / s.amountMinor : 1;
      if (s.kind === 'income') income += amount;
      else spending += amount;
    }
  }
  return { period: p, income, spending, rowCount };
}

/** Adds the memo to a freshly built row (no copy). */
function withMemo<T extends { memo?: string }>(row: T, memo: string | undefined): T {
  if (memo !== undefined) (row as { memo?: string }).memo = memo;
  return row;
}

/**
 * Occurrence dates of a series in a period. Daily and weekly series share one
 * epoch-day → LocalDate cache per call, so a Y card with several daily items
 * formats each day once.
 */
function occurrenceDates(cs: SeriesCalc, cp: PeriodCalc, cache: Map<number, LocalDate>): LocalDate[] {
  if (cs.dayStep === 0) return occurrencesBetween(cs.series, cp.period.start, cp.period.end);
  const lo = Math.max(cs.startE, cp.startE);
  const hi = Math.min(cs.endE, cp.endE);
  const out: LocalDate[] = [];
  for (let e = cs.startE + Math.ceil((lo - cs.startE) / cs.dayStep) * cs.dayStep; e <= hi; e += cs.dayStep) {
    let d = cache.get(e);
    if (d === undefined) {
      d = fromEpochDay(e);
      cache.set(e, d);
    }
    out.push(d);
  }
  return out;
}

function keptRows(ix: DatasetIndex, p: Period, f: Filter): HistoryRow[] {
  const rows: HistoryRow[] = [];
  const i0 = lowerBound(ix.entries, p.start);
  const i1 = upperBound(ix.entries, p.end);
  for (let i = i0; i < i1; i++) {
    const e = ix.entries[i] as Entry;
    if (!f.entry(e)) continue;
    rows.push(
      withMemo<EntryRow>(
        {
          type: 'entry',
          key: `e:${e.id}`,
          kind: e.kind,
          tagId: e.tagId,
          amount: e.amountMinor,
          entryId: e.id,
          date: e.date,
          createdAt: e.createdAt,
        },
        e.memo,
      ),
    );
  }
  if (f.seriesEnabled) {
    const cp = compilePeriod(p);
    const dateCache = new Map<number, LocalDate>();
    for (const cs of seriesCalcs(ix)) {
      const amount = contributionOf(cs, cp);
      if (amount === 0) continue;
      const s = cs.series;
      if (!f.series(s)) continue;
      if (isOccurrenceMode(cs, cp)) {
        for (const date of occurrenceDates(cs, cp, dateCache)) {
          rows.push(
            withMemo<OccurrenceRow>(
              {
                type: 'occurrence',
                key: `o:${s.id}:${date}`,
                kind: s.kind,
                tagId: s.tagId,
                amount: s.amountMinor,
                seriesId: s.id,
                date,
                frequency: s.frequency,
              },
              s.memo,
            ),
          );
        }
      } else {
        rows.push(
          withMemo<ShareRow>(
            {
              type: 'share',
              key: `s:${s.id}`,
              kind: s.kind,
              tagId: s.tagId,
              amount,
              seriesId: s.id,
              seriesAmount: s.amountMinor,
              frequency: s.frequency,
            },
            s.memo,
          ),
        );
      }
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Ordering

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Rows within a day: entries (createdAt desc, id asc), then occurrences (amount desc, seriesId asc). */
function compareDayRows(a: EntryRow | OccurrenceRow, b: EntryRow | OccurrenceRow): number {
  if (a.type !== b.type) return a.type === 'entry' ? -1 : 1;
  if (a.type === 'entry' && b.type === 'entry') {
    if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
    return cmpStr(a.entryId, b.entryId);
  }
  const x = a as OccurrenceRow;
  const y = b as OccurrenceRow;
  if (x.amount !== y.amount) return y.amount - x.amount;
  return cmpStr(x.seriesId, y.seriesId);
}

function compareShares(a: ShareRow, b: ShareRow): number {
  if (a.amount !== b.amount) return b.amount - a.amount;
  return cmpStr(a.seriesId, b.seriesId);
}

function compareRepeating(a: ShareRow, b: ShareRow): number {
  if (a.kind !== b.kind) return a.kind === 'income' ? -1 : 1;
  return compareShares(a, b);
}

/** Rows within a tag group: shares first, then dated rows newest first. */
function compareTagRows(a: HistoryRow, b: HistoryRow): number {
  if (a.type === 'share' || b.type === 'share') {
    if (a.type === 'share' && b.type === 'share') return compareShares(a, b);
    return a.type === 'share' ? -1 : 1;
  }
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return compareDayRows(a, b);
}

// ---------------------------------------------------------------------------
// Cards

/** The full card for one period. Does not depend on today. rowCount may be 0. */
export function historyCard(ix: DatasetIndex, p: Period, q: HistoryQuery): HistoryCard {
  const f = new Filter(ix, q);
  const summary = summarise(ix, p, lowerBound(ix.entries, p.start), upperBound(ix.entries, p.end), f);
  const rows = keptRows(ix, p, f);

  if (q.grouping === 'tag') {
    type Group = { tagId: string; kind: Kind; total: number; rows: HistoryRow[] };
    const byKind: Record<Kind, Map<string, Group>> = { income: new Map(), expense: new Map() };
    for (const r of rows) {
      const m = byKind[r.kind];
      let g = m.get(r.tagId);
      if (!g) {
        g = { tagId: r.tagId, kind: r.kind, total: 0, rows: [] };
        m.set(r.tagId, g);
      }
      g.total += r.amount;
      g.rows.push(r);
    }
    const tags: HistoryTagGroup[] = [...byKind.income.values(), ...byKind.expense.values()]
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'income' ? -1 : 1;
        if (a.total !== b.total) return b.total - a.total;
        return compareTags(tagOf(ix, a.tagId, a.kind), tagOf(ix, b.tagId, b.kind));
      })
      .map((g) => {
        const denom = g.kind === 'income' ? summary.income : summary.spending;
        return {
          tagId: g.tagId,
          kind: g.kind,
          total: g.total,
          percent: denom === 0 ? 0 : (g.total / denom) * 100,
          rows: g.rows.sort(compareTagRows),
        };
      });
    return { ...summary, grouping: 'tag', tags };
  }

  const shares: ShareRow[] = [];
  const byDate = new Map<LocalDate, (EntryRow | OccurrenceRow)[]>();
  for (const r of rows) {
    if (r.type === 'share') {
      shares.push(r);
      continue;
    }
    let list = byDate.get(r.date);
    if (!list) {
      list = [];
      byDate.set(r.date, list);
    }
    list.push(r);
  }
  let repeating: RepeatingGroup | null = null;
  if (shares.length > 0) {
    shares.sort(compareRepeating);
    let income = 0;
    let spending = 0;
    for (const s of shares) {
      if (s.kind === 'income') income += s.amount;
      else spending += s.amount;
    }
    repeating = { count: shares.length, income, spending, rows: shares };
  }
  const days: HistoryDay[] = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([date, list]) => ({ date, rows: list.sort(compareDayRows) }));
  return { ...summary, grouping: 'date', repeating, days };
}

/** One summary per period with at least one kept row, newest first, computed in one sweep. */
export function historySummaries(
  ix: DatasetIndex,
  type: PeriodType,
  q: HistoryQuery,
  today: LocalDate,
): HistoryCardSummary[] {
  if (ix.earliestDate === null) return [];
  const current = periodContaining(type, today);
  const latest = ix.latestEntryDate === null ? current : periodContaining(type, ix.latestEntryDate);
  const newest = latest.start > current.start ? latest : current;
  const oldest = periodContaining(type, ix.earliestDate);
  const periods = periodsBetween(type, oldest.start, newest.start);
  const f = new Filter(ix, q);
  const out: HistoryCardSummary[] = [];
  const entries = ix.entries;
  let i = lowerBound(entries, oldest.start);
  for (const p of periods) {
    const i0 = i;
    while (i < entries.length && (entries[i] as Entry).date <= p.end) i++;
    const s = summarise(ix, p, i0, i, f);
    if (s.rowCount >= 1) out.push(s);
  }
  return out.reverse();
}

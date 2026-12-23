// The DatasetIndex all selectors read (docs/core-api.md §6).
import { compileSeries } from './recurrence';
import type { SeriesCalc } from './recurrence';
import type { Dataset, Entry, Kind, LocalDate, Series, Tag } from './types';

export interface DatasetIndex {
  readonly dataset: Dataset;
  /** Every tag by id, INCLUDING archived and soft-deleted tags. */
  readonly tagsById: ReadonlyMap<string, Tag>;
  /** Live entries sorted by (date asc, createdAt asc, id asc). */
  readonly entries: readonly Entry[];
  /** Live series whose endDate is absent or >= startDate, sorted by id asc. */
  readonly series: readonly Series[];
  readonly earliestDate: LocalDate | null;
  readonly latestEntryDate: LocalDate | null;
}

function compareEntries(a: Entry, b: Entry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function buildIndex(dataset: Dataset): DatasetIndex {
  const tagsById = new Map<string, Tag>();
  for (const t of dataset.tags) tagsById.set(t.id, t);

  const entries = dataset.entries.filter((e) => e.deletedAt === undefined).sort(compareEntries);
  const series = dataset.series
    .filter((s) => s.deletedAt === undefined && (s.endDate === undefined || s.endDate >= s.startDate))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const first = entries[0];
  const last = entries[entries.length - 1];
  let earliest: LocalDate | null = first ? first.date : null;
  for (const s of series) if (earliest === null || s.startDate < earliest) earliest = s.startDate;

  return {
    dataset,
    tagsById,
    entries,
    series,
    earliestDate: earliest,
    latestEntryDate: last ? last.date : null,
  };
}

/** Index of the first entry with date >= d. */
export function lowerBound(entries: readonly Entry[], d: LocalDate): number {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((entries[mid] as Entry).date < d) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Index of the first entry with date > d. */
export function upperBound(entries: readonly Entry[], d: LocalDate): number {
  let lo = 0;
  let hi = entries.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((entries[mid] as Entry).date <= d) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Live entries with from <= date <= to, in index order. O(log n + k). */
export function entriesBetween(ix: DatasetIndex, from: LocalDate, to: LocalDate): readonly Entry[] {
  if (to < from) return [];
  return ix.entries.slice(lowerBound(ix.entries, from), upperBound(ix.entries, to));
}

/** Tag for display, or a placeholder if the id is unknown. Never throws. */
export function tagOf(ix: DatasetIndex, tagId: string, kind: Kind): Tag {
  return ix.tagsById.get(tagId) ?? { id: tagId, name: '', kind, order: Number.MAX_SAFE_INTEGER, updatedAt: 0 };
}

/** Internal per-index derived data for the range functions. */
export interface IndexCalc {
  /** ix.series pre-parsed. */
  readonly series: readonly SeriesCalc[];
  /** One slot per (kind, tagId) seen in live records. */
  readonly slots: readonly { readonly tagId: string; readonly kind: Kind }[];
  /** Slot of each ix.entries[i]. */
  readonly entrySlot: Int32Array;
  /** Slot of each ix.series[i]. */
  readonly seriesSlot: Int32Array;
}

const calcCache = new WeakMap<DatasetIndex, IndexCalc>();

/** Internal: derived data for the range functions, built once per index. */
export function indexCalc(ix: DatasetIndex): IndexCalc {
  let c = calcCache.get(ix);
  if (!c) {
    const slots: { tagId: string; kind: Kind }[] = [];
    const slotOf = new Map<string, number>();
    const slot = (tagId: string, kind: Kind): number => {
      const k = `${kind}:${tagId}`;
      let n = slotOf.get(k);
      if (n === undefined) {
        n = slots.length;
        slots.push({ tagId, kind });
        slotOf.set(k, n);
      }
      return n;
    };
    c = {
      series: ix.series.map(compileSeries),
      slots,
      entrySlot: Int32Array.from(ix.entries, (e) => slot(e.tagId, e.kind)),
      seriesSlot: Int32Array.from(ix.series, (x) => slot(x.tagId, x.kind)),
    };
    calcCache.set(ix, c);
  }
  return c;
}

/** Internal: the index's series pre-parsed, cached per index. */
export function seriesCalcs(ix: DatasetIndex): readonly SeriesCalc[] {
  return indexCalc(ix).series;
}

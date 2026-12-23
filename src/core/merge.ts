// Canonical serialisation and merge of two datasets (docs/core-api.md §13.1–13.2).
import type { Dataset, Entry, Series, Tag } from './types';

/** JSON with keys in ascending code-unit order, no whitespace, undefined values omitted. */
export function canonicalJson(record: Tag | Entry | Series): string {
  const rec = record as unknown as Record<string, unknown>;
  const keys = Object.keys(rec)
    .filter((k) => rec[k] !== undefined)
    .sort();
  let out = '{';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i] as string;
    if (i > 0) out += ',';
    out += `${JSON.stringify(k)}:${JSON.stringify(rec[k])}`;
  }
  return `${out}}`;
}

/** The winner of two versions of one record (same id). */
export function pickRecord<T extends Tag | Entry | Series>(a: T, b: T): T {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  const ad = a.deletedAt !== undefined;
  const bd = b.deletedAt !== undefined;
  if (ad !== bd) return ad ? a : b;
  return canonicalJson(b) > canonicalJson(a) ? b : a;
}

export interface MergeCounts {
  added: number;
  updated: number;
  unchanged: number;
}

export interface MergeResult {
  readonly dataset: Dataset;
  readonly counts: { tags: MergeCounts; entries: MergeCounts; series: MergeCounts };
}

function byId<T extends Tag | Entry | Series>(list: readonly T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const r of list) {
    const prev = m.get(r.id);
    m.set(r.id, prev === undefined ? r : pickRecord(prev, r));
  }
  return m;
}

function mergeList<T extends Tag | Entry | Series>(
  local: readonly T[],
  incoming: readonly T[],
): { list: T[]; counts: MergeCounts } {
  const out = byId(local);
  const counts: MergeCounts = { added: 0, updated: 0, unchanged: 0 };
  for (const inc of byId(incoming).values()) {
    const loc = out.get(inc.id);
    if (loc === undefined) {
      out.set(inc.id, inc);
      counts.added++;
      continue;
    }
    const win = pickRecord(loc, inc);
    if (win !== loc && canonicalJson(win) !== canonicalJson(loc)) {
      out.set(inc.id, win);
      counts.updated++;
    } else {
      counts.unchanged++;
    }
  }
  const list = [...out.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { list, counts };
}

/** Merges two datasets record by record (decisions #10). Never touches settings. */
export function mergeDatasets(local: Dataset, incoming: Dataset): MergeResult {
  const tags = mergeList(local.tags, incoming.tags);
  const entries = mergeList(local.entries, incoming.entries);
  const series = mergeList(local.series, incoming.series);
  return {
    dataset: { tags: tags.list, entries: entries.list, series: series.list },
    counts: { tags: tags.counts, entries: entries.counts, series: series.counts },
  };
}

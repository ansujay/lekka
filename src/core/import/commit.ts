// The commit plan for a reviewed Nudget import (BRIEF §9.3; docs/core-api.md §14.4).
import type { Dataset, EpochMs } from '../types';
import { isImportId } from './hash';
import type { ImportReview } from './review';
import { importDataset } from './review';

export interface ImportAdditions {
  /** The records to write. Empty when `refused`. */
  readonly additions: Dataset;
  /** Records of this import whose id is already present (live or deleted). */
  readonly alreadyPresent: number;
  /** Entries and series already in the app that came from a Nudget import (live or deleted). */
  readonly priorImport: number;
  /** True when `priorImport > 0`: a repeat is refused and nothing is written. */
  readonly refused: boolean;
}

/**
 * How many entries and series in `ds` came from a Nudget import (live or
 * soft-deleted), recognised by their content-derived ids (isImportId). The
 * UI calls this before offering the import.
 */
export function priorImportCount(ds: Pick<Dataset, 'entries' | 'series'>): number {
  let n = 0;
  for (const e of ds.entries) if (isImportId(e.id)) n++;
  for (const s of ds.series) if (isImportId(s.id)) n++;
  return n;
}

/**
 * The records to write in one transaction (after a snapshot).
 *
 * The import is one-time (BRIEF §9): if `existing` already holds any imported
 * entry or series, live or soft-deleted, the repeat is REFUSED and nothing is
 * written. Topping up from a later export cannot be done safely (a series
 * that has since ended, continued or begun would be wrong or doubled, and a
 * different time zone turns the same rows into different records). To import
 * again the user restores the pre-import snapshot first.
 *
 * Otherwise: every record of the reviewed import whose id is not already
 * present. A new tag whose id belongs to a soft-deleted tag is written again
 * (it revives the tag, so no record points at a deleted tag). All records get
 * `updatedAt = now`.
 */
export function importAdditions(review: ImportReview, existing: Dataset, now: EpochMs): ImportAdditions {
  const all = importDataset(review, now);
  const liveTagIds = new Set(existing.tags.filter((t) => t.deletedAt === undefined).map((t) => t.id));
  const entryIds = new Set(existing.entries.map((e) => e.id));
  const seriesIds = new Set(existing.series.map((s) => s.id));
  const tags = all.tags.filter((t) => !liveTagIds.has(t.id));
  const entries = all.entries.filter((e) => !entryIds.has(e.id));
  const series = all.series.filter((s) => !seriesIds.has(s.id));
  const alreadyPresent =
    all.tags.length - tags.length + (all.entries.length - entries.length) + (all.series.length - series.length);
  const priorImport = priorImportCount(existing);
  if (priorImport > 0) {
    return { additions: { tags: [], entries: [], series: [] }, alreadyPresent, priorImport, refused: true };
  }
  return { additions: { tags, entries, series }, alreadyPresent, priorImport, refused: false };
}

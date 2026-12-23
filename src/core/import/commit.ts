// The commit plan for a reviewed Nudget import (BRIEF §9.3; docs/core-api.md §14.4).
import type { Dataset, EpochMs } from '../types';
import type { ImportReview } from './review';
import { importDataset } from './review';

export interface ImportAdditions {
  /** The records to write: the import's records whose id is not already present. */
  readonly additions: Dataset;
  /** Records of the import that were already present (live or deleted) and are left alone. */
  readonly alreadyPresent: number;
}

/**
 * The records to write in one transaction (after a snapshot): every record
 * of the reviewed import whose id is not in `existing` (live or soft-deleted).
 * Ids are derived from file content, so importing the same files again adds
 * nothing, and never overwrites later edits or brings back deleted records.
 * All new records get `updatedAt = now`.
 */
export function importAdditions(review: ImportReview, existing: Dataset, now: EpochMs): ImportAdditions {
  const all = importDataset(review, now);
  const tagIds = new Set(existing.tags.map((t) => t.id));
  const entryIds = new Set(existing.entries.map((e) => e.id));
  const seriesIds = new Set(existing.series.map((s) => s.id));
  const tags = all.tags.filter((t) => !tagIds.has(t.id));
  const entries = all.entries.filter((e) => !entryIds.has(e.id));
  const series = all.series.filter((s) => !seriesIds.has(s.id));
  const alreadyPresent =
    all.tags.length - tags.length + (all.entries.length - entries.length) + (all.series.length - series.length);
  return { additions: { tags, entries, series }, alreadyPresent };
}

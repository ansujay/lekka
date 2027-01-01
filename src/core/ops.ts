// Pure record constructors and edits (docs/core-api.md §12.4).
import type { IdGen } from './clock';
import { addDays } from './dates';
import { emojiForName, normalizeTagName } from './tags';
import type { Dataset, Entry, EpochMs, Frequency, Kind, LocalDate, Paise, Place, Series, Tag } from './types';

export interface EntryInput {
  kind: Kind;
  tagId: string;
  amountMinor: Paise;
  date: LocalDate;
  memo?: string | undefined;
  savingsPct?: number | undefined;
}

export interface SeriesInput extends Omit<EntryInput, 'date'> {
  frequency: Frequency;
  startDate: LocalDate;
  endDate?: LocalDate | undefined;
}

/** A patch where a key present with value `undefined` removes that optional field. */
export type Patch<T> = { [K in keyof T]?: T[K] | undefined };

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** updatedAt for a changed record: strictly increases even if the clock stands still. */
function bump(prev: { readonly updatedAt: EpochMs }, now: EpochMs): EpochMs {
  return Math.max(now, prev.updatedAt + 1);
}

function assertAmount(a: number): void {
  if (!Number.isSafeInteger(a) || a < 1) throw new RangeError(`Bad amount: ${a}`);
}

function assertPct(p: number | undefined): void {
  if (p !== undefined && (!Number.isInteger(p) || p < 0 || p > 100)) throw new RangeError(`Bad savings %: ${p}`);
}

/**
 * Applies the §2.2 conventions to an optional memo/savingsPct pair in place:
 * memo trimmed and dropped when empty; savingsPct dropped for expenses and when 0.
 */
function normaliseOptional(r: { memo?: string; savingsPct?: number; kind: Kind }): void {
  if (r.memo !== undefined) {
    const m = r.memo.trim();
    if (m === '') delete r.memo;
    else r.memo = m;
  } else {
    delete r.memo;
  }
  if (r.kind === 'expense' || r.savingsPct === undefined || r.savingsPct === 0) delete r.savingsPct;
}

export function newEntry(input: EntryInput, now: EpochMs, idGen: IdGen): Entry {
  assertAmount(input.amountMinor);
  assertPct(input.savingsPct);
  const e: Mutable<Entry> = {
    id: idGen(),
    kind: input.kind,
    tagId: input.tagId,
    amountMinor: input.amountMinor,
    date: input.date,
    createdAt: now,
    updatedAt: now,
  };
  if (input.memo !== undefined) e.memo = input.memo;
  if (input.savingsPct !== undefined) e.savingsPct = input.savingsPct;
  normaliseOptional(e);
  return e;
}

export function newSeries(input: SeriesInput, now: EpochMs, idGen: IdGen): Series {
  assertAmount(input.amountMinor);
  assertPct(input.savingsPct);
  const s: Mutable<Series> = {
    id: idGen(),
    kind: input.kind,
    tagId: input.tagId,
    amountMinor: input.amountMinor,
    frequency: input.frequency,
    startDate: input.startDate,
    updatedAt: now,
  };
  if (input.endDate !== undefined) s.endDate = input.endDate;
  if (input.memo !== undefined) s.memo = input.memo;
  if (input.savingsPct !== undefined) s.savingsPct = input.savingsPct;
  normaliseOptional(s);
  return s;
}

/** order = 1 + the highest order among ALL tags of that kind (0 if none). Emoji from emojiForName unless given. */
export function newTag(
  input: { name: string; kind: Kind; emoji?: string | undefined },
  existing: readonly Tag[],
  now: EpochMs,
  idGen: IdGen,
): Tag {
  const name = normalizeTagName(input.name);
  if (name === '') throw new RangeError('Tag name is empty');
  let max = -1;
  for (const t of existing) if (t.kind === input.kind && t.order > max) max = t.order;
  const t: Mutable<Tag> = { id: idGen(), name, kind: input.kind, order: max + 1, updatedAt: now };
  const emoji = input.emoji !== undefined ? input.emoji : emojiForName(name);
  if (emoji !== undefined && emoji !== '') t.emoji = emoji;
  return t;
}

function applyPatch<T extends object>(target: Mutable<T>, patch: object, keys: readonly string[]): void {
  const rec = target as Record<string, unknown>;
  const p = patch as Record<string, unknown>;
  for (const k of keys) {
    if (!(k in p)) continue;
    const v = p[k];
    if (v === undefined) delete rec[k];
    else rec[k] = v;
  }
}

const ENTRY_KEYS = ['tagId', 'amountMinor', 'date', 'memo', 'savingsPct', 'place'] as const;
const ENTRY_REQUIRED = ['tagId', 'amountMinor', 'date'] as const;
const SERIES_KEYS = ['tagId', 'amountMinor', 'memo', 'savingsPct', 'frequency', 'startDate', 'endDate'] as const;
const SERIES_REQUIRED = ['tagId', 'amountMinor', 'frequency', 'startDate'] as const;

function stripUndefinedRequired(patch: object, required: readonly string[]): object {
  const p = { ...(patch as Record<string, unknown>) };
  for (const k of required) if (k in p && p[k] === undefined) delete p[k];
  return p;
}

/** What an edit can change. A place can be removed, not set: only placeEntry sets one. */
export type EntryPatch = Patch<Omit<EntryInput, 'kind'>> & { place?: undefined };

/** Applies a patch. A key present with value `undefined` removes that optional field. */
export function editEntry(e: Entry, patch: EntryPatch, now: EpochMs): Entry {
  const p = stripUndefinedRequired(patch, ENTRY_REQUIRED) as EntryPatch;
  if (p.amountMinor !== undefined) assertAmount(p.amountMinor);
  assertPct(p.savingsPct);
  const out: Mutable<Entry> = { ...e };
  applyPatch(out, p, ENTRY_KEYS);
  normaliseOptional(out);
  out.updatedAt = bump(e, now);
  return out;
}

/**
 * A well-formed place, or undefined. Rounded to 5 decimals (about a metre) and
 * whole metres, with its keys in canonical (ascending) order so that equal
 * places serialise alike.
 */
export function makePlace(lat: unknown, lng: unknown, acc: unknown): Place | undefined {
  if (typeof lat !== 'number' || typeof lng !== 'number' || typeof acc !== 'number') return undefined;
  if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180) || !(acc >= 0) || !Number.isFinite(acc)) return undefined;
  const r = (n: number): number => Math.round(n * 1e5) / 1e5 || 0;
  return { acc: Math.round(acc), lat: r(lat), lng: r(lng) };
}

/** Records where an entry was added. */
export function placeEntry(e: Entry, place: Place, now: EpochMs): Entry {
  return { ...e, place, updatedAt: bump(e, now) };
}

export function editSeries(s: Series, patch: Patch<Omit<SeriesInput, 'kind'>>, now: EpochMs): Series {
  const p = stripUndefinedRequired(patch, SERIES_REQUIRED) as Patch<Omit<SeriesInput, 'kind'>>;
  if (p.amountMinor !== undefined) assertAmount(p.amountMinor);
  assertPct(p.savingsPct);
  const out: Mutable<Series> = { ...s };
  applyPatch(out, p, SERIES_KEYS);
  normaliseOptional(out);
  out.updatedAt = bump(s, now);
  return out;
}

export function editTag(t: Tag, patch: { name?: string | undefined; emoji?: string | undefined }, now: EpochMs): Tag {
  const out: Mutable<Tag> = { ...t };
  if (patch.name !== undefined) {
    const name = normalizeTagName(patch.name);
    if (name === '') throw new RangeError('Tag name is empty');
    out.name = name;
  }
  if ('emoji' in patch) {
    if (patch.emoji === undefined || patch.emoji === '') delete out.emoji;
    else out.emoji = patch.emoji;
  }
  out.updatedAt = bump(t, now);
  return out;
}

/** Sets deletedAt = updatedAt = the bumped time. No-op (same object) if already deleted. */
export function softDelete<T extends Tag | Entry | Series>(r: T, now: EpochMs): T {
  if (r.deletedAt !== undefined) return r;
  const t = bump(r, now);
  return { ...r, deletedAt: t, updatedAt: t };
}

/** Undo: removes deletedAt and bumps updatedAt. No-op if not deleted. */
export function restoreDeleted<T extends Tag | Entry | Series>(r: T, now: EpochMs): T {
  if (r.deletedAt === undefined) return r;
  const out = { ...r } as Mutable<T>;
  delete out.deletedAt;
  out.updatedAt = bump(r, now);
  return out;
}

/** archivedAt = updatedAt = bumped time. No-op (same object) if already archived. */
export function archiveTag(t: Tag, now: EpochMs): Tag {
  if (t.archivedAt !== undefined) return t;
  const at = bump(t, now);
  return { ...t, archivedAt: at, updatedAt: at };
}

/** Removes archivedAt and bumps updatedAt. No-op (same object) if not archived. */
export function unarchiveTag(t: Tag, now: EpochMs): Tag {
  if (t.archivedAt === undefined) return t;
  const out: Mutable<Tag> = { ...t };
  delete out.archivedAt;
  out.updatedAt = bump(t, now);
  return out;
}

/**
 * Reorders the live tags of one kind. Listed ids first in the given order,
 * then unlisted tags of that kind in their current tag order. Returns only the
 * tags whose order changed, each with a bumped updatedAt.
 */
export function reorderTags(tags: readonly Tag[], kind: Kind, orderedIds: readonly string[], now: EpochMs): Tag[] {
  const live = tags.filter((t) => t.kind === kind && t.deletedAt === undefined);
  const byId = new Map(live.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const ordered: Tag[] = [];
  for (const id of orderedIds) {
    const t = byId.get(id);
    if (t && !seen.has(id)) {
      seen.add(id);
      ordered.push(t);
    }
  }
  const rest = live
    .filter((t) => !seen.has(t.id))
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: Tag[] = [];
  [...ordered, ...rest].forEach((t, i) => {
    if (t.order !== i) out.push({ ...t, order: i, updatedAt: bump(t, now) });
  });
  return out;
}

/** "From a date onward" (§7.5). */
export function splitSeries(
  s: Series,
  from: LocalDate,
  changes: { amountMinor?: Paise | undefined; frequency?: Frequency | undefined },
  now: EpochMs,
  idGen: IdGen,
): { ended: Series | null; created: Series | null; edited?: Series } {
  if (changes.amountMinor !== undefined) assertAmount(changes.amountMinor);
  const amountMinor = changes.amountMinor ?? s.amountMinor;
  const frequency = changes.frequency ?? s.frequency;
  if (from <= s.startDate) {
    return { ended: null, created: null, edited: { ...s, amountMinor, frequency, updatedAt: bump(s, now) } };
  }
  if (s.endDate !== undefined && from > s.endDate) {
    throw new RangeError(`Split date ${from} is after the series end ${s.endDate}`);
  }
  const ended: Series = { ...s, endDate: addDays(from, -1), updatedAt: bump(s, now) };
  const created: Mutable<Series> = {
    id: idGen(),
    kind: s.kind,
    tagId: s.tagId,
    amountMinor,
    frequency,
    startDate: from,
    updatedAt: now,
  };
  if (s.memo !== undefined) created.memo = s.memo;
  if (s.endDate !== undefined) created.endDate = s.endDate;
  if (s.savingsPct !== undefined) created.savingsPct = s.savingsPct;
  return { ended, created };
}

function upsertList<T extends { readonly id: string }>(list: readonly T[], changes: readonly T[] | undefined): readonly T[] {
  if (!changes || changes.length === 0) return list;
  const pending = new Map<string, T>();
  for (const c of changes) pending.set(c.id, c);
  const out: T[] = list.map((r) => {
    const c = pending.get(r.id);
    if (c === undefined) return r;
    pending.delete(r.id);
    return c;
  });
  for (const c of pending.values()) out.push(c);
  return out;
}

/** Dataset with these records inserted or replaced by id. */
export function upsert(
  ds: Dataset,
  changes: Partial<{ tags: readonly Tag[]; entries: readonly Entry[]; series: readonly Series[] }>,
): Dataset {
  return {
    tags: upsertList(ds.tags, changes.tags),
    entries: upsertList(ds.entries, changes.entries),
    series: upsertList(ds.series, changes.series),
  };
}

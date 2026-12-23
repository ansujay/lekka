// The import review model (BRIEF §9.3, decisions #8, #9; docs/core-api.md §14.3).
// Pure: the UI shows it, applies edits through the functions below, and
// commits with importAdditions (commit.ts).
import { isLocalDate, ymd } from '../dates';
import { figuresForRange } from '../figures';
import { buildIndex } from '../index-data';
import { multiplyDecimalToRupees, rescaleAmount } from '../money';
import { emojiForName, findTagByName } from '../tags';
import type { Dataset, Entry, EpochMs, Frequency, Kind, LocalDate, Money, Paise, Result, Series, Tag } from '../types';
import { FREQUENCIES } from '../types';
import type { ImportFlag } from './detect';
import { bestMidnightOffset, detectSeries } from './detect';
import { stableId } from './hash';
import type { ImportIssue, NudgetRow } from './parse';
import { parseNudgetFile, tagKey } from './parse';

/** A tag the imported records use: an existing one matched by name, or a new one. */
export interface ImportTag {
  readonly id: string;
  readonly kind: Kind;
  /** For a new tag: the first-seen casing in the file. For an existing tag: its name. */
  readonly name: string;
  readonly emoji?: string;
  /** Rows of the file that use it. */
  readonly uses: number;
  /** True when it matched a tag already in the app; nothing is created for it. */
  readonly existing: boolean;
  /** For a new tag, the order it will get (after the kind's existing tags). */
  readonly order: number;
}

/** An entry the import will create, before `updatedAt` is set at commit. */
export type ImportEntry = Omit<Entry, 'updatedAt'>;

export interface ImportFlagged {
  readonly entryId: string;
  readonly file: number;
  readonly line: number;
  readonly reason: ImportFlag;
}

export interface ImportSeries {
  /** Stable: derived from the detected group and never changed by edits. */
  readonly id: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly memo?: string;
  readonly frequency: Frequency;
  readonly amountMinor: Paise;
  readonly startDate: LocalDate;
  readonly endDate?: LocalDate;
  /** Income only; absent = 0 (decisions #8). */
  readonly savingsPct?: number;
  /** As detected: no end date. Review order uses this, so editing never reorders the list. */
  readonly active: boolean;
  /** Detected as a non-monthly item exported as monthly shares (pre-filled yearly). */
  readonly spread: boolean;
  /** The exported per-month figure, rounded to the paisa. */
  readonly monthlyAmountMinor: Paise;
  /** Rows the series replaces. */
  readonly rowCount: number;
  /** Where the first such row is, for display. */
  readonly file: number;
  readonly line: number;
  /** The detected values, for "reset". */
  readonly detected: {
    readonly frequency: Frequency;
    readonly amountMinor: Paise;
    readonly startDate: LocalDate;
    readonly endDate?: LocalDate;
  };
  /** Set once the user types an amount: later frequency changes rescale from it. */
  readonly typed?: { readonly frequency: Frequency; readonly amountMinor: Paise };
}

export interface ImportMonthTotals {
  /** 1st of the month. */
  readonly month: LocalDate;
  /** Lekka's figures for the month from the would-be imported data alone. */
  readonly income: Money;
  readonly spending: Money;
  /** Sum of the file's rows dated in the month (each rounded to the paisa): what the old app showed. */
  readonly fileIncome: Paise;
  readonly fileSpending: Paise;
}

/**
 * A check on the chosen time zone. The old app stamps repeating rows at local
 * midnight on the 1st; in the wrong zone few or none land there, no series
 * are found and those rows fall in the wrong month. `suspect` is true when a
 * fixed UTC offset puts more rows at midnight on the 1st than `tz` does; the
 * UI then warns and names the offset.
 */
export interface ImportTzCheck {
  /** Rows at local midnight on the 1st in the chosen zone. */
  readonly midnightFirstRows: number;
  /** The fixed UTC offset (minutes east) that puts the most rows there, and how many. */
  readonly bestOffsetMinutes: number;
  readonly bestOffsetRows: number;
  readonly suspect: boolean;
}

export interface ImportCounts {
  /** Valid data rows read. */
  readonly rows: number;
  /** One-off entries to create. */
  readonly entries: number;
  readonly series: number;
  readonly activeSeries: number;
  /** Distinct tags used. */
  readonly tags: number;
  /** Of which new. */
  readonly newTags: number;
  /** Lines not imported (issues with skipped = true). */
  readonly skippedLines: number;
}

export interface ImportReview {
  readonly tz: string;
  /** Kind of each given file (null = not a Nudget export), by index. */
  readonly files: readonly (Kind | null)[];
  readonly counts: ImportCounts;
  readonly firstDate: LocalDate | null;
  readonly lastDate: LocalDate | null;
  /** 1st of the newest month of any row. */
  readonly newestMonth: LocalDate | null;
  /** The month a series must reach to be active: `newestMonth`, capped at the month of `today`. */
  readonly referenceMonth: LocalDate | null;
  /**
   * 1st of the newest month with repeating (midnight-on-the-1st) rows. When
   * it is before `referenceMonth`, every series was detected as ended and the
   * UI says so (the user clears the end date of those still running).
   */
  readonly newestSeriesMonth: LocalDate | null;
  /** A check on `tz`; see ImportTzCheck. */
  readonly tzCheck: ImportTzCheck;
  /** Every tag used, most used first, then kind (expense first), then name. */
  readonly tags: readonly ImportTag[];
  /** Detected series: active first, then start date descending, then id. */
  readonly series: readonly ImportSeries[];
  /** One-off entries, in file order. */
  readonly entries: readonly ImportEntry[];
  readonly flagged: readonly ImportFlagged[];
  readonly issues: readonly ImportIssue[];
  /** How many months `monthly` shows. */
  readonly months: number;
  /** The last `months` months up to the newest month in the files, oldest first. */
  readonly monthly: readonly ImportMonthTotals[];
  /** File totals for every month that has rows, oldest first. */
  readonly fileMonthly: readonly { readonly month: LocalDate; readonly income: Paise; readonly spending: Paise }[];
}

export interface PlanOptions {
  /** IANA time zone the old app ran in (default in the UI: the device's). */
  readonly tz: string;
  /** Tags already in the app (e.g. seed tags from Start fresh): matched by name, not duplicated. */
  readonly existingTags: readonly Tag[];
  /**
   * The device's local date. Rows dated after its month (future-dated
   * entries) are then ignored when deciding which series are still active.
   * The UI always passes it; omitted = no cap.
   */
  readonly today?: LocalDate;
  /** Months of totals to show (default 6). */
  readonly months?: number;
}

const DEFAULT_MONTHS = 6;

/**
 * Parses the export files (any order; the header decides each file's kind),
 * detects series and builds the review. Never throws on bad data; throws
 * RangeError for an unknown time zone (a caller bug: the UI offers a list).
 */
export function planNudgetImport(files: readonly string[], opts: PlanOptions): ImportReview {
  const months = opts.months ?? DEFAULT_MONTHS;
  if (!Number.isSafeInteger(months) || months < 1) throw new RangeError(`Bad months: ${months}`);
  const issues: ImportIssue[] = [];
  const kinds: (Kind | null)[] = [];
  const rows: NudgetRow[] = [];
  const seen = new Set<Kind>();
  files.forEach((text, i) => {
    const parsed = parseNudgetFile(text, i);
    if (parsed.kind !== null && seen.has(parsed.kind)) {
      kinds.push(null);
      issues.push({ file: i, line: 1, code: 'duplicateFile', skipped: true, text: `A second ${parsed.kind} file` });
      return;
    }
    if (parsed.kind !== null) seen.add(parsed.kind);
    kinds.push(parsed.kind);
    issues.push(...parsed.issues);
    rows.push(...parsed.rows);
  });

  const det = detectSeries(rows, opts.tz, opts.today);
  const best = bestMidnightOffset(rows);

  // Tags: usage counts and first-seen casing per (kind, key).
  const tagInfo = new Map<string, { kind: Kind; name: string; uses: number; first: number }>();
  rows.forEach((r, i) => {
    const k = `${r.kind}\u0000${tagKey(r.tagName)}`;
    const t = tagInfo.get(k);
    if (t) t.uses++;
    else tagInfo.set(k, { kind: r.kind, name: r.tagName, uses: 1, first: i });
  });
  const maxOrder: Record<Kind, number> = { expense: -1, income: -1 };
  for (const t of opts.existingTags) {
    if (t.deletedAt === undefined && t.order > maxOrder[t.kind]) maxOrder[t.kind] = t.order;
  }
  const byUse = [...tagInfo.values()].sort(
    (a, b) => b.uses - a.uses || (a.kind === b.kind ? 0 : a.kind === 'expense' ? -1 : 1) || compareText(a.name, b.name),
  );
  const tags: ImportTag[] = [];
  const tagIdOf = new Map<string, string>();
  for (const t of byUse) {
    const key = `${t.kind}\u0000${tagKey(t.name)}`;
    const found = findTagByName(opts.existingTags, t.kind, t.name);
    if (found) {
      tags.push({
        id: found.id,
        kind: t.kind,
        name: found.name,
        ...(found.emoji !== undefined ? { emoji: found.emoji } : {}),
        uses: t.uses,
        existing: true,
        order: found.order,
      });
      tagIdOf.set(key, found.id);
    } else {
      const id = stableId('tag', [t.kind, tagKey(t.name)]);
      const emoji = emojiForName(t.name);
      maxOrder[t.kind] += 1;
      tags.push({
        id,
        kind: t.kind,
        name: t.name,
        ...(emoji !== undefined ? { emoji } : {}),
        uses: t.uses,
        existing: false,
        order: maxOrder[t.kind],
      });
      tagIdOf.set(key, id);
    }
  }
  const tagIdFor = (kind: Kind, name: string): string => tagIdOf.get(`${kind}\u0000${tagKey(name)}`) as string;

  // Entry ids: content + ordinal among identical rows (in file order).
  const ordinals = new Map<string, number>();
  const entryIdOf = new Map<NudgetRow, string>();
  for (const r of rows) {
    // Parsed values, not the exported text: '950' and '950.00', or '+0000' and 'Z', are the same row.
    const content = [r.kind, r.instant, r.amountMinor, tagKey(r.tagName), r.memo ?? ''];
    const ck = content.join('\u0000');
    const n = ordinals.get(ck) ?? 0;
    ordinals.set(ck, n + 1);
    entryIdOf.set(r, stableId('entry', [...content, n]));
  }

  const entries: ImportEntry[] = [];
  const flagged: ImportFlagged[] = [];
  const oneOffs = [...det.oneOffs].sort((a, b) => a.row.file - b.row.file || a.row.line - b.row.line);
  for (const o of oneOffs) {
    const r = o.row;
    const id = entryIdOf.get(r) as string;
    entries.push({
      id,
      kind: r.kind,
      tagId: tagIdFor(r.kind, r.tagName),
      amountMinor: r.amountMinor,
      date: o.date,
      createdAt: r.instant,
      ...(r.memo !== undefined ? { memo: r.memo } : {}),
    });
    if (o.flag !== undefined) flagged.push({ entryId: id, file: r.file, line: r.line, reason: o.flag });
  }

  const series: ImportSeries[] = det.series.map((s) => {
    const first = s.rows[0] as NudgetRow;
    const id = stableId('series', [s.kind, s.tagKey, s.memo ?? '', s.monthlyAmountMinor, s.startDate, s.lane]);
    let frequency: Frequency = 'monthly';
    let amountMinor = s.monthlyAmountMinor;
    if (s.spread && s.spreadAmountText !== undefined) {
      frequency = 'yearly';
      amountMinor = multiplyDecimalToRupees(s.spreadAmountText, 12) ?? rescaleAmount(amountMinor, 'monthly', 'yearly');
      if (amountMinor < 100) amountMinor = 100;
    }
    const detected = {
      frequency,
      amountMinor,
      startDate: s.startDate,
      ...(s.endDate !== undefined ? { endDate: s.endDate } : {}),
    };
    return {
      id,
      kind: s.kind,
      tagId: tagIdFor(s.kind, first.tagName),
      ...(s.memo !== undefined ? { memo: s.memo } : {}),
      ...detected,
      active: s.endDate === undefined,
      spread: s.spread,
      monthlyAmountMinor: s.monthlyAmountMinor,
      rowCount: s.rows.length,
      file: first.file,
      line: first.line,
      detected,
    };
  });
  series.sort(
    (a, b) =>
      (a.active === b.active ? 0 : a.active ? -1 : 1) ||
      compareText(b.startDate, a.startDate) ||
      compareText(a.id, b.id),
  );

  // File totals per month (what the old app showed).
  const fileByMonth = new Map<string, { income: number; spending: number }>();
  for (const { row: r, date } of det.local) {
    const month = `${date.slice(0, 7)}-01`;
    let t = fileByMonth.get(month);
    if (!t) fileByMonth.set(month, (t = { income: 0, spending: 0 }));
    if (r.kind === 'income') t.income += r.amountMinor;
    else t.spending += r.amountMinor;
  }
  const fileMonthly = [...fileByMonth.entries()]
    .sort((a, b) => compareText(a[0], b[0]))
    .map(([month, t]) => ({ month: month as LocalDate, income: t.income, spending: t.spending }));

  const base = {
    tz: opts.tz,
    files: kinds,
    counts: {
      rows: rows.length,
      entries: entries.length,
      series: series.length,
      activeSeries: series.filter((s) => s.active).length,
      tags: tags.length,
      newTags: tags.filter((t) => !t.existing).length,
      skippedLines: issues.filter((i) => i.skipped).length,
    },
    firstDate: det.firstDate,
    lastDate: det.lastDate,
    newestMonth: det.newestMonth,
    referenceMonth: det.referenceMonth,
    newestSeriesMonth: det.newestSeriesMonth,
    tzCheck: {
      midnightFirstRows: det.candidateRows,
      bestOffsetMinutes: best.offsetMinutes,
      bestOffsetRows: best.rows,
      suspect: best.rows > det.candidateRows,
    },
    tags,
    series,
    entries,
    flagged,
    issues,
    months,
    monthly: [] as ImportMonthTotals[],
    fileMonthly,
  };
  return { ...base, monthly: importMonthlyTotals(base, months) };
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The import's records as a dataset (no existing data), every record with `updatedAt = now`. */
export function importDataset(review: Pick<ImportReview, 'tags' | 'entries' | 'series'>, now: EpochMs): Dataset {
  const tags: Tag[] = review.tags
    .filter((t) => !t.existing)
    .map((t) => ({
      id: t.id,
      name: t.name,
      ...(t.emoji !== undefined ? { emoji: t.emoji } : {}),
      kind: t.kind,
      order: t.order,
      updatedAt: now,
    }));
  const entries: Entry[] = review.entries.map((e) => ({ ...e, updatedAt: now }));
  const series: Series[] = review.series.map((s) => seriesRecord(s, now));
  return { tags, entries, series };
}

function seriesRecord(s: ImportSeries, now: EpochMs): Series {
  return {
    id: s.id,
    kind: s.kind,
    tagId: s.tagId,
    amountMinor: s.amountMinor,
    ...(s.memo !== undefined ? { memo: s.memo } : {}),
    frequency: s.frequency,
    startDate: s.startDate,
    ...(s.endDate !== undefined ? { endDate: s.endDate } : {}),
    ...(s.kind === 'income' && s.savingsPct !== undefined && s.savingsPct > 0 ? { savingsPct: s.savingsPct } : {}),
    updatedAt: now,
  };
}

/**
 * Monthly income and spending of the would-be import (BRIEF §9.3), next to
 * the file's own monthly totals. `months` = how many months up to the newest
 * month in the files; omitted = every month from the first.
 */
export function importMonthlyTotals(
  review: Pick<ImportReview, 'tags' | 'entries' | 'series' | 'fileMonthly'>,
  months?: number,
): ImportMonthTotals[] {
  const all = review.fileMonthly;
  const last = all[all.length - 1];
  if (!last) return [];
  const firstAll = (all[0] as (typeof all)[number]).month;
  let from = firstAll;
  if (months !== undefined) {
    const { y, m } = ymd(last.month);
    const mi = y * 12 + (m - 1) - (months - 1);
    const candidate = `${String(Math.floor(mi / 12)).padStart(4, '0')}-${String((mi % 12) + 1).padStart(2, '0')}-01`;
    if (candidate > from) from = candidate as LocalDate;
  }
  const ds = importDataset(review, 0);
  const figs = figuresForRange(buildIndex(ds), 'M', from, last.month);
  const fileBy = new Map(all.map((f) => [f.month as string, f]));
  return figs.map((f) => {
    const file = fileBy.get(f.period.start);
    return {
      month: f.period.start,
      income: f.income,
      spending: f.spending,
      fileIncome: file?.income ?? 0,
      fileSpending: file?.spending ?? 0,
    };
  });
}

export interface ImportSeriesPatch {
  /** Rescales the amount, keeping the yearly total (rescaleAmount). */
  readonly frequency?: Frequency;
  /** Applied after `frequency`; later frequency changes rescale from it. */
  readonly amountMinor?: Paise;
  readonly startDate?: LocalDate | string;
  /** `null` removes the end date (ongoing). */
  readonly endDate?: LocalDate | string | null;
  /** Income only, integer 0–100; 0 removes it. */
  readonly savingsPct?: number;
}

export type ImportEditError =
  | 'unknownSeries'
  | 'unknownTag'
  | 'existingTag'
  | 'badFrequency'
  | 'badAmount'
  | 'badDate'
  | 'endBeforeStart'
  | 'badSavingsPct'
  | 'savingsOnExpense';

/** The amount a series gets at `to`, rescaled from the typed amount or else the exported figure. */
function amountAt(s: ImportSeries, to: Frequency): Paise {
  if (s.typed) return rescaleAmount(s.typed.amountMinor, s.typed.frequency, to);
  if (to === s.detected.frequency) return s.detected.amountMinor;
  // From the exact exported monthly figure: yearly ₹360 (₹30 a month) → quarterly ₹90.
  return rescaleAmount(s.monthlyAmountMinor, 'monthly', to);
}

/** Applies a review edit to one series. Ids never change. Monthly totals are recomputed. */
export function editImportSeries(
  review: ImportReview,
  id: string,
  patch: ImportSeriesPatch,
): Result<ImportReview, ImportEditError> {
  const idx = review.series.findIndex((s) => s.id === id);
  const s = review.series[idx];
  if (!s) return fail('unknownSeries');
  let next: ImportSeries = s;
  if (patch.frequency !== undefined && patch.frequency !== s.frequency) {
    if (!FREQUENCIES.includes(patch.frequency)) return fail('badFrequency');
    next = { ...next, frequency: patch.frequency, amountMinor: amountAt(s, patch.frequency) };
  }
  if (patch.amountMinor !== undefined) {
    if (!Number.isSafeInteger(patch.amountMinor) || patch.amountMinor < 1) return fail('badAmount');
    next = { ...next, amountMinor: patch.amountMinor, typed: { frequency: next.frequency, amountMinor: patch.amountMinor } };
  }
  if (patch.startDate !== undefined) {
    if (!isLocalDate(patch.startDate)) return fail('badDate');
    next = { ...next, startDate: patch.startDate };
  }
  if (patch.endDate !== undefined) {
    if (patch.endDate === null) {
      const { endDate: _drop, ...rest } = next;
      void _drop;
      next = rest;
    } else {
      if (!isLocalDate(patch.endDate)) return fail('badDate');
      next = { ...next, endDate: patch.endDate };
    }
  }
  if (next.endDate !== undefined && next.endDate < next.startDate) return fail('endBeforeStart');
  if (patch.savingsPct !== undefined) {
    if (s.kind !== 'income') return fail('savingsOnExpense');
    if (!Number.isInteger(patch.savingsPct) || patch.savingsPct < 0 || patch.savingsPct > 100) return fail('badSavingsPct');
    if (patch.savingsPct === 0) {
      const { savingsPct: _drop, ...rest } = next;
      void _drop;
      next = rest;
    } else next = { ...next, savingsPct: patch.savingsPct };
  }
  const series = review.series.slice();
  series[idx] = next;
  const updated = { ...review, series };
  return { ok: true, value: { ...updated, monthly: importMonthlyTotals(updated, review.months) } };
}

/** Sets or removes (undefined or '') the emoji of a NEW tag. */
export function editImportTag(
  review: ImportReview,
  id: string,
  patch: { readonly emoji?: string | undefined },
): Result<ImportReview, ImportEditError> {
  const idx = review.tags.findIndex((t) => t.id === id);
  const t = review.tags[idx];
  if (!t) return fail('unknownTag');
  if (t.existing) return fail('existingTag');
  const emoji = patch.emoji?.trim();
  const { emoji: _drop, ...rest } = t;
  void _drop;
  const tags = review.tags.slice();
  tags[idx] = emoji ? { ...rest, emoji } : rest;
  return { ok: true, value: { ...review, tags } };
}

function fail(e: ImportEditError): { ok: false; errors: ImportEditError[] } {
  return { ok: false, errors: [e] };
}

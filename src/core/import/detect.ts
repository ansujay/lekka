// Rebuilding repeating series from Nudget rows (BRIEF §9.2, decisions #7,
// docs/core-api.md §14.2). General rules only: nothing here is keyed to a
// particular memo, tag or amount.
import { daysInMonth, epochDayFromYmd, fromEpochDay, fromYmd, localDateTimeInZone, ymd } from '../dates';
import { significantDecimals } from '../money';
import type { EpochMs, Kind, LocalDate, Paise } from '../types';
import type { NudgetRow } from './parse';
import { tagKey } from './parse';

/** Why a one-off entry is shown for checking in review. */
export type ImportFlag =
  /** At local midnight but not on the 1st: may be a repeating item Nudget stamped oddly. */
  | 'midnightNotFirst'
  /** A lone midnight-on-the-1st row in the newest month: may be a series that has just begun. */
  | 'singleInNewestMonth'
  /** The exported amount has more than two decimals (a share of a non-monthly item?); rounded to the paisa. */
  | 'fractionalAmount';

/** A row with its local wall-clock reading. */
export interface LocalRow {
  readonly row: NudgetRow;
  readonly date: LocalDate;
  /** True when the local time is exactly 00:00:00. */
  readonly midnight: boolean;
}

export interface DetectedOneOff {
  readonly row: NudgetRow;
  readonly date: LocalDate;
  readonly flag?: ImportFlag;
}

export interface DetectedSeries {
  readonly kind: Kind;
  /** Case-insensitive tag identity (tagKey). */
  readonly tagKey: string;
  readonly memo?: string;
  /** The group's amount, rounded to the paisa (decisions #7). */
  readonly monthlyAmountMinor: Paise;
  /** 1st of the first month. */
  readonly startDate: LocalDate;
  /** 1st of the last month. */
  readonly lastMonth: LocalDate;
  /** Absent when the run reaches the newest month in the files; otherwise the last day of its last month. */
  readonly endDate?: LocalDate;
  /** Parallel-series index within the group (identical items in the same months). */
  readonly lane: number;
  /** Any row has more than two decimals: a non-monthly item exported as a monthly share. */
  readonly spread: boolean;
  /** For spread series: the most precise exported amount string (most decimals, first such row). */
  readonly spreadAmountText?: string;
  /** The rows the series replaces, one per month, in month order. */
  readonly rows: readonly NudgetRow[];
}

export interface Detection {
  /** Every row with its local reading, in input order. */
  readonly local: readonly LocalRow[];
  readonly oneOffs: readonly DetectedOneOff[];
  readonly series: readonly DetectedSeries[];
  /** 1st of the newest local month of any row, or null when there are no rows. */
  readonly newestMonth: LocalDate | null;
  readonly firstDate: LocalDate | null;
  readonly lastDate: LocalDate | null;
}

const DAY_MS = 86_400_000;

/**
 * Converts instants to local wall-clock readings in `tz`, calling Intl about
 * once per UTC day touched instead of once per row. The zone's UTC offset is
 * read at each UTC midnight; when it is the same at both ends of a day, the
 * whole day uses it (no zone changes its offset twice within 24 hours).
 * Otherwise (a transition inside the day) each instant is converted exactly.
 * Instants are whole seconds (Nudget timestamps have no fractions).
 */
export function zoneReader(tz: string): (instant: EpochMs) => { date: LocalDate; midnight: boolean } {
  const offsets = new Map<number, number>();
  const offsetAt = (t: EpochMs): number => {
    let o = offsets.get(t);
    if (o === undefined) {
      const l = localDateTimeInZone(t, tz);
      const { y, m, d } = ymd(l.date);
      o = epochDayFromYmd(y, m, d) * DAY_MS + (l.hour * 3600 + l.minute * 60 + l.second) * 1000 - Math.floor(t / 1000) * 1000;
      offsets.set(t, o);
    }
    return o;
  };
  return (instant) => {
    const start = Math.floor(instant / DAY_MS) * DAY_MS;
    const a = offsetAt(start);
    const off = a === offsetAt(start + DAY_MS) ? a : offsetAt(instant);
    const local = Math.floor(instant / 1000) * 1000 + off;
    const day = Math.floor(local / DAY_MS);
    return { date: fromEpochDay(day), midnight: local - day * DAY_MS === 0 };
  };
}

/** Local wall-clock readings of every row in `tz`. */
export function localizeRows(rows: readonly NudgetRow[], tz: string): LocalRow[] {
  const read = zoneReader(tz);
  return rows.map((row) => {
    const v = read(row.instant);
    return { row, date: v.date, midnight: v.midnight };
  });
}

function monthIndex(d: LocalDate): number {
  const { y, m } = ymd(d);
  return y * 12 + (m - 1);
}

function monthStart(ix: number): LocalDate {
  return fromYmd(Math.floor(ix / 12), (ix % 12) + 1, 1);
}

function monthEnd(ix: number): LocalDate {
  const y = Math.floor(ix / 12);
  const m = (ix % 12) + 1;
  return fromYmd(y, m, daysInMonth(y, m));
}

/** Group key for candidate rows: kind, tag (case-insensitive), memo, amount to the paisa. */
export function groupKey(kind: Kind, tag: string, memo: string | undefined, amountMinor: Paise): string {
  return `${kind}\u0000${tagKey(tag)}\u0000${memo ?? ''}\u0000${amountMinor}`;
}

/**
 * Splits rows into series and one-off entries.
 *
 * 1. Candidate = local time exactly 00:00:00 on the 1st of a month. Midnight
 *    on another day is a one-off flagged `midnightNotFirst`.
 * 2. Candidates are grouped by (kind, tag, memo, amount to the paisa).
 * 3. Within a group, lane i holds the months with more than i rows, so
 *    identical items in the same months form parallel series. Each lane is
 *    split into maximal runs of consecutive months (a gap splits a series).
 * 4. A run of two or more months is a monthly series from the 1st of its
 *    first month; open-ended if it reaches the newest month in the files,
 *    else ending on the last day of its last month. A run of one month is a
 *    one-off on the 1st (flagged `singleInNewestMonth` in the newest month).
 * 5. A series with any row of more than two decimals is `spread`.
 */
export function detectSeries(rows: readonly NudgetRow[], tz: string): Detection {
  const local = localizeRows(rows, tz);
  let newest = -Infinity;
  let firstDate: LocalDate | null = null;
  let lastDate: LocalDate | null = null;
  for (const l of local) {
    const mi = monthIndex(l.date);
    if (mi > newest) newest = mi;
    if (firstDate === null || l.date < firstDate) firstDate = l.date;
    if (lastDate === null || l.date > lastDate) lastDate = l.date;
  }

  const oneOffs: DetectedOneOff[] = [];
  const groups = new Map<string, LocalRow[]>();
  for (const l of local) {
    const isFirst = l.date.endsWith('-01');
    if (l.midnight && isFirst) {
      const k = groupKey(l.row.kind, l.row.tagName, l.row.memo, l.row.amountMinor);
      const g = groups.get(k);
      if (g) g.push(l);
      else groups.set(k, [l]);
    } else if (l.midnight) {
      oneOffs.push({ row: l.row, date: l.date, flag: 'midnightNotFirst' });
    } else {
      oneOffs.push(plainOneOff(l));
    }
  }

  const series: DetectedSeries[] = [];
  for (const g of groups.values()) {
    const byMonth = new Map<number, LocalRow[]>();
    for (const l of g) {
      const mi = monthIndex(l.date);
      const list = byMonth.get(mi);
      if (list) list.push(l);
      else byMonth.set(mi, [l]);
    }
    const months = [...byMonth.keys()].sort((a, b) => a - b);
    let maxCount = 0;
    for (const list of byMonth.values()) maxCount = Math.max(maxCount, list.length);
    for (let lane = 0; lane < maxCount; lane++) {
      const laneMonths = months.filter((m) => (byMonth.get(m) as LocalRow[]).length > lane);
      let runStart = 0;
      for (let i = 1; i <= laneMonths.length; i++) {
        if (i < laneMonths.length && (laneMonths[i] as number) === (laneMonths[i - 1] as number) + 1) continue;
        const run = laneMonths.slice(runStart, i);
        runStart = i;
        const runRows = run.map((m) => (byMonth.get(m) as LocalRow[])[lane] as LocalRow);
        if (runRows.length === 1) {
          const only = runRows[0] as LocalRow;
          const single = run[0] === newest;
          oneOffs.push(single ? { row: only.row, date: only.date, flag: 'singleInNewestMonth' } : plainOneOff(only));
        } else {
          series.push(makeSeries(runRows, run, lane, newest));
        }
      }
    }
  }

  return {
    local,
    oneOffs,
    series,
    newestMonth: Number.isFinite(newest) ? monthStart(newest) : null,
    firstDate,
    lastDate,
  };
}

function plainOneOff(l: LocalRow): DetectedOneOff {
  const dec = significantDecimals(l.row.amountText) ?? 0;
  return dec > 2 ? { row: l.row, date: l.date, flag: 'fractionalAmount' } : { row: l.row, date: l.date };
}

function makeSeries(runRows: readonly LocalRow[], run: readonly number[], lane: number, newest: number): DetectedSeries {
  const first = (runRows[0] as LocalRow).row;
  const firstMonth = run[0] as number;
  const lastMonth = run[run.length - 1] as number;
  let spreadText: string | undefined;
  let bestDec = 2;
  for (const l of runRows) {
    const dec = significantDecimals(l.row.amountText) ?? 0;
    if (dec > bestDec) {
      bestDec = dec;
      spreadText = l.row.amountText;
    }
  }
  return {
    kind: first.kind,
    tagKey: tagKey(first.tagName),
    ...(first.memo !== undefined ? { memo: first.memo } : {}),
    monthlyAmountMinor: first.amountMinor,
    startDate: monthStart(firstMonth),
    lastMonth: monthStart(lastMonth),
    ...(lastMonth === newest ? {} : { endDate: monthEnd(lastMonth) }),
    lane,
    spread: spreadText !== undefined,
    ...(spreadText !== undefined ? { spreadAmountText: spreadText } : {}),
    rows: runRows.map((l) => l.row),
  };
}

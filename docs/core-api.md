# Core module contract (`src/core/`)

Status: **frozen for Phase 2**, revised once at the Phase 2 gate review (see
[Revisions](#revisions) at the end; each change is marked **R1**–**R12**; **R13** finalised the import contract in Phase 7 and **R14** is its architect review; **R17** adds `nextOccurrenceOnOrAfter`; **R18** records the import UI gate). This is the contract between the implementer
and the independent tester of the pure TypeScript core. It turns
[BRIEF.md](../BRIEF.md) §5, §6, §7.4, §9 and §10 and
[decisions.md](decisions.md) into exact types, signatures and numbers.

Where this file and the brief disagree, the brief and decisions win and this
file has a bug: report it, do not pick one silently. Where the brief is
silent, this file decides, and each such choice is marked **(contract
decision)**. The few that the owner may want to overrule are repeated in
[§17](#17-questions-for-owner).

Rules for the whole module:

- No DOM, React, IndexedDB, `localStorage`, `fetch`, `crypto` or timers.
  `Date` is used only as specified in [§3](#3-dates-datests) and
  [§2.3](#23-clock-and-ids-clockts). `Intl` is allowed (formatting, time zones).
- No hidden inputs. The current time and new ids are always passed in.
  Nothing calls `Date.now()`, `new Date()` with no arguments or
  `crypto.randomUUID()` except `systemClock()`.
- All functions are pure and never mutate their arguments. Returned objects
  and arrays are treated as immutable by callers.
- TypeScript strict, no `any`, no enums (string unions only), named exports
  only. `src/core/index.ts` re-exports everything below.
- Invalid arguments that a correct caller can never produce (a malformed
  `LocalDate`, an unknown period key) throw `RangeError`. Bad *data* (backup
  files, import files) never throws: it returns a result with errors.

---

## 1. Module layout

| File | Contents |
| --- | --- |
| `types.ts` | All shared types in [§2](#2-types-typests) |
| `clock.ts` | `Clock`, `Moment`, `momentOf`, `fixedClock`, `systemClock`, `IdGen` |
| `money.ts` | Paise helpers, savings split, rounding, formatting, decimal parsing |
| `dates.ts` | `LocalDate` arithmetic, month clamping, time-zone conversion |
| `periods.ts` | Six period types, keys, navigation, fraction remaining |
| `recurrence.ts` | Occurrence dates, occurrence/share mode, contributions |
| `index-data.ts` | `buildIndex` and the `DatasetIndex` all selectors read |
| `figures.ts` | Figures for a period and for a run of periods, per tag |
| `averages.ts` | Averages per decisions #3 |
| `projections.ts` | Projections per §6.4, comparison direction |
| `insights.ts` | Insights screen model: summary, highlight and tag cards, chart data |
| `history.ts` | History row model, filters, search, grouping |
| `tags.ts` | Seed tags, emoji table, tag ordering and lookups |
| `ops.ts` | Pure record constructors and edits (create, edit, delete, split series) |
| `merge.ts` | `canonicalJson` ([§13.1](#131-canonical-serialisation)) and merge of two datasets (decisions #10) |
| `backup.ts` | Backup schema v1: serialise, parse, validate, replace |
| `csv.ts` | CSV export |
| `import/` | Nudget import (§9): parse, series detection, review model, commit plan, stable ids. Contract in [§14](#14-nudget-import-import) (final, R13, R14) |
| `index.ts` | Re-exports |

Tests live beside the code as `*.test.ts`: `*.spec.test.ts` are the
independent tester's (written from this contract and the brief only),
`*.impl.test.ts` are the implementer's. Their shared builders live in
`__spec__/` and `test-support/`; those two folders and all test files are
outside `tsconfig.core.json` (they import vitest) and are type-checked by the
app `tsconfig.json`.

Property tests **must be awaited**: `await fc.assert(...)`. In fast-check 5
`fc.assert` reports a failure by rejecting a promise, so a bare call passes
whatever the property does. ESLint rejects the bare form (**R12**).

---

## 2. Types (`types.ts`)

### 2.1 Primitives

```ts
/** A local calendar date, exactly `YYYY-MM-DD`, always a real date. */
export type LocalDate = string & { readonly __brand: 'LocalDate' };

/** Milliseconds since the Unix epoch (UTC). Always an integer. */
export type EpochMs = number;

/** A STORED amount: a positive safe integer number of paise (₹1 = 100). */
export type Paise = number;

/**
 * A DERIVED amount in paise: any finite number, may be fractional or negative
 * (shares, averages, projections, under/over). Never rounded inside core
 * (decisions #14). Round only with `roundRupees` / `formatMoney` for display.
 */
export type Money = number;

export type Kind = 'expense' | 'income';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type PeriodType = 'D' | 'W' | '2W' | 'M' | '3M' | 'Y';

export const PERIOD_TYPES: readonly PeriodType[]; // ['D','W','2W','M','3M','Y']
export const FREQUENCIES: readonly Frequency[];   // ['daily','weekly','monthly','quarterly','yearly']

export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly E[] };
```

`Paise` and `Money` are plain `number` aliases, not brands; the names document
intent. `LocalDate` is branded, so a raw string must pass through
`toLocalDate` / `asLocalDate`.

Because `LocalDate` is zero-padded ISO, **dates compare correctly with the
ordinary string operators** (`<`, `<=`, `===`). That is the only supported
comparison; do not convert to `Date` to compare.

### 2.2 Records

```ts
export interface Tag {
  readonly id: string;
  readonly name: string;          // trimmed, non-empty
  readonly emoji?: string;        // absent means no emoji; never ''
  readonly kind: Kind;
  readonly order: number;         // integer; sort key within a kind
  readonly archivedAt?: EpochMs;  // present means archived
  readonly updatedAt: EpochMs;
  readonly deletedAt?: EpochMs;   // present means soft-deleted
}

export interface Entry {          // a one-off transaction
  readonly id: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly amountMinor: Paise;    // integer >= 1
  readonly date: LocalDate;
  readonly createdAt: EpochMs;
  readonly place?: Place;                     // { acc, lat, lng }: where it was added (decisions #35)
  readonly memo?: string;         // trimmed; absent when empty
  readonly savingsPct?: number;   // income only; integer 0..100; absent = 0
  readonly updatedAt: EpochMs;
  readonly deletedAt?: EpochMs;
}

export interface Series {         // a repeating transaction
  readonly id: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly amountMinor: Paise;    // integer >= 1, per occurrence
  readonly memo?: string;
  readonly frequency: Frequency;
  readonly startDate: LocalDate;  // first occurrence; the anchor
  readonly endDate?: LocalDate;   // inclusive; absent = ongoing
  readonly savingsPct?: number;   // income only
  readonly updatedAt: EpochMs;
  readonly deletedAt?: EpochMs;
}

export type HistoryGrouping = 'date' | 'tag';
export type HistoryView = 'all' | 'nonRecurring' | 'recurring';

export interface Settings {
  readonly currencySymbol: string;            // default '₹'
  readonly theme: 'system' | 'light' | 'dark';// default 'system'
  readonly palette?: Palette;                 // colour theme; absent: 'lekka'
  readonly saveLocation?: boolean;            // absent: off
  readonly submitOnTag: boolean;              // default true
  readonly historyGrouping: HistoryGrouping;  // default 'date'
  readonly historyView: HistoryView;          // default 'all'
  readonly lastBackupAt: EpochMs | null;      // default null
  readonly deviceId: string;
}

/** The three synced collections. Includes soft-deleted records. Any order. */
export interface Dataset {
  readonly tags: readonly Tag[];
  readonly entries: readonly Entry[];
  readonly series: readonly Series[];
}

export const EMPTY_DATASET: Dataset;
export function defaultSettings(deviceId: string): Settings;
```

Conventions for all records **(contract decision)**:

- Optional fields are **absent**, never `undefined`-valued, `null` or `''`.
  `ops.ts` and `parseBackup` both normalise to this, so canonical
  serialisation ([§13.1](#131-canonical-serialisation)) is stable.
- All timestamps are `EpochMs` integers.
- `savingsPct` is an integer 0–100, and is absent on every expense record.
  An income record with split 0 omits it.
- `entry.kind` / `series.kind` equals the kind of the tag it points to. Core
  calculations use the **record's** kind, never the tag's.
- "Live" means `deletedAt` is absent.

### 2.3 Clock and ids (`clock.ts`)

```ts
/**
 * The device clock. All three readings are in the DEVICE's local time zone;
 * core never asks which zone that is.
 */
export interface Clock {
  /** Current instant. */
  now(): EpochMs;
  /** The device's local calendar date. */
  today(): LocalDate;
  /**
   * Fraction of the local day already elapsed:
   * (ms since local midnight) / 86_400_000, in [0, 1).
   * 00:00 → 0, 12:00 → 0.5, 18:00 → 0.75.
   * On a DST-change day the value is still wall-clock ms / 86_400_000,
   * clamped to [0, 1). (India has no DST; this is only for robustness.)
   */
  dayFraction(): number;
  /** IANA zone name if known, for display and as the import default. */
  readonly tz?: string;
}

/** One consistent reading of the clock. Calculations take this, not a Clock. */
export interface Moment {
  readonly now: EpochMs;
  readonly today: LocalDate;
  readonly dayFraction: number; // [0, 1)
}

/** Reads the clock once. If `today()` changes during the read (midnight), reads again. */
export function momentOf(clock: Clock): Moment;

/** A clock frozen at the given reading, for tests. dayFraction defaults to 0. */
export function fixedClock(today: string, dayFraction?: number, now?: EpochMs): Clock;

/**
 * The real clock. Uses `new Date()` and its LOCAL getters
 * (getFullYear/getMonth/getDate/getHours/...). `tz` comes from
 * `Intl.DateTimeFormat().resolvedOptions().timeZone`.
 * This is the only function in core that reads the real time.
 */
export function systemClock(): Clock;

/** Returns a new unique id. The app passes `() => crypto.randomUUID()`. */
export type IdGen = () => string;
```

`fixedClock('2026-12-23', 0.5)` is the reading used by the worked examples.
If `now` is omitted, `fixedClock` uses UTC midnight of `today` plus
`dayFraction × 86_400_000`, rounded to an integer.

---

## 3. Dates (`dates.ts`)

Representation **(contract decision)**: a `LocalDate` is converted to an
integer **epoch day** = `Date.UTC(y, m − 1, d) / 86_400_000` (days since
1970-01-01). All date arithmetic is integer arithmetic on epoch days, done in
UTC so that no device time zone or DST rule can affect it. `new Date(y, m, d)`
and every local-time `Date` getter are forbidden in this file (except through
`Intl` in `localDateTimeInZone`).

**Supported range (R1).** Core supports dates from `MIN_DATE` (1900-01-01) to
`MAX_DATE` (2999-12-31) inclusive, the same range `isLocalDate` accepts. Every
function that returns a `LocalDate` either returns one inside the range or
throws `RangeError`; none returns a date outside it. That covers `fromYmd`,
`fromEpochDay`, `addDays`, `addMonthsClamped`, `occurrenceDate` and all period
functions. A **period** is supported only when it lies wholly inside the
range, so `nextPeriod` of the last period of a type, `prevPeriod` of the
first, and `periodContaining('W' | '2W', …)` for a week that straddles either
bound throw. `periodsBetween` never steps past the period containing `to`, so
a range that ends on `MAX_DATE` works. Generated test dates should stay well
inside the range (the suites use 1901–2990 at the widest) unless the test is
about the bounds.

```ts
export const MIN_DATE: LocalDate; // '1900-01-01'
export const MAX_DATE: LocalDate; // '2999-12-31'

/** True for a syntactically exact `YYYY-MM-DD` that is a real calendar date, years 1900–2999. */
export function isLocalDate(s: string): s is LocalDate;
/** Validates and brands. Throws RangeError if not `isLocalDate`. */
export function toLocalDate(s: string): LocalDate;

export function ymd(d: LocalDate): { y: number; m: number; d: number }; // m is 1..12
/** Builds a date; throws RangeError if it is not a real date (no overflow wrapping). */
export function fromYmd(y: number, m: number, d: number): LocalDate;

export function epochDay(d: LocalDate): number;      // 2026-12-23 → 20810; 1970-01-01 → 0
/** Throws RangeError for a non-integer or a day outside MIN_DATE … MAX_DATE. */
export function fromEpochDay(n: number): LocalDate;
export function addDays(d: LocalDate, n: number): LocalDate;   // n may be negative
/** Whole days from `a` to `b`: positive when b is later. diffDays(d, d) = 0. */
export function diffDays(a: LocalDate, b: LocalDate): number;
/** Days in the inclusive range; 0 if `to < from`. daysInclusive(d, d) = 1. */
export function daysInclusive(from: LocalDate, to: LocalDate): number;

/** ISO weekday: 1 = Monday … 7 = Sunday. 2026-12-23 → 3. */
export function isoWeekday(d: LocalDate): number;
export function isLeapYear(y: number): boolean;
export function daysInMonth(y: number, m: number): number; // m is 1..12

/**
 * The date `n` months after `anchor` (n may be negative), keeping the
 * ANCHOR's day of month and clamping to the last day of a shorter month.
 * addMonthsClamped('2026-01-31', 1) = '2026-02-28'
 * addMonthsClamped('2026-01-31', 2) = '2026-03-31'   (not the 28th)
 * addMonthsClamped('2028-02-29', 12) = '2029-02-28'
 */
export function addMonthsClamped(anchor: LocalDate, n: number): LocalDate;

export function minDate(a: LocalDate, b: LocalDate): LocalDate;
export function maxDate(a: LocalDate, b: LocalDate): LocalDate;

/**
 * Wall-clock date and time of an instant in an IANA time zone, using
 * Intl.DateTimeFormat (formatToParts, hourCycle 'h23', gregory calendar).
 * Throws RangeError for an unknown zone. Used by the importer only.
 * localDateTimeInZone(Date.UTC(2026,1,28,18,30,0), 'Asia/Kolkata')
 *   = { date: '2026-03-01', hour: 0, minute: 0, second: 0 }
 */
export function localDateTimeInZone(
  instant: EpochMs, tz: string,
): { date: LocalDate; hour: number; minute: number; second: number };
```

---

## 4. Periods (`periods.ts`)

```ts
export interface Period {
  readonly type: PeriodType;
  readonly start: LocalDate;  // first day, inclusive
  readonly end: LocalDate;    // last day, inclusive
  /** `${type}:${start}`, e.g. 'M:2026-12-01', '2W:2026-12-21', 'Y:2026-01-01'. */
  readonly key: string;
}
```

Two `Period` values for the same period are structurally equal; compare by
`key`. Within one type, keys sort chronologically as strings.

### 4.1 Definitions

| Type | Start | End |
| --- | --- | --- |
| `D` | the date | the date |
| `W` | the Monday on or before the date | start + 6 |
| `2W` | see below | see below |
| `M` | 1st of the month | last day of the month |
| `3M` | 1 Jan, 1 Apr, 1 Jul or 1 Oct | 31 Mar, 30 Jun, 30 Sep or 31 Dec |
| `Y` | 1 Jan | 31 Dec |

**Fortnights (decisions #1).** Let `M1(y)` be the first Monday on or after
1 January of year `y`. The *fortnight-year* of a date `d` is `y = year(d)` if
`d >= M1(year(d))`, otherwise `year(d) − 1`. Within fortnight-year `y`:

```
k     = floor(diffDays(M1(y), d) / 14)          // 0-based index
start = M1(y) + 14·k
end   = min(start + 13, M1(y + 1) − 1)
```

`M1(y+1) − M1(y)` is 364 days (26 full fortnights) or 371 days (26 full
fortnights then a 7-day **stub**, `k = 26`). Fortnights therefore tile the
calendar with no gaps or overlaps, every fortnight starts on a Monday, and
days before the first Monday of a year fall in the previous year's last
fortnight.

Reference values (tests must include these):

| Year | 1 Jan | `M1` | Weeks | Stub fortnight |
| --- | --- | --- | --- | --- |
| 2024 | Mon | 2024-01-01 | 53 | 2024-12-30 … 2025-01-05 |
| 2025 | Wed | 2025-01-06 | 52 | none |
| 2026 | Thu | 2026-01-05 | 52 | none |
| 2027 | Fri | 2027-01-04 | 52 | none |
| 2028 | Sat | 2028-01-03 | 52 | none |
| 2029 | Mon | 2029-01-01 | 53 | 2029-12-31 … 2030-01-06 |
| 2030 | Tue | 2030-01-07 | 52 | none |

### 4.2 Functions

```ts
/** The period of `type` that contains `date`. */
export function periodContaining(type: PeriodType, date: LocalDate): Period;
/** The period immediately before/after: periodContaining(type, start − 1) / (type, end + 1). */
export function prevPeriod(p: Period): Period;
export function nextPeriod(p: Period): Period;
/** Parses a key. Throws RangeError if malformed or if the date is not that type's period start. */
export function periodFromKey(key: string): Period;
export function periodKey(type: PeriodType, date: LocalDate): string; // = periodContaining(...).key

/** Number of days in the period (1, 7, 14 or 7 for a stub, 28–31, 90–92, 365–366). */
export function periodDays(p: Period): number;
export function periodContains(p: Period, date: LocalDate): boolean;

/**
 * Every period of `type` from the one containing `from` to the one containing
 * `to`, ascending. Empty if `to` is before the start of `from`'s period.
 */
export function periodsBetween(type: PeriodType, from: LocalDate, to: LocalDate): Period[];

/** Brief §6.1, constants: D 365, W 365/7, 2W 365/14, M 12, 3M 4, Y 1. Never varies by year. */
export function periodsPerYear(type: PeriodType): number;

/**
 * Weight of this particular period relative to a nominal period of its type.
 * D, W, M, 3M, Y: always 1. 2W: periodDays(p) / 14, so 1 for a full fortnight
 * and 0.5 for a stub (decisions #1: "7/14 of a fortnight").
 */
export function periodWeight(p: Period): number;

/**
 * Fraction of the period still remaining, by the clock (§6.4).
 *   elapsedDays = diffDays(p.start, m.today) + m.dayFraction
 *   result      = clamp((periodDays(p) − elapsedDays) / periodDays(p), 0, 1)
 * So: 1 if today is before the period, 0 if after; for D it is 1 − dayFraction.
 * Every day counts as equal length (no DST adjustment).
 */
export function fractionRemaining(p: Period, m: Moment): number;

/** -1 if the period ends before today, 0 if it contains today, 1 if it starts after today. */
export function periodPosition(p: Period, today: LocalDate): -1 | 0 | 1;
```

`periodsPerYear('2W')` is `365/14` for every fortnight, stub included; the
stub is handled only by `periodWeight`.

---

## 5. Recurrence (`recurrence.ts`)

### 5.1 Occurrences

Occurrence `n` (n = 0, 1, 2, …) of a series falls on:

| Frequency | Date of occurrence `n` |
| --- | --- |
| daily | `addDays(startDate, n)` |
| weekly | `addDays(startDate, 7n)` |
| monthly | `addMonthsClamped(startDate, n)` |
| quarterly | `addMonthsClamped(startDate, 3n)` |
| yearly | `addMonthsClamped(startDate, 12n)` |

Clamping is always computed **from the start date, never from the previous
occurrence**, so a series started on the 31st is on the 31st again in every
31-day month. An occurrence exists only if its date `<= endDate` (when
`endDate` is present). A series with `endDate < startDate` has no occurrences
and no shares. Soft-deleted series are the caller's concern: these functions
do not look at `deletedAt`.

```ts
/** Date of occurrence n (n >= 0), ignoring endDate. */
export function occurrenceDate(s: Series, n: number): LocalDate;

/**
 * All occurrence dates d with from <= d <= to (and d <= endDate), ascending.
 * Must not iterate from startDate: find the first index arithmetically, so the
 * cost is O(number returned), not O(age of the series).
 */
export function occurrencesBetween(s: Series, from: LocalDate, to: LocalDate): LocalDate[];
export function countOccurrences(s: Series, from: LocalDate, to: LocalDate): number;

/**
 * The first occurrence on or after `date` (one falling on `date` counts), or
 * null when the series ends before it. (R17)
 */
export function nextOccurrenceOnOrAfter(s: Series, date: LocalDate): LocalDate | null;

/** Days in [from, to] on which the series is active, i.e. within [startDate, endDate ?? ∞]. */
export function activeDays(s: Series, from: LocalDate, to: LocalDate): number;
```

### 5.2 Occurrence or share

Lengths are ranked `D 0 < W 1 < 2W 2 < M 3 < 3M 4 < Y 5` for periods and
`daily 0, weekly 1, monthly 3, quarterly 4, yearly 5` for frequencies (no
frequency has rank 2). A period **counts occurrences** when
`rank(period) >= rank(frequency)`, otherwise it **takes a share**.

| | D | W | 2W | M | 3M | Y |
| --- | --- | --- | --- | --- | --- | --- |
| daily | occ | occ | occ | occ | occ | occ |
| weekly | share | occ | occ | occ | occ | occ |
| monthly | share | share | share | occ | occ | occ |
| quarterly | share | share | share | share | occ | occ |
| yearly | share | share | share | share | share | occ |

```ts
export type ContributionMode = 'occurrence' | 'share';
export function contributionMode(f: Frequency, t: PeriodType): ContributionMode;

/** Brief §6.2, constants: daily 365, weekly 365/7, monthly 12, quarterly 4, yearly 1. */
export function occurrencesPerYear(f: Frequency): number;

/**
 * The share of a series for a whole nominal period of this type, ignoring
 * start/end dates and stubs:
 *   amountMinor × occurrencesPerYear(frequency) / periodsPerYear(type)
 * Defined for any pair, but only meaningful where the mode is 'share'.
 */
export function nominalShare(amountMinor: Paise, f: Frequency, t: PeriodType): Money;

/**
 * A series' contribution to a period, in paise at full precision.
 *
 * mode 'occurrence':
 *   amountMinor × countOccurrences(s, p.start, p.end)
 *   (always an integer; includes occurrences later than today)
 *
 * mode 'share':
 *   nominalShare(amountMinor, frequency, p.type)
 *     × periodWeight(p)
 *     × activeDays(s, p.start, p.end) / periodDays(p)
 *
 * Returns 0 when the series has no occurrence / no active day in the period.
 * Ignores deletedAt, kind and savingsPct.
 */
export function seriesContribution(s: Series, p: Period): Money;
```

Consequences worth knowing (tests should assert them):

- For `D`, `W` and `2W` the share formula reduces to
  `amountMinor × occurrencesPerYear × activeDays / 365`, stub or not. A stub
  fortnight in which the series is active throughout gets exactly half a full
  fortnight's share.
- For `M` and `3M` the share is `amount × occurrencesPerYear / 12` (or `/ 4`)
  times the fraction of the month's (quarter's) days on which the series is
  active. February and March get the same full share.
- A share depends only on the active interval, not on where occurrences fall.
  A yearly series contributes its share to every month from `startDate`
  onward, including months long before the next occurrence, and it keeps
  contributing to future periods for as long as it has no `endDate`.
- Shares use 365 always (decisions #2). Shares over a longer span need not add
  up to the occurrence total.
- The evaluation order of the multiplications is not specified. Tests compare
  derived amounts with an absolute tolerance of `1e-6` paise, never with
  `toBe`. Occurrence-mode contributions and sums of stored amounts are exact
  integers and are compared exactly.

---

## 6. Index (`index-data.ts`)

All selectors read a `DatasetIndex`, built once per dataset change. The UI
memoises selectors on the identity of the index.

```ts
export interface DatasetIndex {
  readonly dataset: Dataset;
  /** Every tag by id, INCLUDING archived and soft-deleted tags. */
  readonly tagsById: ReadonlyMap<string, Tag>;
  /** Live entries sorted by (date asc, createdAt asc, id asc). */
  readonly entries: readonly Entry[];
  /** Live series whose endDate is absent or >= startDate, sorted by id asc. */
  readonly series: readonly Series[];
  /**
   * Earliest date across all live data: min of every live entry's `date` and
   * every indexed series' `startDate`. null when there is neither.
   */
  readonly earliestDate: LocalDate | null;
  /** Latest live entry date, or null. (Series are not considered.) */
  readonly latestEntryDate: LocalDate | null;
}

export function buildIndex(dataset: Dataset): DatasetIndex;

/** Live entries with from <= date <= to, in index order. Binary search; O(log n + k). */
export function entriesBetween(ix: DatasetIndex, from: LocalDate, to: LocalDate): readonly Entry[];

/**
 * Tag for display. Falls back to a placeholder
 * { id, name: '', kind, order: Number.MAX_SAFE_INTEGER, updatedAt: 0 } if the
 * id is unknown (cannot happen with validated data; never throws).
 */
export function tagOf(ix: DatasetIndex, tagId: string, kind: Kind): Tag;
```

### 6.1 What counts

| Record state | Figures, averages, History, Insights | Entry screen chips | Backup | Merge | CSV |
| --- | --- | --- | --- | --- | --- |
| Soft-deleted entry or series | **excluded** | – | included | included | excluded |
| Entry or series whose tag is archived | **included** (tag shows normally) | – | included | included | included |
| Entry or series whose tag is soft-deleted | **included**; the tag is treated as archived | – | included | included | included, with the tag's name |
| Archived tag | shown wherever it has activity | hidden | included | included | included, `archived = true` |
| Soft-deleted tag | shown only if live records still point to it | hidden | included | included | excluded |

A live record can point to a soft-deleted tag only after a merge (one device
deleted an unused tag while another used it). Core never drops such a record
from any total.

---

## 7. Figures (`figures.ts`)

```ts
export interface Figures {
  /** §6.3. Contributions of income series + one-off incomes dated in the period. */
  readonly income: Money;
  /** Allotted budget: each income item × (100 − savingsPct) / 100. */
  readonly budget: Money;
  /** Contributions of expense series + one-off expenses dated in the period. */
  readonly spending: Money;
  /** One-off expenses only. Always an integer. */
  readonly variableSpending: Money;
  /** budget − spending. Positive = under budget, negative = over. */
  readonly underOver: Money;
  /** income − spending. */
  readonly savings: Money;
}

export interface TagFigures {
  readonly tagId: string;
  readonly kind: Kind;       // kind of the records summed, see below
  /** Series contributions + one-offs for this tag. */
  readonly total: Money;
  /**
   * One-offs only, for EITHER kind (R2): an income tag's `variable` is the sum
   * of its one-off incomes in the period. Only expense tags' `variable` feeds
   * `variableSpending` and projections.
   */
  readonly variable: Money;
}

export interface PeriodFigures extends Figures {
  readonly period: Period;
  /**
   * One element per (tagId, kind) whose total in the period is > 0.
   * Tags with nothing in the period are absent.
   * Order: unspecified. Look up with `tagFigures`.
   */
  readonly byTag: readonly TagFigures[];
}

/** Figures for one period. Must run in O(log n + entries in period + series). */
export function figuresForPeriod(ix: DatasetIndex, p: Period): PeriodFigures;

/**
 * Figures for every period of `type` from the one containing `from` to the
 * one containing `to`, ascending. Equal to mapping figuresForPeriod over
 * periodsBetween(type, from, to), but computed in one sweep.
 */
export function figuresForRange(
  ix: DatasetIndex, type: PeriodType, from: LocalDate, to: LocalDate,
): PeriodFigures[];

/** The tag's figures in `f`, or zeros (kind 'expense') if absent. */
export function tagFigures(f: PeriodFigures, tagId: string, kind?: Kind): TagFigures;

export const ZERO_FIGURES: Figures;
```

Exact rules:

- A one-off is "dated in the period" when `p.start <= entry.date <= p.end`.
  This holds for **future-dated** one-offs too (decisions #4): an expense
  dated the 30th counts in this month's spending on the 23rd.
- A series contributes `seriesContribution(series, p)` to income or spending
  according to `series.kind`. For the current period this is the whole
  period's amount, not a to-date portion.
- Budget applies the split per item, to contributions as well:
  `contribution × (100 − (savingsPct ?? 0)) / 100`.
- `variableSpending` never includes any series contribution, in any period
  type, even a daily series in D view.
- Only live records are counted. Tag state is irrelevant ([§6.1](#61-what-counts)).
- Figures do not depend on the clock. Any period, past or future, can be asked for.
- `byTag` is keyed by tag id and record kind. With valid data each tag has one
  kind, so there is one element per tag.
- Identities that always hold (to `1e-6`): `underOver = budget − spending`;
  `savings = income − spending`; `Σ byTag(expense).total = spending`;
  `Σ byTag(income).total = income`; `Σ byTag(expense).variable = variableSpending`.
- `tagFigures` / `tagAverage` with `kind` omitted return the first element
  with that tag id; with valid data there is only one.

The Transactions header shows
`figuresForPeriod(ix, periodContaining('M', today)).underOver`, the same call
the Insights Budget card makes in M view (decisions #5).

---

## 8. Averages (`averages.ts`)

```ts
export interface TagAverage {
  readonly tagId: string;
  readonly kind: Kind;
  readonly total: Money;
  readonly variable: Money;
}

export interface Averages {
  readonly type: PeriodType;
  /** Number of periods averaged. 0 means "no average" (decisions #3). */
  readonly count: number;
  /** First and last period averaged; null when count is 0. */
  readonly first: Period | null;
  readonly last: Period | null;
  /** Mean of each measure over the `count` periods; null when count is 0. */
  readonly figures: Figures | null;
  /** One element per tag that has a contribution in at least one averaged period. */
  readonly byTag: readonly TagAverage[];
}

/**
 * Averages for a period type as of `today`.
 *
 * Periods averaged: every period of `type` from
 *   first = periodContaining(type, ix.earliestDate)
 * through
 *   last  = prevPeriod(periodContaining(type, today)),
 * inclusive. `first` is included even though the data starts part-way through
 * it. If ix.earliestDate is null, or `first` is the current period or later,
 * count is 0.
 *
 * Each measure's average is (sum over those periods) / count. Periods with no
 * activity count as zeros. `underOver` and `savings` averages are the means
 * of the per-period values (equal to avg budget − avg spending, etc.).
 *
 * Per-tag averages use the SAME periods and the SAME count: a tag that first
 * appears later is averaged with zeros for the earlier periods.
 */
export function averages(ix: DatasetIndex, type: PeriodType, today: LocalDate): Averages;

/** The tag's average, or zeros if absent. Returns zeros when count is 0. */
export function tagAverage(a: Averages, tagId: string, kind?: Kind): TagAverage;
```

`averages` depends on `today` only through the current period's key. Core
keeps the last result per `(index, type)` and returns it again while the
current period's key is unchanged (R15), so `insights` and `chartPoints`, which
call it, do **not** recompute averages on the once-a-minute tick: only the
projection moves. An index is immutable, so the cached value is exactly what
a fresh call would return; callers must treat it as read-only (it is typed
`readonly`).

"Earliest record" uses live records only: deleting the oldest entry moves the
starting period.

---

## 9. Projections (`projections.ts`)

```ts
export interface Projection {
  readonly fractionRemaining: number;
  /** spending + avg.variableSpending × fractionRemaining (avg treated as 0 when count is 0). */
  readonly spending: Money;
  /** = actual income. No extrapolation. */
  readonly income: Money;
  /** = actual budget (allotted). */
  readonly budget: Money;
  /** budget − projected spending. */
  readonly underOver: Money;
  /** income − projected spending. */
  readonly savings: Money;
}

/**
 * Projection for a period.
 * `fraction` is normally fractionRemaining(current.period, moment). For a past
 * period it is 0 and the projection equals the actuals.
 */
export function project(current: PeriodFigures, avg: Averages, fraction: number): Projection;

/**
 * Per-tag projection.
 * Expense tag: tagFigures(current).total + tagAverage(avg).variable × fraction.
 * Income tag: its actual total.
 */
export function projectTag(
  current: PeriodFigures, avg: Averages, tagId: string, kind: Kind, fraction: number,
): Money;

export type Direction = 'up' | 'down' | 'flat' | 'none';

/**
 * Direction of `value` against `average` for the arrow icon.
 * 'none' when average is null (no complete previous period: neutral arrow and
 * the comparison sentence is hidden). Otherwise compares the two values AS
 * DISPLAYED, i.e. roundRupees(value) against roundRupees(average):
 * greater → 'up', smaller → 'down', equal → 'flat'.
 */
export function direction(value: Money, average: Money | null): Direction;
```

"Spending so far" in §6.4 is the period's full `spending` figure: all
repeating contributions for the period plus every one-off dated in it,
including future-dated ones (decisions #4). With `count = 0` the projection
equals the actual (decisions #3).

---

## 10. Insights model (`insights.ts`)

Assembles what the Insights screen shows for the **current** period of a
type. Wording, icons and colours are the UI's job.

```ts
export type SummaryMeasure = 'budget' | 'spending' | 'income' | 'savings';

export interface SummaryCard {
  readonly measure: SummaryMeasure;
  /** Headline. For 'budget' this is the actual underOver (decisions #5). */
  readonly actual: Money;
  /** For the sentence. For 'budget' this is the projected underOver. */
  readonly projected: Money;
  /** Average of the same measure ('budget' → average underOver); null if none. */
  readonly average: Money | null;
  /** direction(projected, average). */
  readonly direction: Direction;
}

export interface TagCard {
  readonly tagId: string;
  readonly actual: Money;       // tag total this period (repeating included)
  readonly variable: Money;
  readonly projected: Money;    // projectTag
  readonly average: Money | null; // tag's average TOTAL; null when count is 0
  readonly direction: Direction;  // direction(projected, average)
}

export interface Highlights {
  /** Expense tag with the highest variable spending this period, if any is > 0. */
  readonly mostSpendy: { tagId: string; variable: Money; share: number } | null;
  /** Expense tag whose projected total is furthest BELOW its average total. */
  readonly biggestDrop: { tagId: string; projected: Money; average: Money; change: Money } | null;
  /** Expense tag whose projected total is furthest ABOVE its average total. */
  readonly biggestJump: { tagId: string; projected: Money; average: Money; change: Money } | null;
}

export interface InsightsModel {
  readonly period: Period;
  readonly figures: PeriodFigures;
  readonly averages: Averages;
  readonly projection: Projection;
  /** Always four, in this order: budget, spending, income, savings. */
  readonly summary: readonly SummaryCard[];
  readonly highlights: Highlights;
  /** Expense tags with total > 0 this period, in tag order (§12.2). Archived tags included. */
  readonly tagCards: readonly TagCard[];
}

export function insights(ix: DatasetIndex, type: PeriodType, m: Moment): InsightsModel;

export interface ChartPoint {
  readonly period: Period;
  readonly figures: PeriodFigures;
  /** Present only on the current period: its Projection. */
  readonly projection?: Projection;
}

/**
 * Chart data: the last `maxBars` periods of `type` ending with the current
 * one, ascending, but never starting before the period containing
 * ix.earliestDate. Always at least the current period: with no data, with
 * `maxBars < 1`, or when the earliest data is later than the current period
 * (a series that starts in the future), the result is the current period
 * alone, with its (zero) figures and its projection (R9). The UI picks the
 * measure (or a tag's total via tagFigures) and draws the average line from
 * `averages`.
 */
export function chartPoints(
  ix: DatasetIndex, type: PeriodType, m: Moment, maxBars: number,
): ChartPoint[];
```

Rules **(contract decisions where the brief is silent)**:

- `mostSpendy.share = tag variable / figures.variableSpending` (0–1). Ties go
  to the earlier tag in tag order. `null` when `variableSpending` is 0.
- `change = projected − average` using the tag's **total** (repeating
  included). Candidates are expense tags with a contribution in the current
  period or in any averaged period. `biggestDrop` is the most negative change,
  `biggestJump` the most positive; a candidate qualifies only if
  `|roundRupees(change)| >= 1`. Ties go to the earlier tag in tag order. Both
  are `null` when `averages.count` is 0.
- Comparisons use the **projection**, not the amount so far, because a
  part-finished period is otherwise always "down" on a full-period average.

---

## 11. History (`history.ts`)

### 11.1 Rows

```ts
export interface HistoryQuery {
  readonly grouping: HistoryGrouping;   // 'date' | 'tag'
  readonly view: HistoryView;           // 'all' | 'nonRecurring' | 'recurring'
  readonly search: string;              // '' or whitespace-only means no search
}

interface RowBase {
  /** Stable React key, unique within a card. */
  readonly key: string;
  readonly kind: Kind;
  readonly tagId: string;
  readonly memo?: string;
  /** What the row contributes to the card total, in paise. */
  readonly amount: Money;
}

/** A one-off entry. key = `e:${entryId}`. amount = entry.amountMinor. */
export interface EntryRow extends RowBase {
  readonly type: 'entry';
  readonly entryId: string;
  readonly date: LocalDate;
  readonly createdAt: EpochMs;
}

/**
 * One occurrence of a series, at its full amount, on its own date.
 * key = `o:${seriesId}:${date}`. Used when contributionMode is 'occurrence'.
 */
export interface OccurrenceRow extends RowBase {
  readonly type: 'occurrence';
  readonly seriesId: string;
  readonly date: LocalDate;
  readonly frequency: Frequency;
}

/**
 * A series' share of this period. key = `s:${seriesId}`.
 * Used when contributionMode is 'share'. amount = seriesContribution(series, period).
 * The UI's second line shows seriesAmount and frequency ("₹499 yearly").
 */
export interface ShareRow extends RowBase {
  readonly type: 'share';
  readonly seriesId: string;
  readonly seriesAmount: Paise;
  readonly frequency: Frequency;
}

export type HistoryRow = EntryRow | OccurrenceRow | ShareRow;
```

Which rows a period has, before filtering:

1. One `EntryRow` per live entry dated in the period.
2. For each indexed series in **occurrence** mode for this period type: one
   `OccurrenceRow` per occurrence dated in the period (future ones included).
   Never combined: a monthly series in Y view is twelve rows.
3. For each indexed series in **share** mode: one `ShareRow` if its
   contribution is `> 0` (it has at least one active day in the period),
   otherwise nothing.

Filters, applied in this order:

- **View.** `nonRecurring` keeps `EntryRow`s only. `recurring` keeps
  `OccurrenceRow`s and `ShareRow`s only. `all` keeps everything.
- **Search** (decisions #6). Let `q = search.trim().toLowerCase()`. If `q` is
  empty, nothing is filtered. Otherwise a row is kept when
  `(memo ?? '').toLowerCase().includes(q)` or the **current** name of its tag
  (`tagOf(...).name.toLowerCase()`) includes `q`. `q` is one substring; it is
  not split into words. Series rows match on the series' memo and tag.

### 11.2 Cards

```ts
export interface HistoryCardSummary {
  readonly period: Period;
  /** Σ amount of the kept income rows. */
  readonly income: Money;
  /** Σ amount of the kept expense rows. */
  readonly spending: Money;
  /**
   * Number of kept rows (a share row counts 1). Always >= 1 in what
   * `historySummaries` returns; may be 0 on a `historyCard` (R8).
   */
  readonly rowCount: number;
}

/**
 * One summary per period of `type` that has at least one kept row, NEWEST
 * FIRST. Periods considered run from
 *   newest = the later of periodContaining(type, today) and
 *            periodContaining(type, ix.latestEntryDate)
 * back to
 *   oldest = periodContaining(type, ix.earliestDate).
 * Periods with no kept row are omitted. Empty array when there is no data,
 * and when `oldest` is later than `newest` (the only data is a series that
 * starts after both today and the latest one-off; see §17 question 4) (R9).
 * Computed in one sweep; this is what the virtualised list is built from.
 */
export function historySummaries(
  ix: DatasetIndex, type: PeriodType, q: HistoryQuery, today: LocalDate,
): HistoryCardSummary[];

export interface HistoryDay {
  readonly date: LocalDate;
  readonly rows: readonly (EntryRow | OccurrenceRow)[];
}

export interface RepeatingGroup {
  readonly count: number;              // rows.length, >= 1
  readonly income: Money;              // Σ income share rows
  readonly spending: Money;            // Σ expense share rows
  readonly rows: readonly ShareRow[];
}

export interface HistoryDateCard extends HistoryCardSummary {
  readonly grouping: 'date';
  /** All kept share rows, collapsed by default in the UI. null when there are none. */
  readonly repeating: RepeatingGroup | null;
  /** Newest date first; only dates with at least one row. */
  readonly days: readonly HistoryDay[];
}

export interface HistoryTagGroup {
  readonly tagId: string;
  readonly kind: Kind;
  readonly total: Money;
  /**
   * total / card.income × 100 for income groups, total / card.spending × 100
   * for expense groups: a percentage of the totals currently shown. Full
   * precision (the UI rounds). 0 if the denominator is 0.
   */
  readonly percent: number;
  /** Share rows first, then dated rows newest first. */
  readonly rows: readonly HistoryRow[];
}

export interface HistoryTagCard extends HistoryCardSummary {
  readonly grouping: 'tag';
  /** Income groups first, then expense groups; each by total descending. */
  readonly tags: readonly HistoryTagGroup[];
}

export type HistoryCard = HistoryDateCard | HistoryTagCard;

/**
 * The full card for one period, ANY period: it need not be one that
 * `historySummaries` lists. Does not depend on today. When nothing is kept the
 * card is empty: rowCount 0, income 0, spending 0, `repeating: null`,
 * `days: []` (or `tags: []`) (R8).
 */
export function historyCard(ix: DatasetIndex, p: Period, q: HistoryQuery): HistoryCard;
```

Ordering, fully specified so that both sides agree:

- **Rows within a day** (Group by Date): `EntryRow`s first, by `createdAt`
  descending then `entryId` ascending; then `OccurrenceRow`s, by `amount`
  descending then `seriesId` ascending.
- **Rows in the Repeating group**: income rows first, then expense rows; each
  by `amount` descending then `seriesId` ascending.
- **Tag groups**: income before expense; within a kind by `total` descending,
  then tag order ([§12.2](#122-ordering-and-lookups)).
- **Rows within a tag group**: `ShareRow`s first (by `amount` descending, then
  `seriesId`), then dated rows by `date` descending, and within a date in the
  same order as "rows within a day".

### 11.3 Invariants (tests must assert all of them)

For every period type, every period and every query:

1. `card.income` = Σ `amount` of income rows in the card and `card.spending`
   = Σ `amount` of expense rows in the card (to `1e-6`). In Group by Date the
   rows are `repeating.rows` plus every `days[].rows`; in Group by Tag they
   are every `tags[].rows`.
2. With `view: 'all'` and empty search, `card.income` and `card.spending`
   equal `figuresForPeriod(ix, p).income` and `.spending` (to `1e-6`). This is
   "History and Insights always agree".
3. With `view: 'nonRecurring'` and empty search, `card.spending` equals
   `figuresForPeriod(ix, p).variableSpending` exactly.
4. `all` totals = `nonRecurring` totals + `recurring` totals, for the same search.
5. The two groupings of the same period and query have the same `income`,
   `spending` and `rowCount`, and the same set of row keys.
6. `historySummaries(...)` entry for a period equals the summary fields of
   `historyCard` for that period, and a period is listed exactly when its
   `rowCount >= 1`.
7. In Group by Tag, the `percent` values of the expense groups sum to 100
   when `card.spending > 0`, and likewise for income.

---

## 12. Tags (`tags.ts`), money (`money.ts`) and edits (`ops.ts`)

### 12.1 Seed tags and emoji table

```ts
/** Emoji for a common category name, case-insensitive on the trimmed name; undefined if unknown. */
export function emojiForName(name: string): string | undefined;

/**
 * The tags "Start fresh" creates (decisions #11), in order.
 * ids are DETERMINISTIC: `seed-${kind}-${name.toLowerCase()}`
 * (e.g. 'seed-expense-food', 'seed-income-gift'), order is the index within
 * the kind (0-based), updatedAt is 0, no archivedAt/deletedAt.
 */
export function seedTags(): Tag[];
```

Deterministic ids with `updatedAt: 0` **(contract decision)** are what make
"Start fresh" safe on two devices: after a backup is merged across, both
devices have one `Food` tag instead of two, and any edit the user has made to
a seed tag (rename, emoji, archive, delete) wins over the untouched seed.

Seed tags and their emoji (the emoji strings are exact, including U+FE0F
where shown):

| Kind | Order | Name | Emoji |
| --- | --- | --- | --- |
| expense | 0 | Food | 🍔 |
| expense | 1 | Groceries | 🛒 |
| expense | 2 | Home | 🏠 |
| expense | 3 | Travel | ✈️ |
| expense | 4 | Transport | 🚕 |
| expense | 5 | Gift | 🎁 |
| expense | 6 | Education | 🎓 |
| expense | 7 | Family | 👪 |
| expense | 8 | Clothes | 👕 |
| expense | 9 | Entertainment | 🎬 |
| expense | 10 | Utilities | 💡 |
| expense | 11 | Tax | 🧾 |
| expense | 12 | Insurance | 🛡️ |
| expense | 13 | Investment | 📈 |
| expense | 14 | Health | 🩺 |
| expense | 15 | EMI | 🏦 |
| expense | 16 | Miscellaneous | 📦 |
| income | 0 | Salary | 💼 |
| income | 1 | Bonus | 🎉 |
| income | 2 | Gift | 🎁 |

`emojiForName` must return the emoji above for those names, and should also
cover these common names for the importer (lower-cased keys; the implementer
may add more, tests only check the ones listed here):

| Names | Emoji |
| --- | --- |
| fun, movies | 🎬 |
| rent, house, housing | 🏠 |
| grocery, supermarket | 🛒 |
| eating out, restaurant, dining | 🍔 |
| coffee, cafe | ☕ |
| fuel, petrol, gas | ⛽ |
| car, cab, taxi, commute | 🚕 |
| shopping | 🛍️ |
| clothing | 👕 |
| medical, medicine, doctor | 🩺 |
| bills, electricity | 💡 |
| phone, mobile, internet | 📱 |
| subscriptions, subscription | 🔁 |
| kids, children | 🧒 |
| pets, pet | 🐾 |
| fitness, gym, sports | 🏋️ |
| books | 📚 |
| charity, donation | 🤝 |
| loan | 🏦 |
| interest, dividend, investments | 📈 |
| freelance, business | 💼 |
| refund | ↩️ |
| misc, other, others | 📦 |

### 12.2 Ordering and lookups

```ts
/** Tag order: by `order` ascending, then `id` ascending. Used everywhere tags are listed. */
export function compareTags(a: Tag, b: Tag): number;

/** Chips for the entry screen: live, not archived, of this kind, in tag order. */
export function chipTags(tags: readonly Tag[], kind: Kind): Tag[];
/** Archived (live) tags of this kind, in tag order. */
export function archivedTags(tags: readonly Tag[], kind: Kind): Tag[];

/** Trim, and collapse internal whitespace runs to one space. */
export function normalizeTagName(name: string): string;
/** A live tag of this kind whose normalised name matches case-insensitively, if any. */
export function findTagByName(tags: readonly Tag[], kind: Kind, name: string): Tag | undefined;

/** True when no LIVE entry or series points to the tag (§7.2 "Permanent delete"). */
export function canDeleteTag(ds: Dataset, tagId: string): boolean;
```

After a merge two tags of a kind can share an `order`; `compareTags` keeps
the result deterministic and the next reorder fixes the numbers.

### 12.3 Money

```ts
/** amount × (100 − (savingsPct ?? 0)) / 100. Not rounded. */
export function spendingPortion(amount: Money, savingsPct?: number): Money;
/** amount × (savingsPct ?? 0) / 100. Not rounded. */
export function savingsPortion(amount: Money, savingsPct?: number): Money;

/**
 * Whole rupees for display: round half away from zero.
 * roundRupees(4158.33) = 42, roundRupees(150) = 2, roundRupees(-150) = -2,
 * roundRupees(-49) = 0 (never -0).
 */
export function roundRupees(paise: Money): number;

/**
 * Display string: symbol + Indian grouping of |roundRupees(paise)| via
 * Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).
 * A negative rounded value is prefixed with U+2212 '−'.
 * formatMoney(54862200, '₹') = '₹5,48,622'; formatMoney(-150, '₹') = '−₹2';
 * formatMoney(-49, '₹') = '₹0'.
 */
export function formatMoney(paise: Money, symbol: string): string;

/** Keypad value (whole rupees, a non-negative integer) to paise. */
export function rupeesToPaise(rupees: number): Paise;

/**
 * Parses a non-negative decimal string of any length ("280", "41.5833789…",
 * "0.5", ".5", "12.") WITHOUT floating point (digit strings / BigInt) and
 * rounds half up to the paisa. Returns null for anything else (signs,
 * exponents, grouping commas, non-ASCII digits, empty, or more than 13
 * integer digits after leading zeros are removed) (R4). Thirteen rupee digits
 * times 100 is always a safe integer; fourteen need not be, so the limit is
 * on digits, not on the value. `significantDecimals` and
 * `multiplyDecimalToRupees` apply the same limit, and
 * `multiplyDecimalToRupees` also returns null when its result would not be a
 * safe integer number of paise.
 * '41.583378904109589041095890410958904109' → 4158; '0.005' → 1; '0.0049' → 0.
 */
export function parseDecimalToPaise(text: string): Paise | null;

/**
 * Number of decimal places after removing trailing zeros.
 * '280' → 0, '280.50' → 1, '41.5833789' → 7. null if not a valid decimal.
 */
export function significantDecimals(text: string): number | null;

/**
 * `text` × `factor` (a positive integer), exact, rounded half up to the
 * whole rupee, returned in paise. Used for "monthly × 12" (§9.2).
 * multiplyDecimalToRupees('41.583378904109589041095890410958904109', 12) = 49900.
 */
export function multiplyDecimalToRupees(text: string, factor: number): Paise | null;

/**
 * Amount for a series after its frequency is changed in import review, keeping
 * the yearly total: amount × occurrencesPerYear(from) / occurrencesPerYear(to),
 * rounded half up to the whole rupee, minimum ₹1.
 * rescaleAmount(36000, 'yearly', 'quarterly') = 9000.
 * When `from === to` nothing was changed, so the amount is returned as is,
 * NOT rounded: rescaleAmount(4158, 'monthly', 'monthly') = 4158 (R10).
 * Rescaling is lossy; to try several frequencies, always rescale from the
 * original amount and frequency, never from a previous result.
 */
export function rescaleAmount(amountMinor: Paise, from: Frequency, to: Frequency): Paise;
```

### 12.4 Edits (`ops.ts`)

Pure functions that return new records. The storage layer persists what they
return. Every function that changes a record sets

```
updatedAt = max(now, previous.updatedAt + 1)
```

so a record's `updatedAt` strictly increases even if the device clock stands
still or steps back **(contract decision)**. New records get `updatedAt = now`.

```ts
export interface EntryInput {
  kind: Kind; tagId: string; amountMinor: Paise; date: LocalDate;
  memo?: string | undefined; savingsPct?: number | undefined;
}
export interface SeriesInput extends Omit<EntryInput, 'date'> {
  frequency: Frequency; startDate: LocalDate; endDate?: LocalDate | undefined;
}

/**
 * A patch (R3). A key that is absent leaves the field alone. A key present
 * with value `undefined` REMOVES an optional field (memo, savingsPct,
 * endDate) and is IGNORED for a required one. The explicit `| undefined` is
 * needed because the project compiles with exactOptionalPropertyTypes.
 */
export type Patch<T> = { [K in keyof T]?: T[K] | undefined };

/** createdAt = updatedAt = now. Memo trimmed, dropped if empty. savingsPct dropped for expenses and when 0. */
export function newEntry(input: EntryInput, now: EpochMs, idGen: IdGen): Entry;
export function newSeries(input: SeriesInput, now: EpochMs, idGen: IdGen): Series;
/** order = 1 + the highest order among ALL tags of that kind in `existing` (0 if none). Emoji from emojiForName unless given. */
export function newTag(
  input: { name: string; kind: Kind; emoji?: string }, existing: readonly Tag[],
  now: EpochMs, idGen: IdGen,
): Tag;

/** Applies a patch (see Patch). id/kind/createdAt cannot change. Always bumps updatedAt. */
export function editEntry(e: Entry, patch: Patch<Omit<EntryInput, 'kind'>>, now: EpochMs): Entry;
export function editSeries(s: Series, patch: Patch<Omit<SeriesInput, 'kind'>>, now: EpochMs): Series;
/** `emoji: undefined` or `emoji: ''` removes the emoji. */
export function editTag(t: Tag, patch: { name?: string | undefined; emoji?: string | undefined }, now: EpochMs): Tag;

/** Sets deletedAt = updatedAt = the bumped time. No-op (same object) if already deleted. */
export function softDelete<T extends Tag | Entry | Series>(r: T, now: EpochMs): T;
/** Undo: removes deletedAt and bumps updatedAt. No-op if not deleted. */
export function restoreDeleted<T extends Tag | Entry | Series>(r: T, now: EpochMs): T;
export function archiveTag(t: Tag, now: EpochMs): Tag;   // archivedAt = bumped time; no-op (same object) if already archived
export function unarchiveTag(t: Tag, now: EpochMs): Tag; // removes archivedAt; no-op (same object) if not archived

/**
 * Reorders the LIVE tags of one kind. `orderedIds` lists tag ids in the new
 * order; live tags of that kind not listed (archived ones) follow the listed
 * ones in their current tag order (`compareTags`). Assigns order 0..n−1 and
 * returns ONLY the tags whose order changed, each with a bumped updatedAt.
 * Soft-deleted tags take no part: they are not numbered, not returned, and
 * keep their stored order. Ids in `orderedIds` that are unknown, of the other
 * kind, soft-deleted or repeated are ignored (R10).
 */
export function reorderTags(tags: readonly Tag[], kind: Kind, orderedIds: readonly string[], now: EpochMs): Tag[];

/**
 * "From a date onward" (§7.5). Ends the existing series the day before
 * `from` and creates a new one starting on `from` with the changes applied,
 * copying kind, tag, memo and savings split; the new series keeps the old
 * series' endDate if that is >= from, and is anchored on `from`.
 *
 * Returns { ended, created }.
 * Special cases:
 *  - from <= series.startDate: nothing to keep. Returns
 *    { ended: null, created: null, edited } where `edited` is the same series
 *    (same id) with the changes applied and startDate unchanged
 *    ("All occurrences").
 *  - series.endDate present and from > endDate: throws RangeError.
 */
export function splitSeries(
  s: Series, from: LocalDate,
  changes: { amountMinor?: Paise; frequency?: Frequency },
  now: EpochMs, idGen: IdGen,
): { ended: Series | null; created: Series | null; edited?: Series };

/** Dataset with these records inserted or replaced by id. */
export function upsert(ds: Dataset, changes: Partial<{ tags: readonly Tag[]; entries: readonly Entry[]; series: readonly Series[] }>): Dataset;
```

Text normalisation, the same in `ops.ts` and `parseBackup` (R10):

- **Tag names** are stored as `normalizeTagName(name)`: trimmed, with every
  internal whitespace run collapsed to one space. `newTag` and `editTag`
  throw `RangeError` if the result is empty; `parseBackup` reports `badValue`.
- **Memos** are trimmed only (internal spacing is the user's) and dropped
  when empty.
- **Emoji** is dropped when empty.

`newEntry`, `newSeries`, the edit functions and `splitSeries` throw
`RangeError` for an `amountMinor` that is not a safe integer >= 1 or a
`savingsPct` that is not an integer 0–100. In `splitSeries` the
`from <= startDate` case is checked before the `from > endDate` error, and
`edited` carries a bumped `updatedAt`.

---

## 13. Merge (`merge.ts`), backup (`backup.ts`) and CSV (`csv.ts`)

### 13.1 Canonical serialisation

`canonicalJson` lives in `merge.ts` (its tie-break is its main use; `backup.ts`
imports it) and, like everything else, is re-exported from `index.ts`.

```ts
/**
 * JSON of a record with keys in ascending (code unit) order, no whitespace,
 * keys whose value is undefined omitted. Deterministic for equal records.
 */
export function canonicalJson(record: Tag | Entry | Series): string;
```

### 13.2 Merge (decisions #10)

```ts
/**
 * What the merge did with the INCOMING records, relative to `local` (R6).
 * Every distinct id in `incoming` is counted exactly once:
 *   added     – the id is not in local;
 *   updated   – the id is in local, the incoming record won, and it differs
 *               from the local one (canonicalJson);
 *   unchanged – the id is in local and the local record was kept, including
 *               the case where the two are identical.
 * So added + updated + unchanged = number of distinct incoming ids. Records
 * that only local has are kept in the dataset and are in no count.
 */
export interface MergeCounts { added: number; updated: number; unchanged: number }
export interface MergeResult {
  readonly dataset: Dataset;
  readonly counts: { tags: MergeCounts; entries: MergeCounts; series: MergeCounts };
}

export function mergeDatasets(local: Dataset, incoming: Dataset): MergeResult;

/** The winner of two versions of one record (same id). Exported for tests. */
export function pickRecord<T extends Tag | Entry | Series>(a: T, b: T): T;
```

Each collection (tags, entries, series) is merged independently, by `id`:

1. An id present on one side only is taken as is, deleted or not.
2. Present on both: the record with the **greater `updatedAt`** wins, whole
   record (no field-level merging). This applies to soft-deleted records in
   both directions: a delete beats an older edit, and an edit or undo made
   *after* a delete beats the delete.
3. Equal `updatedAt`: if exactly one has `deletedAt`, **the deleted one wins**.
4. Otherwise (both live or both deleted): the one whose `canonicalJson` is
   **greater** under JavaScript string comparison (`>`, UTF-16 code units)
   wins. Identical records are `unchanged`.

Result arrays are sorted by `id` ascending. Settings are not an input:
**Merge never touches settings**. Where the local record is kept, the result
holds the very same object. If one input holds an id twice (possible only in
a hand-edited file) the copies are first reduced with `pickRecord`, so the
properties below hold for any input.

Properties the tests must assert, on generated datasets:

- Idempotent: `merge(A, A) = A` (as sets); `merge(merge(A, B), B) = merge(A, B)`.
- Commutative: `merge(A, B)` and `merge(B, A)` contain the same records.
- Associative: `merge(merge(A, B), C)` equals `merge(A, merge(B, C))`.
- Round trip: phone → laptop → phone never duplicates or loses a record: the
  merged id set is the union of the id sets, one record per id.
- No record is ever removed by a merge; deletes travel as tombstones.

Cross-record consistency after a merge is handled by the selectors, not by
rewriting records ([§6.1](#61-what-counts)).

### 13.3 Backup file, schema v1

File name: `lekka-backup-YYYY-MM-DD.json` (the device's local date).

```ts
export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupFileV1 {
  readonly app: 'lekka';
  readonly schemaVersion: 1;
  readonly exportedAt: EpochMs;
  readonly deviceId: string;
  readonly tags: readonly Tag[];      // including soft-deleted
  readonly entries: readonly Entry[]; // including soft-deleted
  readonly series: readonly Series[]; // including soft-deleted
  readonly settings: Settings;
}

export function backupFileName(today: LocalDate): string;

/**
 * Compact JSON (no whitespace). Top-level keys in the order of BackupFileV1;
 * each collection sorted by id; each record via canonicalJson. Deterministic:
 * the same data and exportedAt give byte-identical text.
 */
export function serializeBackup(ds: Dataset, settings: Settings, exportedAt: EpochMs): string;

export interface BackupError {
  readonly code:
    | 'notJson' | 'notLekka' | 'newerVersion' | 'badVersion'
    | 'missingField' | 'badType' | 'badValue' | 'duplicateId' | 'danglingTag';
  /** JSON-pointer-like location, e.g. 'entries/12/amountMinor'. '' for the file itself. */
  readonly path: string;
  readonly message: string;
}

/**
 * Parses and fully validates a backup. Never throws. On success every record
 * is normalised to the conventions of §2.2 and unknown keys are dropped.
 * All problems are reported (up to the first 50), not just the first.
 */
export function parseBackup(text: string): Result<BackupFileV1, BackupError>;

/**
 * "Replace everything": the dataset is the backup's. Settings come from the
 * backup EXCEPT deviceId (this device keeps its own) and lastBackupAt, which
 * becomes backup.exportedAt.
 */
export function replaceFromBackup(
  backup: BackupFileV1, localSettings: Settings,
): { dataset: Dataset; settings: Settings };
```

Example file (pretty-printed here; the real file is compact):

```json
{
  "app": "lekka",
  "schemaVersion": 1,
  "exportedAt": 1798020000000,
  "deviceId": "3f0c8a52-7d1e-4a55-9a0b-2f6f1f0e9c11",
  "tags": [
    { "id": "seed-expense-food", "kind": "expense", "name": "Food", "emoji": "🍔",
      "order": 0, "updatedAt": 0 }
  ],
  "entries": [
    { "id": "0b9c…", "kind": "expense", "tagId": "seed-expense-food",
      "amountMinor": 28000, "date": "2026-12-23", "createdAt": 1798019000000,
      "memo": "Lunch", "updatedAt": 1798019000000 }
  ],
  "series": [
    { "id": "77aa…", "kind": "income", "tagId": "seed-income-salary",
      "amountMinor": 6000000, "frequency": "monthly", "startDate": "2026-10-01",
      "savingsPct": 20, "updatedAt": 1798019500000 }
  ],
  "settings": {
    "currencySymbol": "₹", "theme": "system", "submitOnTag": true,
    "historyGrouping": "date", "historyView": "all",
    "lastBackupAt": null, "deviceId": "3f0c8a52-7d1e-4a55-9a0b-2f6f1f0e9c11"
  }
}
```

Validation rules:

| Check | Error |
| --- | --- |
| Not parseable JSON, or not an object | `notJson` |
| `app !== 'lekka'` | `notLekka` |
| `schemaVersion` is an integer > 1 | `newerVersion` (the UI says "update the app") |
| `schemaVersion` missing, not an integer, or < 1 | `badVersion` |
| A required key is absent | `missingField` |
| Wrong JSON type (string vs number, array vs object) | `badType` |
| `id`, `tagId`, `deviceId`: non-empty string, at most 100 chars | `badValue` |
| `kind`, `frequency`, `theme`, `historyGrouping`, `historyView`: a listed value | `badValue` |
| `amountMinor`: safe integer >= 1 | `badValue` |
| `date`, `startDate`, `endDate`: `isLocalDate` | `badValue` |
| `updatedAt`, `createdAt`, `deletedAt`, `archivedAt`, `exportedAt`: safe integer >= 0 | `badValue` |
| `savingsPct`: integer 0–100 | `badValue` |
| `order`: safe integer | `badValue` |
| Tag `name`: non-empty after trimming | `badValue` |
| Two records with the same id in one collection | `duplicateId` |
| An entry or series whose `tagId` is not in `tags` | `danglingTag` |

Lenient normalisation instead of an error: `null` or `''` for an optional
field is treated as absent; `savingsPct` on an expense is dropped without
being validated; `savingsPct: 0` is dropped; memos are trimmed and tag names
normalised as in [§12.4](#124-edits-opsts); `endDate < startDate` is accepted
(the series simply has no effect). A record's `kind` differing from its tag's
kind is accepted. `order` may be any safe integer, negative included;
`currencySymbol` may be any string.

Error details (R7):

- **File-level checks run first, in table order, and stop the parse.** The
  result then holds exactly one error: `notJson` (path `''`; also for a
  top-level array, string, number, boolean or `null`), `notLekka` (path
  `app`), `newerVersion` or `badVersion` (path `schemaVersion`). A file from
  another app is never examined further, whatever else is wrong with it.
- `schemaVersion` must be a JSON **number**: `"1"`, `null`, `1.5`, `0` and a
  missing key are all `badVersion`. `1.0` is the integer 1.
- **All other problems are collected**, in file order, up to 50.
- **Paths**: a top-level key is its name (`exportedAt`, `tags`, `settings`); a
  record is `collection/index` (`entries/1`, used when the element is not an
  object); a field is `collection/index/key` or `settings/key`. `duplicateId`
  is reported at the **later** record's `…/id`; `danglingTag` at the record's
  `…/tagId`. A dangling check is made only for a `tagId` that is itself valid.
- A required key whose value is `null` is `badType`, not `missingField`.
- `message` is English text for logs; the UI words its own messages from
  `code`.

### 13.4 CSV export

```ts
/** RFC 4180 field: see quoting rules below. */
export function csvField(value: string): string;

/** transactions.csv as text (no BOM). */
export function transactionsCsv(ix: DatasetIndex, today: LocalDate): string;
/** tags.csv as text (no BOM). */
export function tagsCsv(ix: DatasetIndex): string;

export function csvFileNames(today: LocalDate): { transactions: string; tags: string };
// 'lekka-transactions-YYYY-MM-DD.csv', 'lekka-tags-YYYY-MM-DD.csv'
```

Format, both files: comma separator, `\r\n` after every line including the
last, a header line, UTF-8. Core returns text without a byte-order mark; the
code that builds the file prepends U+FEFF so Excel reads the emoji.

`csvField` does two things, in this order (R5):

1. **Formula guard.** A value that begins with `=`, `+`, `-`, `@`, tab or
   carriage return is prefixed with a single `'` so that a spreadsheet does
   not run it as a formula. This applies to **every** value given to
   `csvField`, not only memos and tag names.
2. **Quoting.** The (possibly prefixed) value is wrapped in double quotes
   when it contains `,`, `"`, `\r` or `\n`, or starts or ends with a space;
   inner `"` is doubled. Other values are written bare.

Every free-text column (`tag`, `memo`, `name`, `emoji`) is written through
`csvField`. Columns that core generates (`date`, `kind`, `amount`,
`repeating`, `frequency`, `order`, `archived`) are written directly and never
get the prefix, so a negative stored `order` stays a number.

`transactions.csv`, header `date,kind,amount,tag,memo,repeating,frequency`:

| Column | Value |
| --- | --- |
| `date` | `YYYY-MM-DD` |
| `kind` | `expense` or `income` |
| `amount` | rupees with exactly two decimals, no grouping, no symbol, always positive: `280.00` |
| `tag` | the tag's current name (no emoji) |
| `memo` | memo or empty |
| `repeating` | `true` or `false` |
| `frequency` | the series frequency, empty for one-offs |

Rows **(contract decision)**: one row per live one-off entry (all dates,
including future ones), plus one row per **occurrence** of each live series
dated on or before `today`, at the full amount. Sorted by date ascending;
within a date, one-offs first by `createdAt` then `id`, then occurrences by
series id. Shares never appear in the CSV.

`tags.csv`, header `name,emoji,kind,order,archived`: one row per live tag,
expense tags first then income, each in tag order. `emoji` is empty when
absent. `order` is the stored integer. `archived` is `true` or `false`.

---

## 14. Nudget import (`import/`)

Final as of Phase 7 (**R13**, reviewed in **R14**; it replaces the provisional text). The rules
come from the brief (§9) and decisions #7–#9. Nothing here is keyed to
particular memos, tags or amounts. All of it is pure and synchronous. The UI
reads the files as text, calls `planNudgetImport`, shows the review, applies
edits with `editImportSeries` / `editImportTag`, then writes
`importAdditions(...).additions` in one transaction after a pre-import
snapshot. The import is one-time: a repeat is refused (§14.4).

| File | Contents |
| --- | --- |
| `import/parse.ts` | `parseNudgetFile`, `parseNudgetTimestamp`, `normalizeImportTagName`, `tagKey`, issue types |
| `import/detect.ts` | `detectSeries`, `zoneReader`, `localizeRows`, `groupKey`, `bestMidnightOffset`, flags |
| `import/review.ts` | `planNudgetImport`, review types, `editImportSeries`, `editImportTag`, `importDataset`, `importMonthlyTotals` |
| `import/commit.ts` | `importAdditions`, `priorImportCount` |
| `import/hash.ts` | `sha256`, `sha256Hex`, `utf8Bytes`, `stableId`, `isImportId` |
| `import/index.ts` | Re-exports (re-exported again by `src/core/index.ts`) |

### 14.1 Parsing

```ts
export type ImportIssueCode =
  | 'badHeader'        // first non-blank line is not a Nudget header: the whole file is ignored
  | 'duplicateFile'    // a second file of a kind already given: ignored (planNudgetImport only)
  | 'tooFewFields'     // fewer than four fields: line skipped
  | 'badTimestamp'     // not `YYYY-MM-DD HH:MM:SS ±HHMM`, or not a real date/time: skipped
  | 'badAmount'        // not a decimal (parseDecimalToPaise null): skipped
  | 'negativeAmount'   // `-` or U+2212, then a valid decimal (a refund?): skipped (R14)
  | 'zeroAmount'       // rounds to 0 paise: skipped
  | 'emptyTag'         // tag empty after normalisation: KEPT under the tag "Untagged"
  | 'continuationLine';// does not start with a date: KEPT, appended to the previous row's memo

export interface ImportIssue {
  readonly file: number;    // index in the list given to planNudgetImport (parseNudgetFile's `file` argument)
  readonly line: number;    // 1-based physical line
  readonly code: ImportIssueCode;
  readonly skipped: boolean;// true when the line's data was not imported
  readonly text: string;    // the line, for display
}

export interface NudgetRow {
  readonly file: number;
  readonly line: number;
  readonly kind: Kind;          // from the header
  readonly instant: EpochMs;    // offset honoured
  readonly timestampText: string;
  readonly amountText: string;  // as exported, trimmed
  readonly amountMinor: Paise;  // parseDecimalToPaise(amountText), >= 1
  readonly tagName: string;     // normalizeImportTagName, case kept
  readonly memo?: string;       // trimmed; absent when empty
}

export const UNTAGGED_NAME = 'Untagged';

/** Never throws. */
export function parseNudgetFile(text: string, file?: number): {
  kind: Kind | null; rows: readonly NudgetRow[]; issues: readonly ImportIssue[];
};
export function parseNudgetTimestamp(text: string): EpochMs | null;
export function normalizeImportTagName(raw: string): string;
/** Case-insensitive identity of a tag name: normalizeTagName(name).toLowerCase(). */
export function tagKey(name: string): string;
```

- A leading BOM is removed; `\r\n`, `\n` and `\r` all end a line; blank
  (whitespace-only) lines are skipped. Line numbers are physical.
- Header: the first field of the first non-blank line, trimmed and
  upper-cased: `DATE` → expense, `START DATE` → income.
- Data line: split on its **first three commas only**; the rest, commas
  included, is the memo (trimmed). A line with fewer than three commas is
  `tooFewFields`.
- Timestamp: `YYYY-MM-DD HH:MM:SS` followed by `±HHMM`, `±HH:MM`, `Z` or
  nothing (UTC). Years 1901–2998, so every local date stays inside
  `MIN_DATE`…`MAX_DATE` in any zone. Converted with `Date.UTC` only.
- Amount: `parseDecimalToPaise` (exact, half up to the paisa, which for
  non-negative values is half away from zero).
- **Negative amounts (R14).** Lekka stores positive amounts only, and
  turning a negative expense into an income would change both totals, so the
  row is skipped under its own code. A skipped row is missing from `monthly`
  AND `fileMonthly`, so the two still agree with each other while both
  differ from the old app. The review screen must therefore show skipped
  lines (`issues` with `skipped`) prominently, above the totals, and name
  `negativeAmount` rows with their amounts so the user can re-enter them.
- Tag: remove U+00AD, U+034F, U+180E, U+200B–U+200F, U+202A–U+202E,
  U+2060–U+2064, U+2066–U+2069, U+FE00–U+FE0F, U+FEFF and U+E0000–U+E01EF,
  then `normalizeTagName` (trim, collapse whitespace runs, which includes
  U+00A0). **Case policy (contract decision):** names are matched
  case-insensitively (`tagKey`); a new tag keeps the casing of its first row
  in file order; a row that matches an existing tag uses that tag and its
  name.

### 14.2 Series detection

```ts
export type ImportFlag = 'midnightNotFirst' | 'singleInNewestMonth' | 'fractionalAmount';

export interface DetectedSeries {
  readonly kind: Kind;
  readonly tagKey: string;
  readonly memo?: string;
  readonly monthlyAmountMinor: Paise;   // the group's amount, to the paisa
  readonly startDate: LocalDate;        // 1st of the first month
  readonly lastMonth: LocalDate;        // 1st of the last month
  readonly endDate?: LocalDate;         // see rule 4
  readonly lane: number;
  readonly spread: boolean;
  readonly spreadAmountText?: string;   // most precise exported amount (most decimals, first such row)
  readonly rows: readonly NudgetRow[];  // one per month, in month order
}

export function detectSeries(rows: readonly NudgetRow[], tz: string, today?: LocalDate): {
  local: readonly { row: NudgetRow; date: LocalDate; midnight: boolean }[];
  oneOffs: readonly { row: NudgetRow; date: LocalDate; flag?: ImportFlag }[];
  series: readonly DetectedSeries[];
  newestMonth: LocalDate | null;        // 1st of the newest local month of any row
  referenceMonth: LocalDate | null;     // newestMonth, capped at the month of `today` (rule 4)
  newestSeriesMonth: LocalDate | null;  // newest month holding a candidate row
  candidateRows: number;                // rows at local midnight on the 1st
  firstDate: LocalDate | null;
  lastDate: LocalDate | null;
};

/** Cached UTC → local conversion; equals localDateTimeInZone (tested on DST days). */
export function zoneReader(tz: string): (instant: EpochMs) => { date: LocalDate; midnight: boolean };

/** The fixed UTC offset (−12:00…+14:00) that puts the most rows at 00:00:00 on a 1st. Does not use `tz`. */
export function bestMidnightOffset(rows: readonly NudgetRow[]): { offsetMinutes: number; rows: number };
```

1. Each row's local date and time come from `tz` (an IANA zone; an unknown
   zone throws `RangeError`, a caller bug). `zoneReader` reads the zone's
   offset at each UTC midnight through `localDateTimeInZone` and reuses it
   for the whole UTC day when it is the same at both ends; a day with a
   transition is converted row by row.
2. **Candidate** = local time exactly `00:00:00` **and** day of month 1.
   Midnight on another day is a one-off flagged `midnightNotFirst`. Every
   other row is a one-off on its local date. (Ruling, R14: the brief's
   "candidate = exactly local midnight" is read together with "stamped at
   local midnight on the 1st". A one-off keeps its month's total exact
   whatever it really was; a series invented from midnight rows on other
   days would move them to the 1st.)
3. **Group** candidates by `(kind, tagKey, memo ?? '', amountMinor)`: the
   amount rounded to the paisa (decisions #7), so `41.5833789…` and
   `41.58337890410958904` group together.
4. Within a group, lane *i* holds the months with more than *i* rows
   (identical items in the same months become parallel series). Each lane is
   split into maximal runs of consecutive months; a gap splits a series and a
   different amount is a different group. A run of **two or more** months is
   a monthly series from the 1st of its first month, open-ended if the run
   reaches `referenceMonth`, otherwise ending on the last day of its last
   month. A run of **one** month is a one-off on the 1st, flagged
   `singleInNewestMonth` when it reaches `referenceMonth` (§17 question 5),
   unflagged otherwise (the brief's "midnight row that does not repeat").
   **`referenceMonth` (R14)** = `newestMonth` (newest across all files), or
   the month of `today` when that is earlier: a row dated after today (a
   future-dated one-off) says nothing about which series ended, and without
   the cap it would end every series. Months up to today are never
   overridden: a series with no row in a month the file covers stays ended
   there, which is what keeps monthly totals equal to the old app's. When
   `newestSeriesMonth < referenceMonth`, no series is open-ended; the review
   says so.
5. **Spread**: a series with any row of more than two significant decimals.
   The review pre-fills it as yearly (§14.3).
6. A one-off (not from a run) whose amount has more than two significant
   decimals is flagged `fractionalAmount`. One flag per entry; the rule that
   produced the entry decides it.

### 14.3 Review model

```ts
export interface PlanOptions {
  readonly tz: string;
  readonly existingTags: readonly Tag[];  // matched by name, not duplicated
  readonly today?: LocalDate;             // device's local date; caps referenceMonth (§14.2 rule 4). The UI always passes it
  readonly months?: number;               // months of totals to show; default 6
}

/** Files in any order; each file's header decides its kind. Never throws on bad data. */
export function planNudgetImport(files: readonly string[], opts: PlanOptions): ImportReview;

export interface ImportReview {
  readonly tz: string;
  readonly files: readonly (Kind | null)[];       // per given file; null = ignored
  readonly counts: {
    rows: number; entries: number; series: number; activeSeries: number;
    tags: number; newTags: number; skippedLines: number;
  };
  readonly firstDate: LocalDate | null;
  readonly lastDate: LocalDate | null;
  readonly newestMonth: LocalDate | null;
  readonly referenceMonth: LocalDate | null;      // a series reaching it is active
  readonly newestSeriesMonth: LocalDate | null;   // before referenceMonth: every series is ended; the UI warns
  readonly tzCheck: {                             // R14
    midnightFirstRows: number;                    // candidates in the chosen zone
    bestOffsetMinutes: number; bestOffsetRows: number;  // bestMidnightOffset(rows)
    suspect: boolean;                             // bestOffsetRows > midnightFirstRows
  };
  readonly tags: readonly ImportTag[];            // see below
  readonly series: readonly ImportSeries[];       // active first, then startDate desc, then id
  readonly entries: readonly ImportEntry[];       // = Omit<Entry, 'updatedAt'>, file order
  readonly flagged: readonly { entryId: string; file: number; line: number; reason: ImportFlag }[];
  readonly issues: readonly ImportIssue[];
  readonly months: number;
  readonly monthly: readonly ImportMonthTotals[]; // last `months` months up to newestMonth
  readonly fileMonthly: readonly { month: LocalDate; income: Paise; spending: Paise }[];
}

export interface ImportTag {
  readonly id: string; readonly kind: Kind; readonly name: string; readonly emoji?: string;
  readonly uses: number;      // rows using it
  readonly existing: boolean; // matched an existing tag: nothing is created
  readonly order: number;     // new tags: after the kind's existing tags, by use
}

export interface ImportSeries {
  readonly id: string;        // stable; never changed by edits
  readonly kind: Kind; readonly tagId: string; readonly memo?: string;
  readonly frequency: Frequency; readonly amountMinor: Paise;
  readonly startDate: LocalDate; readonly endDate?: LocalDate;
  readonly savingsPct?: number;          // income only (decisions #8)
  readonly active: boolean;              // as detected; edits never reorder the list
  readonly spread: boolean;
  readonly monthlyAmountMinor: Paise;    // the exported monthly figure
  readonly rowCount: number; readonly file: number; readonly line: number;
  readonly detected: { frequency: Frequency; amountMinor: Paise; startDate: LocalDate; endDate?: LocalDate };
  readonly typed?: { frequency: Frequency; amountMinor: Paise };  // set when the user types an amount
}

export interface ImportMonthTotals {
  readonly month: LocalDate;   // 1st
  readonly income: Money;      // figuresForRange(M) of importDataset(review) alone
  readonly spending: Money;
  readonly fileIncome: Paise;  // sum of the file's rows dated in the month (each to the paisa)
  readonly fileSpending: Paise;
}

export function editImportSeries(review: ImportReview, id: string, patch: {
  frequency?: Frequency; amountMinor?: Paise;
  startDate?: LocalDate | string; endDate?: LocalDate | string | null; savingsPct?: number;
}): Result<ImportReview, ImportEditError>;
export function editImportTag(review: ImportReview, id: string,
  patch: { emoji?: string | undefined }): Result<ImportReview, ImportEditError>;
export type ImportEditError = 'unknownSeries' | 'unknownTag' | 'existingTag' | 'badFrequency'
  | 'badAmount' | 'badDate' | 'endBeforeStart' | 'badSavingsPct' | 'savingsOnExpense';

/** The import's own records, every one with updatedAt = now; tags: new ones only. */
export function importDataset(review: Pick<ImportReview, 'tags' | 'entries' | 'series'>, now: EpochMs): Dataset;
/** As `monthly`, for the last `months` months, or every month when omitted. */
export function importMonthlyTotals(review: Pick<ImportReview, 'tags' | 'entries' | 'series' | 'fileMonthly'>, months?: number): ImportMonthTotals[];
```

- **Pre-fill.** A plain series is `monthly` at `monthlyAmountMinor`. A
  spread series is `yearly` at `multiplyDecimalToRupees(spreadAmountText, 12)`
  (minimum ₹1). Start and end dates are as detected.
- **Tags** are listed most used first, then expense before income, then name.
  A new tag's emoji comes from `emojiForName` (absent when unknown); new tags
  of a kind get `order` = the kind's highest live `order` + 1, + 2, … by use.
- **Frequency edits rescale** (contract decision; keeps every rescale one
  step from a figure the user saw or typed): back to the detected frequency →
  the detected amount; otherwise, if the user has typed an amount,
  `rescaleAmount(typed.amountMinor, typed.frequency, to)`; otherwise
  `rescaleAmount(monthlyAmountMinor, 'monthly', to)`, which for `monthly` is
  the exact exported figure to the paisa. Yearly ₹360 (₹30 a month) →
  quarterly ₹90 → monthly ₹30 → yearly ₹360. In one patch, `frequency` is
  applied before `amountMinor`.
- **Other edits.** `endDate: null` makes a series ongoing. `savingsPct` is an
  integer 0–100 on income series; 0 removes it. A failed edit returns the
  error and no review. Every successful series edit recomputes `monthly`.
  `editImportTag` changes the emoji of a NEW tag; `''` or `undefined` removes
  it.
- **Zone check (R14).** In the wrong zone the repeating rows are not at
  midnight on the 1st: no series are found and those rows land in the wrong
  month, so every monthly total is wrong. `tzCheck.suspect` is true when some
  fixed UTC offset puts more rows at midnight on the 1st than the chosen
  zone does; the UI then warns, naming `bestOffsetMinutes`, before the user
  can confirm. A DST zone is not suspect: its rows split over two offsets.
- `monthly` compares Lekka's figures for the import alone (not mixed with
  data already in the app) with the file's own monthly sums, so the user can
  check against the old app before committing (decisions #9: ±₹1).

### 14.4 Commit plan

```ts
export function importAdditions(review: ImportReview, existing: Dataset, now: EpochMs): {
  additions: Dataset;      // the records to write; empty when refused
  alreadyPresent: number;  // records of this import whose id is already present
  priorImport: number;     // priorImportCount(existing)
  refused: boolean;        // priorImport > 0
};
/** Entries and series (live or deleted) whose id is an import id. */
export function priorImportCount(ds: Pick<Dataset, 'entries' | 'series'>): number;
/** True for a stableId (version-8 UUID); app ids are crypto.randomUUID() (version 4). */
export function isImportId(id: string): boolean;
```

**A repeat is refused (R14; brief §9.3 "or detect and refuse a repeat").**
If `existing` holds any imported entry or series, live or soft-deleted,
`refused` is true and `additions` is empty. The UI calls `priorImportCount`
before offering the import and explains: to import again, restore the
pre-import snapshot first. Reasons: stable ids alone only cover the same
files in the same zone. The same rows in another zone become different
records (entries where there were series), and a later export changes what
old rows mean (a lone row becomes the start of a series; an open series
ends or goes on), so a top-up would double or cut history without saying so.

Otherwise `additions` is every record of the reviewed import whose id is not
present. A new tag whose id belongs to a soft-deleted tag is written again
(reviving it). Entries get `createdAt = instant` of their row; all records
get `updatedAt = now`. Plan with the app's current tags immediately before
review: tags are matched by name at plan time, not at commit.

Stable ids still matter: two devices that each import the same export in the
same zone produce the same ids, so a later backup merge does not duplicate.

### 14.5 Stable ids

`stableId(namespace, parts)` = the first 122 bits of
SHA-256(`'lekka-import/v1'`, namespace, each part length-prefixed), shaped as
an RFC 9562 version-8 UUID (`xxxxxxxx-xxxx-8xxx-[89ab]xxx-xxxxxxxxxxxx`), so
imported ids look like `crypto.randomUUID()` ids. SHA-256 is implemented in
TS (`hash.ts`, checked against the FIPS 180-4 vectors) because core cannot use
`crypto.subtle` (asynchronous, and not in the core lib); its two scratch
buffers are module-level but it is synchronous and referentially transparent.

| Record | Parts |
| --- | --- |
| Entry | `'entry'`: kind, instant, amountMinor, tagKey, memo ?? '', ordinal among rows with those same five values (file order). Parsed values, not the exported text (R14): `950` and `950.00`, or `+0000` and `Z`, are the same row |
| Series | `'series'`: kind, tagKey, memo ?? '', monthlyAmountMinor, startDate (detected), lane |
| New tag | `'tag'`: kind, tagKey |

Ids depend only on file content and the time zone (through local dates and
grouping), never on row order across distinct rows, review edits, `now` or
existing data, except that a tag matched to an existing tag uses that tag's
id. Tests assert determinism and distinctness, not literal values.

### 14.6 Acceptance

For every month of a synthetic export, `figuresForRange(buildIndex(
importDataset(review)), 'M', …)` income and spending equal the EXACT sum of
that month's exported amounts to within ₹1, whether spread items are kept
yearly or changed to monthly or quarterly in review (decisions #9). The
expected sums come from an oracle in `test-support/nudget.ts` that shares no
code with the importer (its own line split, `Intl` for the local month,
exact big-integer sums) and is itself checked against sums worked by hand
(R14). Tested on
the hand-written fixture pair (`tests/fixtures/nudget/`), a Europe/London DST
file, and a 5,500-row file from `scripts/gen-nudget-fixture.mjs`. A property
test checks the general bound: ≤ 1 paisa per row plus, per active spread
series, the rupee rounding of its rescaled amount spread over the months
(50/12 paise yearly, 50/3 paise quarterly).

Performance: `planNudgetImport` of a 5,500-row export (parse, detect, review,
monthly totals) < 200 ms.

---

## 15. Performance

Sizes: about 6,000 live entries, growing by 1,000 a year; tens to a few
hundred series; under 100 tags.

| Operation | Budget (mid-range laptop, 6,000 entries, 200 series) |
| --- | --- |
| `buildIndex` | < 10 ms |
| `figuresForPeriod` (any type) | < 5 ms, typically well under 1 ms |
| `averages`, `figuresForRange`, `historySummaries` over all history, D view (about 2,500 periods) | < 50 ms |
| the same, M view | < 10 ms |
| `historyCard` | < 5 ms |
| `project`, `fractionRemaining`, `direction` | O(1) |
| `mergeDatasets`, `serializeBackup`, `parseBackup` | < 100 ms |

How:

- `DatasetIndex.entries` is sorted by date; a period's entries are found by
  **binary search** on the date string, never by scanning.
- `occurrencesBetween` and `activeDays` are arithmetic: no walking from the
  series start.
- Range functions make **one pass** over the entries, bucketing by period
  (advance a period cursor as dates increase), and one pass over the series
  per period. They must not call the single-period function in a loop that
  re-searches the entries, and must not build `Date` objects per entry.
- `buildIndex` rebuilds from scratch on every change (a 6,000-element sort);
  no incremental index is needed.
- Search lower-cases each memo and tag name once per call, not once per
  period.
- Only projections depend on the time of day. On the minute tick the UI
  recomputes `fractionRemaining` and `project`; `figures` and `averages` are
  reused until the index or the current period key changes.
- Include a benchmark test that builds a synthetic 6,000-entry, 200-series
  dataset from a seeded generator and asserts the budgets above with a 5×
  safety factor (CI machines vary). It is `perf.impl.test.ts`: one benchmark
  is enough, and the independent suite does not repeat it (R11).

---

## 16. Worked examples the tests MUST include

All amounts are paise unless a ₹ sign is shown. Derived values are given to
six decimals and compared with tolerance `1e-6`.

### 16.1 Dates and periods

| Case | Expected |
| --- | --- |
| `epochDay('2026-12-23')` | 20810 |
| `isoWeekday('2026-12-23')` | 3 (Wednesday) |
| `isLocalDate('2026-02-29')`, `('2028-02-29')`, `('2026-2-9')` | false, true, false |
| `periodContaining('W', '2026-12-23')` | 2026-12-21 … 2026-12-27, key `W:2026-12-21` |
| `periodContaining('2W', '2026-12-23')` | 2026-12-21 … 2027-01-03, key `2W:2026-12-21` |
| `periodContaining('2W', '2027-01-01')` and `'2027-01-03'` | the same fortnight, 2026-12-21 … 2027-01-03 |
| `periodContaining('2W', '2027-01-04')` | 2027-01-04 … 2027-01-17 |
| `periodContaining('2W', '2026-01-01')` | 2025-12-22 … 2026-01-04 |
| `periodContaining('2W', '2026-01-05')` | 2026-01-05 … 2026-01-18 |
| `periodContaining('2W', '2029-12-30')` | 2029-12-17 … 2029-12-30 |
| `periodContaining('2W', '2029-12-31')` and `'2030-01-06'` | the stub 2029-12-31 … 2030-01-06; `periodDays` 7; `periodWeight` 0.5 |
| `periodContaining('2W', '2030-01-07')` | 2030-01-07 … 2030-01-20 |
| `periodContaining('2W', '2024-12-31')` | the stub 2024-12-30 … 2025-01-05 |
| `nextPeriod` of the 2029 stub; `prevPeriod` of `2W:2030-01-07` | `2W:2030-01-07`; the stub |
| `periodContaining('3M', '2026-12-23')` | 2026-10-01 … 2026-12-31 |
| `periodContaining('M', '2028-02-10')` | 2028-02-01 … 2028-02-29 |
| Walking `nextPeriod` from `2W:2024-01-01` for 200 steps | each start = previous end + 1; every start is a Monday |
| `periodsPerYear` | 365, 52.142857…, 26.071428…, 12, 4, 1 |

`fractionRemaining` at `fixedClock('2026-12-23', 0.5)`:

| Period | Expected |
| --- | --- |
| D 2026-12-23 | 0.5 |
| W 2026-12-21 | 4.5 / 7 = 0.642857 |
| 2W 2026-12-21 | 11.5 / 14 = 0.821429 |
| M 2026-12 | 8.5 / 31 = 0.274194 |
| 3M 2026 Q4 | 8.5 / 92 = 0.092391 |
| Y 2026 | 8.5 / 365 = 0.023288 |
| M 2026-11 (past) / M 2027-01 (future) | 0 / 1 |

### 16.2 Occurrences

| Series | Range | Expected dates |
| --- | --- | --- |
| monthly from 2026-01-31 | 2026 | 01-31, 02-28, 03-31, 04-30, 05-31, 06-30, 07-31, 08-31, 09-30, 10-31, 11-30, 12-31 (twelve) |
| monthly from 2028-01-31 | Jan–Apr 2028 | 01-31, 02-29, 03-31, 04-30 |
| yearly from 2028-02-29 | 2028–2032 | 2028-02-29, 2029-02-28, 2030-02-28, 2031-02-28, 2032-02-29 |
| quarterly from 2026-11-30 | 2026–2027 | 2026-11-30, 2027-02-28, 2027-05-30, 2027-08-30, 2027-11-30 |
| weekly from 2026-12-07 | Dec 2026 | 12-07, 12-14, 12-21, 12-28 (four) |
| weekly from 2026-12-07 | 2W 2026-12-21 | 12-21, 12-28 (two) |
| monthly from 2026-01-31, endDate 2026-02-28 | 2026 | 01-31, 02-28 |
| monthly from 2026-01-31, endDate 2026-02-27 | 2026 | 01-31 only |
| daily from 2020-01-01 | D 2026-12-23 | one occurrence (and it must be found without iterating from 2020) |

### 16.3 Shares

| Case | Expected (paise) | Display |
| --- | --- | --- |
| ₹499 yearly, a full month | 49900 / 12 = 4158.333333 | ₹41.58 |
| ₹499 yearly, a full quarter | 12475 | ₹124.75 |
| ₹499 yearly, one day | 49900 / 365 = 136.712329 | ₹1.37 |
| ₹499 yearly in Y | 49900 (one occurrence) | ₹499 |
| ₹60,000 monthly, one day | 6000000 × 12 / 365 = 197260.273973 | ₹1,972.60 |
| the same with savings 20%: budget for the day | 157808.219178 | ₹1,578.08 |
| ₹60,000 monthly, a week | 6000000 × 84 / 365 = 1380821.917808 | ₹13,808.22 |
| ₹60,000 monthly, a full fortnight | 6000000 × 168 / 365 = 2761643.835616 | ₹27,616.44 |
| ₹60,000 monthly, the stub fortnight 2029-12-31 … 2030-01-06 | 1380821.917808 (half) | ₹13,808.22 |
| ₹60,000 monthly starting 2030-01-04, the same stub (3 active days of 7) | 6000000 × 12 × 3 / 365 = 591780.821918 | ₹5,917.81 |
| ₹60,000 monthly starting 2026-12-17, week 2026-12-14 … 20 (4 of 7 days) | 789041.095890 | ₹7,890.41 |
| ₹3,000 quarterly, a month | 100000 | ₹1,000 |
| ₹1,200 yearly starting 2026-03-16, March 2026 (16 of 31 days) | 10000 × 16 / 31 = 5161.290323 | ₹51.61 |
| ₹100 weekly, one day | 10000 / 7 = 1428.571429 | ₹14.29 |
| ₹100 daily in D; in W; in M (Dec) | 10000; 70000; 310000 (occurrences) | |
| ₹499 yearly from 2026-11-15: Feb 2027 vs Mar 2027 | both 4158.333333 | |
| ₹499 yearly from 2026-11-15, endDate 2026-12-10: Dec 2026 (10 of 31 days) | 4158.333333 × 10 / 31 = 1341.397849 | |

### 16.4 Fixture A: figures, averages, projections

Clock: `fixedClock('2026-12-23', 0.5)` (a Wednesday, noon).

Tags: `food` "Food", `home` "Home", `fun` "Fun" (expense); `salary` "Salary"
(income). Orders 0, 1, 2 and 0.

| Id | Kind | Tag | Amount | Details |
| --- | --- | --- | --- | --- |
| S1 | income series | salary | ₹60,000 | monthly from 2026-10-01, savings 20% |
| S2 | expense series | home | ₹20,000 | monthly from 2026-10-05, memo "Rent" |
| S3 | expense series | fun | ₹499 | yearly from 2026-11-15, memo "Streaming" |
| S4 | expense series | food | ₹100 | weekly from 2026-12-07, endDate 2026-12-21 |
| E1 | expense | food | ₹280 | 2026-10-12 |
| E2 | expense | food | ₹1,500 | 2026-11-03 |
| E3 | expense | fun | ₹800 | 2026-11-20 |
| E4 | expense | food | ₹450 | 2026-12-02, memo "Lunch" |
| E5 | expense | food | ₹320 | 2026-12-23 |
| E6 | expense | fun | ₹1,200 | 2026-12-30 (future-dated) |
| E7 | income | salary | ₹5,000 | 2026-12-10, memo "Bonus", savings 0 |
| E8 | expense | food | ₹999 | 2026-12-05, **soft-deleted** (must change nothing) |

Earliest record: 2026-10-01.

**Past months (M):**

| | Oct 2026 | Nov 2026 |
| --- | --- | --- |
| income | 6000000 | 6000000 |
| budget | 4800000 | 4800000 |
| spending | 2028000 | 2232217.777778 |
| variableSpending | 28000 | 230000 |
| underOver | 2772000 | 2567782.222222 |
| savings | 3972000 | 3767782.222222 |

November's spending is 2000000 (S2) + 4158.333333 × 16 / 30 = 2217.777778
(S3, active 15–30 Nov) + 150000 + 80000. S3 contributes nothing in October.

**Current period, per type:**

| | D 12-23 | W 12-21 | 2W 12-21 | M Dec | 3M Q4 | Y 2026 |
| --- | --- | --- | --- | --- | --- | --- |
| income | 197260.273973 | 1380821.917808 | 2761643.835616 | 6500000 | 18500000 | 18500000 |
| budget | 157808.219178 | 1104657.534247 | 2209315.068493 | 5300000 | 14900000 | 14900000 |
| spending | 97890.136986 | 503230.958904 | 1084461.917808 | 2231158.333333 | 6491373.097826 | 6534900 |
| variableSpending | 32000 | 32000 | 152000 | 197000 | 455000 | 455000 |
| underOver | 59918.082192 | 601426.575342 | 1124853.150685 | 3068841.666667 | 8408626.902174 | 8365100 |
| savings | 99370.136986 | 877590.958904 | 1677181.917808 | 4268841.666667 | 12008626.902174 | 11965100 |

Series contributions behind those columns:

| | D | W | 2W | M | 3M | Y |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | 197260.273973 (share) | 1380821.917808 (share) | 2761643.835616 (share) | 6000000 (1 occ) | 18000000 (3 occ) | 18000000 (3 occ) |
| S2 | 65753.424658 (share) | 460273.972603 (share) | 920547.945205 (share) | 2000000 (1 occ) | 6000000 (3 occ) | 6000000 (3 occ) |
| S3 | 136.712329 (share) | 956.986301 (share) | 1913.972603 (share) | 4158.333333 (share) | 6373.097826 (share, 47 of 92 days) | 49900 (1 occ) |
| S4 | 0 (share, ended) | 10000 (12-21) | 10000 (12-21 only; 12-28 is after endDate) | 30000 (3 occ) | 30000 | 30000 |

E6 (dated the 30th) is inside the fortnight, month, quarter and year, so it
counts there today (decisions #4); it is outside the day and the week.

**Averages** as of 2026-12-23:

| | D | W | 2W | M | 3M | Y |
| --- | --- | --- | --- | --- | --- | --- |
| count | 83 | 12 | 6 | 2 | 0 | 0 |
| first period | D 2026-10-01 | W 2026-09-28 | 2W 2026-09-28 | M 2026-10 | – | – |
| income | 203284.370358 | 1373173.515982 | 2746347.031963 | 6000000 | null | null |
| budget | 163832.315564 | 1106872.146119 | 2213744.292237 | 4800000 | null | null |
| spending | 66555.954071 | 449244.611872 | 898489.223744 | 2130108.888889 | null | null |
| variableSpending | 3650.602410 | 25250 | 50500 | 129000 | null | null |
| underOver | 97276.361493 | 657627.534247 | 1315255.068493 | 2669891.111111 | null | null |
| savings | 136728.416287 | 923928.904110 | 1847857.808219 | 3869891.111111 | null | null |

The W and 2W averages start with a period that begins on 2026-09-28, before
the first record; that partial first period is included (decisions #3), with
S1 pro-rated by active days.

**Projections** at noon:

| | D | W | 2W | M | 3M / Y |
| --- | --- | --- | --- | --- | --- |
| spending | 99715.438191 | 519463.101761 | 1125944.060665 | 2266529.301075 | = actual |
| underOver | 58092.780987 | 585194.432485 | 1083371.007828 | 3033470.698925 | = actual |
| savings | 97544.835781 | 861358.816047 | 1635699.774951 | 4233470.698925 | = actual |
| income, budget | = actual | = actual | = actual | = actual | = actual |

M check: 2231158.333333 + 129000 × 8.5 / 31 = 2231158.333333 + 35370.967742.
In 3M and Y, `count` is 0, so projections equal actuals, every `average` is
`null` and every `direction` is `'none'`.

**Per tag, M view (December):**

| Tag | total | variable | avg total | avg variable | projected |
| --- | --- | --- | --- | --- | --- |
| food | 107000 | 77000 | 89000 | 89000 | 131403.225806 |
| fun | 124158.333333 | 120000 | 41108.888889 | 40000 | 135126.075269 |
| home | 2000000 | 0 | 2000000 | 0 | 2000000 |
| salary (income) | 6500000 | 500000 (E7) | 6000000 | 0 | 6500000 |

**Insights, M view:** summary directions: budget `up` (30,335 vs 26,699),
spending `up` (22,665 vs 21,301), income `up`, savings `up`. `mostSpendy` =
fun, variable 120000, share 120000 / 197000 = 0.609137. `biggestJump` = fun
(change +94017.186380). `biggestDrop` = `null` (food is +42403.225806, home
is 0). Tag cards, in order: food, home, fun.

The clock moving changes only projections: at `dayFraction` 0.75 the M
fraction is 8.25 / 31 and projected spending is 2231158.333333 + 129000 ×
8.25 / 31 = 2265488.978495; figures and averages are unchanged.

### 16.5 Fixture A: History

**M view, December 2026, Group by Date, `all`, no search.** income 6500000,
spending 2231158.333333, rowCount 10.

- `repeating`: count 1, spending 4158.333333, income 0, rows: S3 share
  (`seriesAmount` 49900, `frequency` 'yearly').
- `days`, newest first: 12-30 [E6]; 12-23 [E5]; 12-21 [S4 occ]; 12-14 [S4
  occ]; 12-10 [E7]; 12-07 [S4 occ]; 12-05 [S2 occ]; 12-02 [E4]; 12-01 [S1
  occ]. E8 does not appear.

| Query on that card | income | spending | rowCount |
| --- | --- | --- | --- |
| `nonRecurring` | 500000 | 197000 | 4 |
| `recurring` | 6000000 | 2034158.333333 | 6 |
| `all`, search `"fun"` | 0 | 124158.333333 | 2 (S3 share, E6) |
| `all`, search `"  RENT "` | 0 | 2000000 | 1 |
| `all`, search `"zzz"` | 0 | 0 | 0 (the period is omitted from `historySummaries`) |

**M view, December, Group by Tag, `all`.** Groups in order: Salary 6500000
(100%); Home 2000000 (89.639537%); Fun 124158.333333 (5.564748%); Food 107000
(4.795715%). Fun's rows: the S3 share row first, then E6.

**D view, 2026-12-23, Group by Date, `all`.** income 197260.273973, spending
97890.136986, rowCount 4. `repeating`: count 3, income 197260.273973,
spending 65890.136986, rows in order S1, S2, S3 (S4 has ended, so no row).
`days`: 12-23 [E5].

**Y view, 2026, Group by Date, `all`.** `repeating` is `null`. Rows: three S1
occurrences, three S2 occurrences, one S3 occurrence (11-15, 49900), three S4
occurrences and E1–E7: rowCount 17, income 18500000, spending 6534900.

**Twelve rows.** A dataset with only "monthly ₹2,000 from 2026-01-31": Y view
2026 has twelve `OccurrenceRow`s on the dates in §16.2, spending 2400000; M
view February 2026 has one row dated 02-28; D view 2026-02-28 has a Repeating
group with one share row of 200000 × 12 / 365 = 6575.342466 and no day rows.

**History range.** `historySummaries(ix, 'M', all, '2026-12-23')` for Fixture
A lists Dec, Nov, Oct 2026 in that order. With an extra one-off dated
2027-02-10 it lists Feb 2027, Jan 2027 (S1, S2 occurrences and the S3 share),
Dec, Nov, Oct.

All seven invariants of §11.3 must be checked on Fixture A for every period
type, both groupings and all three views, and on a seeded random dataset.

### 16.6 Merge

| Local | Incoming | Winner |
| --- | --- | --- |
| absent | present (live or deleted) | incoming (`added`) |
| `updatedAt` 100, amount 500 | `updatedAt` 200, amount 700 | incoming (`updated`) |
| `updatedAt` 200 | `updatedAt` 100 | local (`unchanged`) |
| edited at 150, live | deleted at 200 | incoming: deleted |
| deleted at 200 | edited at 250, live | incoming: live again |
| `updatedAt` 300, live | `updatedAt` 300, deleted | deleted |
| `updatedAt` 300, live, memo "a" | `updatedAt` 300, live, memo "b" | memo "b" (greater canonical JSON), from either direction |
| identical | identical | `unchanged` |

Also: two devices that each ran `seedTags()` merge to exactly 20 tags; if one
renamed `seed-expense-food` at time 5000, the merged tag has the new name.
Phone → laptop → phone: `merge(P, merge(L, P))` has the same records as
`merge(P, L)`.

### 16.7 Backup and CSV

- `parseBackup(serializeBackup(ds, settings, t))` returns an equal dataset
  and settings, including soft-deleted records; serialising again gives
  identical text.
- One test per row of the validation table in §13.3, and a file with two
  problems reports both.
- `replaceFromBackup` keeps the local `deviceId` and sets `lastBackupAt` to
  the file's `exportedAt`.
- `csvField`: `Lunch` → `Lunch`; `Flowers, card` → `"Flowers, card"`;
  `He said "hi"` → `"He said ""hi"""`; a two-line memo is quoted with the
  newline kept; `=SUM(A1)` → `'=SUM(A1)`; `=1,2` → `"'=1,2"`.
- Fixture A `transactionsCsv` at 2026-12-23: header plus 17 rows (E1–E7,
  including future-dated E6; S1 ×3, S2 ×3, S3 ×1, S4 ×3; the 12-30 row is the
  one-off E6 only). First data row: `2026-10-01,income,60000.00,Salary,,true,monthly`.

### 16.8 Import (Phase 7)

With `tz: 'Asia/Kolkata'`:

| Rows | Expected |
| --- | --- |
| `2026-03-14 08:21:35 +0000,280,Food ,` | one-off, 2026-03-14, 28000, tag "Food", no memo |
| `2026-03-02 11:05:10 +0000,1500,Gift ,Flowers, card and wrapping` | memo "Flowers, card and wrapping" |
| `2026-03-14 19:00:00 +0000,90,Food ,` | one-off dated **2026-03-15** (00:30 IST) |
| `…,2000,Home  ,Broadband` at 2025-12-31, 2026-01-31, 2026-02-28 18:30:00 +0000 (newest month in file: March) | one monthly series, 200000, from 2026-01-01, no endDate |
| the same three rows when the file's newest month is April | endDate 2026-03-31 |
| Jan–Mar rows plus a one-off dated in May, `today` = 2026-03-18 | `referenceMonth` 2026-03-01: no endDate. Without `today`: endDate 2026-03-31 |
| the fixture pair planned with `tz: 'America/New_York'` | `tzCheck.suspect`, `bestOffsetMinutes` 330 |
| `…,-120.50,Fun ,Refund` | skipped, `negativeAmount` |
| a second `importAdditions` after the first was written (same files, another zone, or a later export) | `refused`, empty `additions` |
| `…,41.583378904109589041095890410958904109,Fun ,Streaming` for Jan–Mar, and `41.58337890410958904` in one of them | one series (grouped at 4158 paise), `spread: true`, yearly, 49900 |
| Jan, Feb, Apr midnight-1st rows of one group (newest month Apr) | series Jan–Feb ending 2026-02-28, plus a one-off on 2026-04-01 flagged `singleInNewestMonth` |
| two identical midnight-1st rows in each of Jan and Feb | two series (lanes 0 and 1) |
| a tag `Fun \uFE0F` and a tag `Fun` | the same tag "Fun" |
| running `planNudgetImport` twice (the second with the tags the first created) | identical ids; `importAdditions` against the first result is refused and empty |
| a spread item exported as ₹30.0000000000001 a month | yearly 36000; quarterly → 9000; monthly → 3000; yearly → 36000 |
| `Europe/London`: rent rows at 23:00 UTC (BST months) and 00:00 UTC (GMT months), Sep–Apr | one open-ended series from 2025-09-01 |

---

## 17. Questions for owner

Each has a default already built into this contract; work proceeds on the
default unless the owner says otherwise.

1. **What the arrows and Biggest Drop/Jump compare.** Default: the
   *projection* for the current period against the average (so early in a
   month things are not all "down"). Alternative: the amount so far.
2. **Which tags get an Insights card.** Default: expense tags with any amount
   in the current period (repeating included). A tag you usually use but have
   not used yet this period has no card until its first entry.
3. **CSV export of repeating items.** Default: one row per occurrence up to
   today, at the full amount, marked repeating. Alternative: one row per
   series (start date, frequency), which is smaller but does not add up by
   year in a spreadsheet.
4. **Future periods in History.** Default: History starts at the current
   period (or the latest future-dated one-off, if later). Repeating items are
   not listed for periods beyond that.
5. **Import: a single midnight-on-the-1st row in the newest month.** Default:
   imported as a one-off and flagged in review, since one row cannot show
   whether it repeats. Alternative: treat it as a new monthly series.
6. **Seed tag emoji** ([§12.1](#121-seed-tags-and-emoji-table)). Defaults
   chosen; all editable in the app. Say so if any should differ from day one.
7. **Savings split precision.** Default: whole percentages only (0–100). The
   "Spending Money / Savings" boxes then show amounts derived from the
   percentage rather than accepting an arbitrary amount.

---

## Revisions

Changes made at the Phase 2 gate review (2026-12-23), after the implementer
and the independent tester had both worked from the frozen text. Each removes
an ambiguity or a contradiction; none changes a rule of the brief or of
[decisions.md](decisions.md). [core-api-notes.md](core-api-notes.md) keeps the
implementer's original readings; where the two differ, this file wins.

| # | Section | Ruling |
| --- | --- | --- |
| R1 | §3, §4.2 | Supported dates are 1900-01-01 … 2999-12-31 (`MIN_DATE`, `MAX_DATE`). Anything that would return a date outside the range throws `RangeError`, `fromEpochDay` and `addDays` included (they used to return an invalid date). A period must lie wholly inside the range. `periodsBetween` no longer steps past the period containing `to`. |
| R2 | §7, §16.4 | `TagFigures.variable` is the one-offs of either kind. The §16.4 table said 0 for Salary; it is 500000 (E7). |
| R3 | §12.4 | `editEntry` / `editSeries` take `Patch<…>`, and the input types allow an explicit `undefined`, so an optional field can be removed under `exactOptionalPropertyTypes`. `undefined` for a required field is ignored. |
| R4 | §12.3 | Decimal parsing accepts at most 13 integer digits (was 15, which can exceed the safe integer range once multiplied by 100). |
| R5 | §13.4, §16.7 | `csvField` applies the formula guard to every value, before quoting. Generated columns are not passed through it. |
| R6 | §13.2 | `MergeCounts` count each distinct incoming id once; local-only ids are not counted; an identical record is `unchanged`. |
| R7 | §13.3 | Backup errors: file-level problems stop the parse with a single error; `schemaVersion` must be a number; paths and the 50-error limit are spelled out. |
| R8 | §11.2 | `rowCount` is >= 1 only in `historySummaries`; `historyCard` may return an empty card. |
| R9 | §10, §11.2 | Data that starts in the future: `chartPoints` is the current period alone; `historySummaries` is empty. |
| R10 | §12.3, §12.4 | `rescaleAmount` with `from === to` returns the amount unchanged. `reorderTags` ignores soft-deleted tags. Tag names are whitespace-normalised and memos trimmed, identically in `ops.ts` and `parseBackup`. |
| R11 | §15 | The benchmark is the implementer's `perf.impl.test.ts`; the independent suite does not repeat it. |
| R12 | §1 | `canonicalJson` lives in `merge.ts`. Test fixtures are outside `tsconfig.core.json`. `fc.assert` must be awaited; ESLint enforces it. |
| R13 | §1, §14, §16.8 | Phase 7 finalised the import contract. Module is `import/` (parse, detect, review, commit, hash), not `import/nudget.ts`. `planNudgetImport` takes a list of files in any order and returns an `ImportReview` (counts, series with detected/typed amounts, tags with use counts, flagged entries, monthly totals next to the file's own) without `now`; `now` moves to `importDataset` / `importAdditions`, which returns `{ additions, alreadyPresent }`. Review edits are `editImportSeries` / `editImportTag` returning `Result`. Issues gain `file`, `skipped` and the codes `duplicateFile` and `emptyTag`; flags gain `fractionalAmount`. `stableId` is UUID-shaped (SHA-256, version 8) instead of prefix + hex. Tag case policy, rescale base and the cached zone conversion are spelled out. |
| R14 | §14, §16.8 | Architect review of the import core. **A repeat import is refused**: `importAdditions` returns `{ additions, alreadyPresent, priorImport, refused }`; new `priorImportCount` and `isImportId`. Entry ids use the parsed instant and paise, not the exported text. The end-date rule uses `referenceMonth` (`newestMonth` capped at the month of the new optional `today`); `detectSeries` and the review expose `referenceMonth`, `newestSeriesMonth`. New `tzCheck` / `bestMidnightOffset` warn about a wrong zone. Negative amounts are skipped as `negativeAmount` and must be shown prominently. A soft-deleted tag with a new tag's id is revived. The acceptance oracle no longer shares the parser. Rulings kept: candidates are midnight on the 1st only; `fractionalAmount`; "Untagged"; totals of imported data only; rescale from the exported monthly paise. |
| R15 | §8, §10 | Phase 5–6 gate. `averages` is memoised inside core, per index and period type, for as long as `today` stays in the same period. `insights` and `chartPoints` keep their signatures and get the cached value, so the minute tick recomputes projections only. Results are unchanged (tested against an uncached index). |
| R16 | §11, BRIEF §7.1/§7.4 | Phase 5–6 gate, UI rulings. **Today list** (Transactions, wide screens): a log of dated items, not the D period. It shows the one-offs dated today and each occurrence of a repeating item falling today, at the full amount and marked repeating; never shares. Its header totals add up the rows listed and so differ by design from History's "Today" card and Insights' D figures, which spread longer-interval items (§6.2). **History, D view**: a card is one day and its title is the date, so it has no date divider. **Upcoming**: a dated row after today (a future-dated one-off, or an occurrence later in the current period) is listed and counted as §6.2 and decisions #4 require, and labelled "Upcoming". **Edits** of a record that has been deleted meanwhile are refused by the store (`RangeError`), so "From a date onward" can never copy a live series out of a deleted one; Undo is unaffected. |
| R17 | §5.1, decisions #15 | New `nextOccurrenceOnOrAfter(s, date): LocalDate \| null`: the first occurrence on or after `date` (one falling on `date` counts), with month-end clamping as `occurrenceDate`; `null` when `endDate` is before it. Edit Transaction uses it for the default "From a date onward" date. |
| R18 | §14, BRIEF §9.3 | Phase 7 gate, import UI rulings. **Tags on a first-run import**: an import creates only the tags the files use (plus "Untagged" when a row has none); it does not add the Start fresh seed set (decisions #11 is about Start fresh). The owner's real categories arrive in their own order of use, without seed tags they never chose; any other tag is one tap away in Edit Tags, and a kind with no tag yet still shows the Edit Tags chip. After Start fresh, a file tag is matched to a seed tag by name (case-insensitive) and nothing is duplicated. **Review totals**: the screen lists the last six months and also states the check for EVERY month of the files (`importMonthlyTotals(review)` with no `months`), with the earlier months one tap away. **Fields in review**: amount and savings fields apply on leaving the field; Import leaves the focused field first and refuses to go on while one holds something unusable, so what is shown is what is written (iOS keeps focus on a text field when a button is tapped). **Tags changed since planning**: the UI compares the live tags (id, kind, name) at confirm with those the review was planned against and re-plans instead of writing when they differ. **Zone suggestions** for `tzCheck.bestOffsetMinutes` use each zone's offset in the files' newest month and six months before it, never today's, and never offer the zone in use. Renamed zones (`Asia/Calcutta`) are shown and searched by their current name; the id passed to core is the browser's. **Undoing an import** restores the pre-import snapshot, which also removes everything entered since; the confirmation counts those entries and repeating items and says so. **Tag emoji** in review follow the Tags sheet's rule (`pickEmoji`: one emoji, text refused). |

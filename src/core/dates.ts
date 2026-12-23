// LocalDate arithmetic (docs/core-api.md §3). All arithmetic is integer
// arithmetic on epoch days; no local-time Date API is used.
import type { EpochMs, LocalDate } from './types';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** First and last supported dates (docs/core-api.md §3). Nothing in core returns a date outside them. */
export const MIN_DATE = '1900-01-01' as LocalDate;
export const MAX_DATE = '2999-12-31' as LocalDate;

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** m is 1..12. */
export function daysInMonth(y: number, m: number): number {
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new RangeError(`Bad month ${m}`);
  return m === 2 && isLeapYear(y) ? 29 : (DIM[m - 1] as number);
}

function validParts(y: number, m: number, d: number): boolean {
  return (
    Number.isInteger(y) &&
    Number.isInteger(m) &&
    Number.isInteger(d) &&
    y >= 1900 &&
    y <= 2999 &&
    m >= 1 &&
    m <= 12 &&
    d >= 1 &&
    d <= daysInMonth(y, m)
  );
}

/** True for a syntactically exact `YYYY-MM-DD` that is a real calendar date, years 1900–2999. */
export function isLocalDate(s: string): s is LocalDate {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  return validParts(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Validates and brands. Throws RangeError if not `isLocalDate`. */
export function toLocalDate(s: string): LocalDate {
  if (!isLocalDate(s)) throw new RangeError(`Not a LocalDate: ${String(s)}`);
  return s;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function format(y: number, m: number, d: number): LocalDate {
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}` as LocalDate;
}

export function ymd(d: LocalDate): { y: number; m: number; d: number } {
  return {
    y: Number(d.slice(0, 4)),
    m: Number(d.slice(5, 7)),
    d: Number(d.slice(8, 10)),
  };
}

/** Builds a date; throws RangeError if it is not a real date (no overflow wrapping). */
export function fromYmd(y: number, m: number, d: number): LocalDate {
  if (!validParts(y, m, d)) throw new RangeError(`Not a real date: ${y}-${m}-${d}`);
  return format(y, m, d);
}

// Days from civil (H. Hinnant), proleptic Gregorian, epoch 1970-01-01 = 0.
function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z0: number): [number, number, number] {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return [y, m, d];
}

/** Internal helper: epoch day of a (y, m, d) triple, no validation. */
export function epochDayFromYmd(y: number, m: number, d: number): number {
  return daysFromCivil(y, m, d);
}

/** 2026-12-23 → 20810; 1970-01-01 → 0. */
export function epochDay(d: LocalDate): number {
  const y =
    (d.charCodeAt(0) - 48) * 1000 + (d.charCodeAt(1) - 48) * 100 + (d.charCodeAt(2) - 48) * 10 + (d.charCodeAt(3) - 48);
  const m = (d.charCodeAt(5) - 48) * 10 + (d.charCodeAt(6) - 48);
  const dd = (d.charCodeAt(8) - 48) * 10 + (d.charCodeAt(9) - 48);
  return daysFromCivil(y, m, dd);
}

const MIN_EPOCH_DAY = daysFromCivil(1900, 1, 1);
const MAX_EPOCH_DAY = daysFromCivil(2999, 12, 31);

/** Throws RangeError for a non-integer or a day outside MIN_DATE … MAX_DATE. */
export function fromEpochDay(n: number): LocalDate {
  if (!Number.isInteger(n)) throw new RangeError(`Epoch day must be an integer: ${n}`);
  if (n < MIN_EPOCH_DAY || n > MAX_EPOCH_DAY) throw new RangeError(`Date out of range (1900–2999): epoch day ${n}`);
  const [y, m, d] = civilFromDays(n);
  return format(y, m, d);
}

export function addDays(d: LocalDate, n: number): LocalDate {
  return n === 0 ? d : fromEpochDay(epochDay(d) + n);
}

/** Whole days from `a` to `b`: positive when b is later. */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return epochDay(b) - epochDay(a);
}

/** Days in the inclusive range; 0 if `to < from`. */
export function daysInclusive(from: LocalDate, to: LocalDate): number {
  return Math.max(0, epochDay(to) - epochDay(from) + 1);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(d: LocalDate): number {
  return isoWeekdayOfEpochDay(epochDay(d));
}

/** Internal: ISO weekday of an epoch day (1970-01-01 was a Thursday = 4). */
export function isoWeekdayOfEpochDay(n: number): number {
  return ((((n + 3) % 7) + 7) % 7) + 1;
}

/**
 * The date `n` months after `anchor`, keeping the anchor's day of month and
 * clamping to the last day of a shorter month.
 */
export function addMonthsClamped(anchor: LocalDate, n: number): LocalDate {
  if (!Number.isInteger(n)) throw new RangeError(`Months must be an integer: ${n}`);
  const { y, m, d } = ymd(anchor);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total - ny * 12 + 1;
  return fromYmd(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

export function minDate(a: LocalDate, b: LocalDate): LocalDate {
  return a <= b ? a : b;
}

export function maxDate(a: LocalDate, b: LocalDate): LocalDate {
  return a >= b ? a : b;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(tz: string): Intl.DateTimeFormat {
  let f = zoneFormatters.get(tz);
  if (!f) {
    // Throws RangeError for an unknown zone.
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    zoneFormatters.set(tz, f);
  }
  return f;
}

/** Wall-clock date and time of an instant in an IANA time zone. */
export function localDateTimeInZone(
  instant: EpochMs,
  tz: string,
): { date: LocalDate; hour: number; minute: number; second: number } {
  const parts = zoneFormatter(tz).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const p = parts.find((x) => x.type === type);
    if (!p) throw new RangeError(`Cannot format instant in ${tz}`);
    return Number(p.value);
  };
  const hour = get('hour');
  return {
    date: fromYmd(get('year'), get('month'), get('day')),
    hour: hour === 24 ? 0 : hour,
    minute: get('minute'),
    second: get('second'),
  };
}

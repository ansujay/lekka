// View-model helpers for the Nudget import screens (BRIEF §9.3). Pure and
// synchronous: no React, no DOM, so they are unit-tested in Node.
import type { ImportIssue, ImportIssueCode, ImportFlag, ImportReview, ImportSeries, ImportTag } from '../../core/import';
import { parseDecimalToPaise } from '../../core/money';
import type { Frequency, Kind, LocalDate, Money, Paise } from '../../core/types';

/** Imported monthly totals may differ from the old app's by up to ₹1 (decisions #9). */
export const MATCH_TOLERANCE: Paise = 100;

// ---------- files ----------

/** The kind a file's header says it is, read from its first non-blank line (as the parser does). */
export function sniffKind(text: string): Kind | null {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let start = 0;
  while (start <= src.length) {
    let end = src.slice(start).search(/\r\n|\n|\r/);
    end = end < 0 ? src.length : start + end;
    const line = src.slice(start, end);
    if (line.trim() !== '') {
      const first = (line.split(',')[0] ?? '').trim().toUpperCase();
      if (first === 'DATE') return 'expense';
      if (first === 'START DATE') return 'income';
      return null;
    }
    if (end >= src.length) break;
    start = end + (src.startsWith('\r\n', end) ? 2 : 1);
  }
  return null;
}

export interface PickedFile {
  readonly name: string;
  readonly size: number;
  readonly text: string;
  readonly kind: Kind | null;
}

/**
 * Adds newly chosen files to those already picked. A file of a kind already
 * held replaces it (picking the expenses file again means "use this one");
 * the same file chosen twice is kept once. At most one file per kind is
 * kept; unrecognised files are kept (once) so the review can say so.
 */
export function addPicked(current: readonly PickedFile[], added: readonly PickedFile[]): PickedFile[] {
  let out = current.slice();
  for (const f of added) {
    out = out.filter((o) => !(o.name === f.name && o.size === f.size) && (f.kind === null || o.kind !== f.kind));
    out.push(f);
  }
  // Expenses first, then incomes, then anything unrecognised.
  const rank = (k: Kind | null): number => (k === 'expense' ? 0 : k === 'income' ? 1 : 2);
  return out.sort((a, b) => rank(a.kind) - rank(b.kind));
}

/** Count of data lines (non-blank, after the header), for the file list. */
export function dataLineCount(text: string): number {
  let n = 0;
  for (const line of text.split(/\r\n|\n|\r/)) if (line.trim() !== '') n++;
  return Math.max(0, n - 1);
}

// ---------- time zones ----------

/** "UTC+05:30", "UTC−03:00", "UTC". */
export function formatOffset(minutes: number): string {
  if (minutes === 0) return 'UTC';
  const abs = Math.abs(minutes);
  const h = String(Math.floor(abs / 60)).padStart(2, '0');
  const m = String(abs % 60).padStart(2, '0');
  return `UTC${minutes < 0 ? '\u2212' : '+'}${h}:${m}`;
}

const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/** The zone's UTC offset in minutes at `at`, or null if the zone is unknown. */
export function zoneOffsetMinutes(tz: string, at: number): number | null {
  let f = offsetFormats.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' });
    } catch {
      return null;
    }
    offsetFormats.set(tz, f);
  }
  const name = f.formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? '';
  const m = /^GMT(?:([+-\u2212])(\d{1,2})(?::?(\d{2}))?)?$/.exec(name);
  if (!m) return null;
  if (!m[1]) return 0;
  const v = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === '+' ? v : -v;
}

function supportedZones(): string[] {
  try {
    const sv = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    return sv ? sv('timeZone') : [];
  } catch {
    return [];
  }
}

function resolvedZone(tz: string): string | null {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * The name the zone list uses for `tz`. Browsers may report a legacy alias
 * for the device ("Asia/Calcutta") while listing the current name
 * ("Asia/Kolkata"); both read the same.
 */
export function canonicalZone(tz: string, list: readonly string[] = supportedZones()): string {
  if (list.length === 0 || list.includes(tz)) return tz;
  const target = resolvedZone(tz);
  if (target === null) return tz;
  for (const z of list) if (resolvedZone(z) === target) return z;
  return tz;
}

let device: string | undefined;

/** This device's zone, by the name the zone list uses. */
export function deviceTimeZone(): string {
  if (device !== undefined) return device;
  let tz: string;
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    tz = 'UTC';
  }
  device = canonicalZone(tz);
  return device;
}

/** Every IANA zone the browser knows, sorted, always holding `include` and UTC. */
export function allTimeZones(include: readonly string[] = []): string[] {
  const set = new Set(supportedZones());
  for (const z of [...include, 'UTC']) set.add(z);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Readable form of a zone id: "Asia/Kolkata" → "Asia / Kolkata", underscores as spaces. */
export function zoneLabel(tz: string): string {
  return tz.replace(/_/g, ' ').replace(/\//g, ' / ');
}

/** Zones whose name contains every word of the query (case-insensitive; "_" and "/" count as spaces). */
export function filterZones(zones: readonly string[], query: string): string[] {
  const words = query.toLowerCase().split(/[\s/_]+/).filter(Boolean);
  if (words.length === 0) return zones.slice();
  return zones.filter((z) => {
    const hay = z.toLowerCase().replace(/[/_]/g, ' ');
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Zones with the given offset at `at`, the preferred ones first, then by
 * name, at most `limit`. Used to turn the zone check's suggested offset into
 * zones the user can pick with one tap.
 */
export function zonesWithOffset(
  zones: readonly string[],
  offsetMinutes: number,
  at: number,
  prefer: readonly string[] = [],
  limit = 3,
): string[] {
  const hits = zones.filter((z) => !/^(Etc\/|GMT|UTC$|UCT$)/.test(z) && zoneOffsetMinutes(z, at) === offsetMinutes);
  const pref = prefer.filter((z) => hits.includes(z));
  const rest = hits.filter((z) => !pref.includes(z));
  const out = [...pref, ...rest].slice(0, limit);
  if (out.length === 0 && offsetMinutes === 0) out.push('UTC');
  return out;
}

// ---------- money and dates ----------

/** Within ±₹1 (decisions #9). `lekka` may carry fractions of a paisa. */
export function withinTolerance(lekka: Money, file: Paise): boolean {
  return Math.abs(lekka - file) <= MATCH_TOLERANCE + 1e-6;
}

/** An amount field's text to paise: a positive decimal with at most two places, or null. */
export function parseRupees(text: string): Paise | null {
  const t = text.trim().replace(/,/g, '').replace(/^₹\s*/, '');
  if (!/^\d*(?:\.\d{0,2})?$/.test(t) || t === '' || t === '.') return null;
  const p = parseDecimalToPaise(t);
  return p !== null && p >= 1 ? p : null;
}

/** Paise as an amount field's text: "499", "41.58", "1250.40". */
export function rupeesText(paise: Paise): string {
  const whole = Math.floor(paise / 100);
  const frac = paise % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Mar 2026". */
export function monthLabel(d: LocalDate): string {
  const [y, m] = d.split('-');
  return `${MONTHS[Number(m) - 1] ?? '?'} ${y ?? ''}`;
}

/** The last day of the month holding `d`. */
export function monthEnd(d: LocalDate): LocalDate {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${d.slice(0, 7)}-${String(last).padStart(2, '0')}` as LocalDate;
}

/** "1 Mar 2026". */
export function dateLabel(d: LocalDate): string {
  const [y, m, day] = d.split('-');
  return `${Number(day)} ${MONTHS[Number(m) - 1] ?? '?'} ${y ?? ''}`;
}

// ---------- monthly totals ----------

export interface MonthRow {
  readonly month: LocalDate;
  readonly label: string;
  readonly income: Money;
  readonly spending: Money;
  readonly fileIncome: Paise;
  readonly fileSpending: Paise;
  readonly incomeOk: boolean;
  readonly spendingOk: boolean;
}

/** The review's monthly totals, newest first, each marked when Lekka's figure is within ±₹1 of the file's. */
export function monthRows(review: Pick<ImportReview, 'monthly'>): MonthRow[] {
  return review.monthly
    .map((m) => ({
      month: m.month,
      label: monthLabel(m.month),
      income: m.income,
      spending: m.spending,
      fileIncome: m.fileIncome,
      fileSpending: m.fileSpending,
      incomeOk: withinTolerance(m.income, m.fileIncome),
      spendingOk: withinTolerance(m.spending, m.fileSpending),
    }))
    .reverse();
}

// ---------- issues, flags and warnings ----------

const ISSUE_TEXT: Record<ImportIssueCode, string> = {
  badHeader: 'Not a Nudget export (unexpected first line)',
  duplicateFile: 'A second file of the same kind',
  tooFewFields: 'Too few fields',
  badTimestamp: 'Date not readable',
  badAmount: 'Amount not readable',
  negativeAmount: 'Negative amount (a refund?): Lekka stores positive amounts only',
  zeroAmount: 'Amount is zero',
  emptyTag: 'No tag: imported under “Untagged”',
  continuationLine: 'Carried on from the line above: added to its memo',
};

export function issueText(code: ImportIssueCode): string {
  return ISSUE_TEXT[code];
}

const FLAG_TEXT: Record<ImportFlag, string> = {
  midnightNotFirst: 'At midnight but not on the 1st: may have been a repeating item',
  singleInNewestMonth: 'A single repeating-style row in the newest month: may be a new repeating item',
  fractionalAmount: 'Amount had many decimals (a share of a longer item?): rounded to the paisa',
};

export function flagText(flag: ImportFlag): string {
  return FLAG_TEXT[flag];
}

/** The amount field of an issue's line ("-120.50"), or null when the line has none. */
export function issueAmount(issue: Pick<ImportIssue, 'text'>): string | null {
  const parts = issue.text.split(',');
  if (parts.length < 2) return null;
  const a = (parts[1] ?? '').trim();
  return a === '' ? null : a;
}

/** The skipped lines, negative amounts first (they change totals the user must re-enter), then by file and line. */
export function skippedIssues(issues: readonly ImportIssue[]): ImportIssue[] {
  const rank = (i: ImportIssue): number => (i.code === 'negativeAmount' ? 0 : 1);
  return issues.filter((i) => i.skipped).sort((a, b) => rank(a) - rank(b) || a.file - b.file || a.line - b.line);
}

/** Issues on lines that were imported anyway (empty tag, continuation lines). */
export function keptIssues(issues: readonly ImportIssue[]): ImportIssue[] {
  return issues.filter((i) => !i.skipped);
}

export type ReviewWarning =
  | { readonly id: 'nothing' }
  | { readonly id: 'timezone'; readonly offsetMinutes: number; readonly found: number; readonly best: number }
  | { readonly id: 'skipped'; readonly count: number; readonly negative: number }
  | { readonly id: 'ended'; readonly newestSeriesMonth: LocalDate | null; readonly referenceMonth: LocalDate }
  | { readonly id: 'flagged'; readonly count: number }
  | { readonly id: 'ignored'; readonly files: readonly number[] };

/** What the review must tell the user before they confirm, most serious first. */
export function reviewWarnings(review: ImportReview): ReviewWarning[] {
  const out: ReviewWarning[] = [];
  if (review.counts.rows === 0) out.push({ id: 'nothing' });
  if (review.tzCheck.suspect) {
    out.push({
      id: 'timezone',
      offsetMinutes: review.tzCheck.bestOffsetMinutes,
      found: review.tzCheck.midnightFirstRows,
      best: review.tzCheck.bestOffsetRows,
    });
  }
  const ignored = review.files.flatMap((k, i) => (k === null ? [i] : []));
  if (ignored.length > 0) out.push({ id: 'ignored', files: ignored });
  const skipped = review.issues.filter((i) => i.skipped && i.code !== 'badHeader' && i.code !== 'duplicateFile');
  if (skipped.length > 0) {
    out.push({ id: 'skipped', count: skipped.length, negative: skipped.filter((i) => i.code === 'negativeAmount').length });
  }
  // Every series detected as ended: the newest repeating rows are older than the reference month.
  if (
    review.referenceMonth !== null &&
    review.series.length > 0 &&
    (review.newestSeriesMonth === null || review.newestSeriesMonth < review.referenceMonth)
  ) {
    out.push({ id: 'ended', newestSeriesMonth: review.newestSeriesMonth, referenceMonth: review.referenceMonth });
  }
  if (review.flagged.length > 0) out.push({ id: 'flagged', count: review.flagged.length });
  return out;
}

/** True when confirming must first be acknowledged (a suspect time zone), per the zone check. */
export function needsZoneAck(review: Pick<ImportReview, 'tzCheck'>): boolean {
  return review.tzCheck.suspect;
}

// ---------- series and tags ----------

export const FREQUENCY_OPTIONS: readonly { readonly id: Frequency; readonly label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'yearly', label: 'Yearly' },
];

const PER: Record<Frequency, string> = {
  daily: 'a day',
  weekly: 'a week',
  monthly: 'a month',
  quarterly: 'a quarter',
  yearly: 'a year',
};

export function perText(f: Frequency): string {
  return PER[f];
}

/** "Since Jan 2026" or "Oct 2025 – Feb 2026". */
export function seriesSpanText(s: Pick<ImportSeries, 'startDate' | 'endDate'>): string {
  return s.endDate === undefined
    ? `Since ${monthLabel(s.startDate)}`
    : `${monthLabel(s.startDate)} – ${monthLabel(s.endDate)}`;
}

export function splitByActive(series: readonly ImportSeries[]): { active: ImportSeries[]; ended: ImportSeries[] } {
  const active: ImportSeries[] = [];
  const ended: ImportSeries[] = [];
  for (const s of series) (s.active ? active : ended).push(s);
  return { active, ended };
}

export function splitTags(tags: readonly ImportTag[]): { created: ImportTag[]; matched: ImportTag[] } {
  return { created: tags.filter((t) => !t.existing), matched: tags.filter((t) => t.existing) };
}

/** The first user-perceived character of a string (an emoji with its modifiers), or ''. */
export function firstGrapheme(text: string): string {
  const t = text.trim();
  if (t === '') return '';
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) {
    const first = new Seg(undefined, { granularity: 'grapheme' }).segment(t)[Symbol.iterator]().next();
    return first.done ? '' : first.value.segment;
  }
  return Array.from(t)[0] ?? '';
}

/** The emoji field's new value: the LAST grapheme typed, so typing over a prefilled emoji replaces it. */
export function emojiFromInput(text: string, previous: string): string {
  const t = text.trim();
  if (t === '') return '';
  if (t.startsWith(previous) && t.length > previous.length && previous !== '') return firstGrapheme(t.slice(previous.length));
  return firstGrapheme(t);
}

/** What the import will create, for the Import button and the done step. */
export function commitCounts(review: Pick<ImportReview, 'counts' | 'tags'>): {
  entries: number;
  series: number;
  newTags: number;
} {
  return { entries: review.counts.entries, series: review.counts.series, newTags: review.tags.filter((t) => !t.existing).length };
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
}

let grouping: Intl.NumberFormat | undefined;

/** An exact amount: "₹1,250.42", or "₹499" when there are no paise. */
export function moneyExact(paise: Paise, symbol: string): string {
  grouping ??= new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const whole = Math.floor(paise / 100);
  const frac = paise % 100;
  return `${symbol}${grouping.format(whole)}${frac === 0 ? '' : `.${String(frac).padStart(2, '0')}`}`;
}

/** Text for an edit the review refused. */
export function editErrorText(code: string): string {
  switch (code) {
    case 'badAmount':
      return 'Enter an amount above zero.';
    case 'badDate':
      return 'Enter a valid date.';
    case 'endBeforeStart':
      return 'The end date is before the start date.';
    case 'badSavingsPct':
      return 'Savings must be a whole number from 0 to 100.';
    default:
      return 'That change could not be made.';
  }
}

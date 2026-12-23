// Test-only helpers for the Nudget import tests. Not re-exported from core.
import expensesCsv from '../../../tests/fixtures/nudget/expenses.csv?raw';
import incomesCsv from '../../../tests/fixtures/nudget/incomes.csv?raw';
import londonCsv from '../../../tests/fixtures/nudget/expenses-london.csv?raw';
import { figuresForRange } from '../figures';
import { buildIndex } from '../index-data';
import type { Dataset, LocalDate } from '../types';

export { expensesCsv, incomesCsv, londonCsv };

/** Exact decimal string → rational paise numerator at 10^-40 rupee, as BigInt. */
const SCALE_DIGITS = 40;
function exactUnits(text: string): bigint {
  const [i = '0', f = ''] = text.split('.');
  return BigInt((i || '0') + f.padEnd(SCALE_DIGITS, '0').slice(0, SCALE_DIGITS));
}
const UNITS_PER_PAISA = 10n ** BigInt(SCALE_DIGITS - 2);

export interface MonthTotals {
  income: number;
  spending: number;
}

/**
 * What the old app showed: the EXACT sum of each local month's exported
 * amounts (no rounding until the end), in paise as a float.
 *
 * An independent oracle: it shares NO code with the importer. Lines are split
 * here, the header decides the kind here, the local month comes straight
 * from Intl, and amounts are summed as exact big integers. Lines the old app
 * could not have written (no timestamp, no plain positive amount) are left
 * out, as the importer reports them as skipped.
 */
export function oldAppMonthlyTotals(files: readonly string[], tz: string): Map<string, MonthTotals> {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' });
  const sums = new Map<string, { income: bigint; spending: bigint }>();
  for (const text of files) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).filter((l) => l.trim() !== '');
    const header = (lines.shift() ?? '').toUpperCase();
    const income = header.startsWith('START DATE');
    if (!income && !header.startsWith('DATE')) continue;
    for (const line of lines) {
      const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) \+0000,(\d+(?:\.\d+)?),[^,]*,/.exec(line);
      if (!m) continue;
      const u = exactUnits(m[3] as string);
      if (u < UNITS_PER_PAISA / 2n) continue; // rounds to nothing
      const parts = fmt.formatToParts(new Date(`${m[1]}T${m[2]}Z`));
      const part = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
      const month = `${part('year')}-${part('month')}`;
      let s = sums.get(month);
      if (!s) sums.set(month, (s = { income: 0n, spending: 0n }));
      if (income) s.income += u;
      else s.spending += u;
    }
  }
  const out = new Map<string, MonthTotals>();
  const toPaise = (u: bigint): number => Number(u / UNITS_PER_PAISA) + Number(u % UNITS_PER_PAISA) / Number(UNITS_PER_PAISA);
  for (const [m, s] of sums) out.set(m, { income: toPaise(s.income), spending: toPaise(s.spending) });
  return out;
}

/** Lekka's monthly income/spending for a dataset over the given months. */
export function lekkaMonthlyTotals(ds: Dataset, months: readonly string[]): Map<string, MonthTotals> {
  const sorted = [...months].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const out = new Map<string, MonthTotals>();
  if (!first || !last) return out;
  const figs = figuresForRange(buildIndex(ds), 'M', `${first}-01` as LocalDate, `${last}-01` as LocalDate);
  for (const f of figs) out.set(f.period.start.slice(0, 7), { income: f.income, spending: f.spending });
  return out;
}

/** Largest |Lekka − old app| over every month of the file, in paise. */
export function maxMonthlyDiff(ds: Dataset, files: readonly string[], tz: string): number {
  const old = oldAppMonthlyTotals(files, tz);
  const lekka = lekkaMonthlyTotals(ds, [...old.keys()]);
  let worst = 0;
  for (const [m, o] of old) {
    const l = lekka.get(m) ?? { income: 0, spending: 0 };
    worst = Math.max(worst, Math.abs(l.income - o.income), Math.abs(l.spending - o.spending));
  }
  return worst;
}

/** Builds a Nudget export file from rows [timestamp, amount, tag, memo]. */
export function nudgetFile(kind: 'expense' | 'income', rows: readonly (readonly [string, string, string, string])[]): string {
  const header = kind === 'expense' ? 'DATE, COST, TAG, MEMO' : 'START DATE, AMOUNT, TAG, MEMO';
  return [header, ...rows.map((r) => r.join(','))].join('\n') + '\n';
}

/** UTC timestamp text of local midnight on the 1st of a month in IST (UTC+5:30). */
export function istFirst(y: number, m: number): string {
  const ms = Date.UTC(y, m - 1, 1) - 330 * 60_000;
  return utcStamp(ms);
}

export function utcStamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
    `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} +0000`
  );
}

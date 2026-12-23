// Paise helpers, rounding, formatting and exact decimal parsing
// (docs/core-api.md §12.3).
import type { Frequency, Money, Paise } from './types';

/** amount × (100 − (savingsPct ?? 0)) / 100. Not rounded. */
export function spendingPortion(amount: Money, savingsPct?: number): Money {
  const pct = savingsPct ?? 0;
  return pct === 0 ? amount : (amount * (100 - pct)) / 100;
}

/** amount × (savingsPct ?? 0) / 100. Not rounded. */
export function savingsPortion(amount: Money, savingsPct?: number): Money {
  const pct = savingsPct ?? 0;
  return pct === 0 ? 0 : (amount * pct) / 100;
}

/** Whole rupees for display: round half away from zero; never -0. */
export function roundRupees(paise: Money): number {
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const rem = abs - whole * 100;
  const r = rem >= 50 ? whole + 1 : whole;
  if (r === 0) return 0;
  return paise < 0 ? -r : r;
}

let inrFormat: Intl.NumberFormat | undefined;

/** Display string: symbol + Indian grouping of |roundRupees(paise)|, U+2212 for negatives. */
export function formatMoney(paise: Money, symbol: string): string {
  inrFormat ??= new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
  const r = roundRupees(paise);
  const body = `${symbol}${inrFormat.format(Math.abs(r))}`;
  return r < 0 ? `\u2212${body}` : body;
}

/** Keypad value (whole rupees, a non-negative integer) to paise. */
export function rupeesToPaise(rupees: number): Paise {
  if (!Number.isSafeInteger(rupees) || rupees < 0) throw new RangeError(`Bad rupee amount: ${rupees}`);
  return rupees * 100;
}

/**
 * Most integer (rupee) digits a decimal may have. 13 digits × 100 is always a
 * safe integer number of paise; 14 need not be.
 */
const MAX_INT_DIGITS = 13;

const DECIMAL_RE = /^(\d*)(?:\.(\d*))?$/;

interface Decimal {
  readonly int: string; // leading zeros stripped, may be ''
  readonly frac: string; // as written
}

function parseDecimal(text: string): Decimal | null {
  if (typeof text !== 'string') return null;
  const m = DECIMAL_RE.exec(text);
  if (!m) return null;
  const int = m[1] ?? '';
  const frac = m[2] ?? '';
  if (int.length === 0 && frac.length === 0) return null;
  const stripped = int.replace(/^0+/, '');
  if (stripped.length > MAX_INT_DIGITS) return null;
  return { int: stripped, frac };
}

/** Parses a non-negative decimal string exactly; rounds half up to the paisa. */
export function parseDecimalToPaise(text: string): Paise | null {
  const dec = parseDecimal(text);
  if (!dec) return null;
  const two = (dec.frac + '00').slice(0, 2);
  const third = dec.frac.length > 2 ? dec.frac.charCodeAt(2) - 48 : 0;
  let v = BigInt(dec.int || '0') * 100n + BigInt(two);
  if (third >= 5) v += 1n;
  if (v > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(v);
}

/** Number of decimal places after removing trailing zeros; null if not a valid decimal. */
export function significantDecimals(text: string): number | null {
  const dec = parseDecimal(text);
  if (!dec) return null;
  return dec.frac.replace(/0+$/, '').length;
}

/** `text` × `factor`, exact, rounded half up to the whole rupee, in paise. */
export function multiplyDecimalToRupees(text: string, factor: number): Paise | null {
  const dec = parseDecimal(text);
  if (!dec) return null;
  if (!Number.isSafeInteger(factor) || factor < 1) throw new RangeError(`Bad factor: ${factor}`);
  const scale = 10n ** BigInt(dec.frac.length);
  const value = BigInt((dec.int || '0') + dec.frac) * BigInt(factor);
  const rupees = (2n * value + scale) / (2n * scale);
  const paise = rupees * 100n;
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(paise);
}

// occurrencesPerYear as an exact fraction [numerator, denominator].
const OPY_FRACTION: Readonly<Record<Frequency, readonly [bigint, bigint]>> = {
  daily: [365n, 1n],
  weekly: [365n, 7n],
  monthly: [12n, 1n],
  quarterly: [4n, 1n],
  yearly: [1n, 1n],
};

/**
 * Amount after changing frequency, keeping the yearly total, rounded half up
 * to the whole rupee, minimum ₹1. An unchanged frequency returns the amount
 * unchanged (no rounding).
 */
export function rescaleAmount(amountMinor: Paise, from: Frequency, to: Frequency): Paise {
  if (from === to) return amountMinor;
  const [nf, df] = OPY_FRACTION[from];
  const [nt, dt] = OPY_FRACTION[to];
  const num = BigInt(Math.round(amountMinor)) * nf * dt;
  const den = df * nt * 100n;
  const rupees = (2n * num + den) / (2n * den);
  const r = rupees < 1n ? 1n : rupees;
  return Number(r * 100n);
}

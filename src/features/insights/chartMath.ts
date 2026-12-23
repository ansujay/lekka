// Pure layout and label maths for the Insights bar charts (docs/design.md §8.8).
// No money maths happens here: values arrive from core in paise and are only
// positioned, never recomputed.
import { ymd } from '../../core/dates';
import { roundRupees } from '../../core/money';
import type { Period } from '../../core/periods';
import type { PeriodType } from '../../core/types';

/** Narrowest a bar slot may get before older periods are dropped. */
export const MIN_SLOT = 22;
/** Widest slot: with few periods the bars keep a sensible size instead of stretching. */
export const MAX_SLOT = 44;
/** Widest bar (design: min(28px, slot − 6px)). */
export const MAX_BAR = 28;
/** Upper bound on periods ever drawn, so a very wide window stays cheap. */
export const MAX_BARS = 120;

/** How many recent periods fit in `width` px without scrolling (at least 1). */
export function maxBarsFor(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 1;
  return Math.max(1, Math.min(MAX_BARS, Math.floor(width / MIN_SLOT)));
}

export interface SlotLayout {
  readonly slot: number;
  readonly barWidth: number;
  /** Left edge of the first slot; bars are right-aligned so "now" sits at the edge. */
  readonly x0: number;
}

/** Slot geometry for `count` bars in `width` px. */
export function slotLayout(width: number, count: number): SlotLayout {
  const n = Math.max(1, count);
  const slot = Math.min(MAX_SLOT, Math.max(MIN_SLOT, width / n));
  const barWidth = Math.max(2, Math.min(MAX_BAR, slot - 6));
  const x0 = Math.max(0, width - slot * n);
  return { slot, barWidth, x0 };
}

/** The slot index under an x position, or null outside the bars. */
export function slotAt(x: number, layout: SlotLayout, count: number): number | null {
  const i = Math.floor((x - layout.x0) / layout.slot);
  return i >= 0 && i < count ? i : null;
}

/** Smallest "nice" number (1, 2, 2.5, 5 × 10^k) at or above `v`; 0 for non-positive. */
export function niceCeil(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 0;
  const exp = Math.floor(Math.log10(v));
  const base = 10 ** exp;
  const f = v / base;
  const step = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return step * base;
}

export interface Domain {
  readonly lo: number;
  readonly hi: number;
}

/**
 * The value range a chart spans. `signed` (the Budget chart) keeps zero inside
 * and room for negative bars; otherwise the floor is zero. Never empty.
 */
export function chartDomain(values: readonly number[], signed: boolean): Domain {
  let max = 0;
  let min = 0;
  for (const v of values) {
    if (v > max) max = v;
    if (v < min) min = v;
  }
  const hi = niceCeil(max);
  const lo = signed && min < 0 ? -niceCeil(-min) : 0;
  return hi === 0 && lo === 0 ? { lo: 0, hi: 1 } : { lo, hi };
}

/** Maps a value to a y coordinate: `hi` at `top`, `lo` at `bottom`. */
export function yFor(v: number, d: Domain, top: number, bottom: number): number {
  const span = d.hi - d.lo;
  return bottom - ((v - d.lo) / span) * (bottom - top);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function monthOf(m: number): number {
  return Math.min(11, Math.max(0, m - 1));
}

/** "23 Dec". */
export function shortDate(d: Period['start']): string {
  const p = ymd(d);
  return `${p.d} ${MONTHS[monthOf(p.m)]}`;
}

/** Axis label for a period (BRIEF §7.3): dates for D, W and 2W, month initial for M, "Q4 '26" for 3M, year for Y. */
export function axisLabel(type: PeriodType, p: Period): string {
  const s = ymd(p.start);
  switch (type) {
    case 'D':
    case 'W':
    case '2W':
      return shortDate(p.start);
    case 'M':
      return (MONTHS[monthOf(s.m)] ?? 'J').slice(0, 1);
    case '3M':
      return `Q${Math.floor((s.m - 1) / 3) + 1} '${String(s.y % 100).padStart(2, '0')}`;
    case 'Y':
      return String(s.y);
  }
}

/** Spoken or tooltip name for a period: "December 2026", "Week of 21 Dec". */
export function longLabel(type: PeriodType, p: Period): string {
  const s = ymd(p.start);
  const year = type === 'M' || type === '3M' ? ` ${s.y}` : '';
  switch (type) {
    case 'D':
      return `${shortDate(p.start)} ${s.y}`;
    case 'W':
      return `Week of ${shortDate(p.start)} ${s.y}`;
    case '2W':
      return `Fortnight of ${shortDate(p.start)} ${s.y}`;
    case 'M':
      return `${MONTH_LONG[monthOf(s.m)] ?? ''}${year}`;
    case '3M':
      return `Q${Math.floor((s.m - 1) / 3) + 1}${year}`;
    case 'Y':
      return String(s.y);
  }
}

/** Rough width in px of an axis label at the caption size, for skipping. */
export function labelWidth(type: PeriodType): number {
  switch (type) {
    case 'D':
    case 'W':
    case '2W':
      return 40;
    case 'M':
      return 12;
    case '3M':
      return 40;
    case 'Y':
      return 32;
  }
}

/**
 * Indices of the bars whose labels are drawn. Counted back from the newest bar
 * so the current period is always labelled; every `stride`-th bar is kept so
 * labels never overlap.
 */
export function labelIndices(type: PeriodType, count: number, slot: number): number[] {
  const stride = Math.max(1, Math.ceil((labelWidth(type) + 6) / slot));
  const out: number[] = [];
  for (let i = count - 1; i >= 0; i -= stride) out.push(i);
  return out.reverse();
}

/** Next index for an arrow key, clamped; null when the key does nothing. */
export function stepIndex(current: number | null, key: string, count: number): number | null {
  if (count <= 0) return null;
  const last = count - 1;
  switch (key) {
    case 'ArrowLeft':
      return current === null ? last : Math.max(0, current - 1);
    case 'ArrowRight':
      return current === null ? last : Math.min(last, current + 1);
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return null;
  }
}

/**
 * Path of a bar from `base` (the zero line) to `end`, with the far end's two
 * corners rounded by `r` (design: radius 4). Works upward and downward.
 */
export function barPath(x: number, base: number, end: number, w: number, r: number): string {
  const h = Math.abs(end - base);
  const rr = Math.max(0, Math.min(r, h, w / 2));
  const f = (n: number): string => String(Math.round(n * 100) / 100);
  if (rr === 0) return `M${f(x)} ${f(base)}V${f(end)}H${f(x + w)}V${f(base)}Z`;
  if (end <= base) {
    return `M${f(x)} ${f(base)}V${f(end + rr)}a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(-rr)}H${f(x + w - rr)}a${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} ${f(rr)}V${f(base)}Z`;
  }
  return `M${f(x)} ${f(base)}V${f(end - rr)}a${f(rr)} ${f(rr)} 0 0 0 ${f(rr)} ${f(rr)}H${f(x + w - rr)}a${f(rr)} ${f(rr)} 0 0 0 ${f(rr)} ${f(-rr)}V${f(base)}Z`;
}

/**
 * Whether a Budget bar reads "over": signed as displayed, so a bar always
 * agrees with the Budget headline and the Transactions header (−₹0.40 is ₹0 under).
 */
export function isOver(underOver: number): boolean {
  return roundRupees(underOver) < 0;
}

/**
 * Where the lighter projection tip starts. Normally at the end of the actual
 * bar; when the projection crosses zero (Savings going negative) it starts at
 * the zero line, so it does not paint over the actual bar.
 */
export function tipStart(actual: number, projected: number): number {
  return (actual > 0 && projected < 0) || (actual < 0 && projected > 0) ? 0 : actual;
}

/**
 * x and anchor of an axis label: centred under its bar, shifted only as far
 * as needed to stay inside the chart, so a label never reads as belonging to
 * the neighbouring bar.
 */
export function labelPlacement(
  type: PeriodType,
  i: number,
  layout: SlotLayout,
  width: number,
): { readonly x: number; readonly anchor: 'start' | 'middle' | 'end' } {
  const centre = layout.x0 + i * layout.slot + layout.slot / 2;
  const half = labelWidth(type) / 2;
  if (centre + half > width) return { x: width, anchor: 'end' };
  if (centre - half < 0) return { x: 0, anchor: 'start' };
  return { x: centre, anchor: 'middle' };
}

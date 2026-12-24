// History view model (BRIEF §7.4, docs/core-api.md §11): turns core's card
// summaries and lazily built cards into one flat list of items for the
// virtualised list, plus the titles and labels the rows show.
//
// No React and no DOM here, so the flattening and the window maths can be
// unit-tested directly.
import { ymd } from '../../core/dates';
import {
  historyCard,
  type EntryRow,
  type HistoryCard,
  type HistoryCardSummary,
  type HistoryQuery,
  type HistoryRow,
  type HistoryTagGroup,
  type OccurrenceRow,
  type RepeatingGroup,
  type ShareRow,
} from '../../core/history';
import type { DatasetIndex } from '../../core/index-data';
import { tagOf } from '../../core/index-data';
import { formatMoney, roundRupees } from '../../core/money';
import { periodDays, type Period } from '../../core/periods';
import type { Frequency, Kind, LocalDate, Money, Tag } from '../../core/types';
import { indexAt, prefixSums, totalOf, windowRange, type HeightCache, type Range } from './virtual';

// ---------------------------------------------------------------------------
// Items

interface ItemBase {
  /** Stable, unique in the whole list (React key and height-cache key). */
  readonly key: string;
  /** The card this item belongs to (`period.key`). */
  readonly card: string;
  /** Last piece of its card: rounds the bottom corners. */
  readonly last: boolean;
}

export interface HeadItem extends ItemBase {
  readonly type: 'head';
  readonly summary: HistoryCardSummary;
}
/** The body of a card not built yet: one block of estimated height. */
export interface PendingItem extends ItemBase {
  readonly type: 'pending';
  readonly summary: HistoryCardSummary;
}
export interface DividerItem extends ItemBase {
  readonly type: 'divider';
  readonly date: LocalDate;
}
/** A dated row (Group by Date). `sep`: draw the hairline above it. */
export interface RowItem extends ItemBase {
  readonly type: 'row';
  readonly row: EntryRow | OccurrenceRow;
  readonly sep: boolean;
  /** Dated after today: counted in the card (§6.2, decisions #4) but not yet due. */
  readonly upcoming: boolean;
}
export interface RepeatingItem extends ItemBase {
  readonly type: 'repeating';
  readonly group: RepeatingGroup;
  readonly open: boolean;
}
export interface ShareItem extends ItemBase {
  readonly type: 'share';
  readonly row: ShareRow;
}
export interface TagItem extends ItemBase {
  readonly type: 'tag';
  readonly group: HistoryTagGroup;
  readonly open: boolean;
  readonly sep: boolean;
}
export interface TagRowItem extends ItemBase {
  readonly type: 'tagRow';
  readonly row: HistoryRow;
  readonly upcoming: boolean;
}
/** The card's foot and the 12px gap after it. */
export interface GapItem extends ItemBase {
  readonly type: 'gap';
}

export type Item =
  | HeadItem
  | PendingItem
  | DividerItem
  | RowItem
  | RepeatingItem
  | ShareItem
  | TagItem
  | TagRowItem
  | GapItem;

/** Height classes: items of one class have (nearly) the same height. */
export type HeightClass = 'head' | 'divider' | 'row1' | 'row2' | 'gap';

/** Default heights at a 17px root (docs/design.md §8.9), before anything is measured. */
export const DEFAULT_HEIGHTS: Readonly<Record<HeightClass, number>> = {
  head: 56,
  divider: 40,
  row1: 52,
  row2: 64,
  gap: 22,
};

/** Defaults scaled to the root font size: text-bound heights grow with Dynamic Type. */
export function scaledDefaults(rootPx: number): Record<HeightClass, number> {
  const k = rootPx > 0 ? Math.max(1, rootPx / 17) : 1;
  return {
    head: DEFAULT_HEIGHTS.head * k,
    divider: DEFAULT_HEIGHTS.divider * k,
    row1: DEFAULT_HEIGHTS.row1 * k,
    row2: DEFAULT_HEIGHTS.row2 * k,
    gap: DEFAULT_HEIGHTS.gap,
  };
}

export function heightClass(it: Item): HeightClass | null {
  switch (it.type) {
    case 'head':
      return 'head';
    case 'divider':
      return 'divider';
    case 'gap':
      return 'gap';
    case 'pending':
      return null;
    case 'row':
      return it.row.memo || it.upcoming ? 'row2' : 'row1';
    case 'repeating':
      return 'row1';
    case 'share':
      return 'row2';
    case 'tag':
      return 'row2';
    case 'tagRow':
      return it.row.memo || it.upcoming ? 'row2' : 'row1';
  }
}

/**
 * Estimated height of a card body that has not been built: its rows, plus a
 * guess at its date dividers (Group by Date) or tag rows (Group by Tag).
 */
export function pendingHeight(
  s: HistoryCardSummary,
  grouping: HistoryQuery['grouping'],
  est: (c: HeightClass) => number,
): number {
  const n = s.rowCount;
  if (grouping === 'tag') return Math.min(n, 8) * est('row2');
  // A day's card has no date dividers (its title is the date).
  if (s.period.type === 'D') return n * est('row1');
  const days = Math.min(n, periodDays(s.period));
  const dividers = Math.max(1, Math.round(days * 0.6));
  return n * est('row1') + dividers * est('divider');
}

/** Height of an item: measured, or estimated from its class. */
export function itemHeight(
  it: Item,
  heights: HeightCache<HeightClass>,
  grouping: HistoryQuery['grouping'],
): number {
  const cls = heightClass(it);
  if (cls === null) {
    // A card body built before (in this or an earlier model) keeps its last
    // real height, so rebuilding the model after an edit moves nothing.
    return heights.recall(it.key) ?? pendingHeight((it as PendingItem).summary, grouping, (c) => heights.estimate(c));
  }
  return heights.get(it.key, cls);
}

/** Key of a card's pending block. */
export const pendingKey = (card: string): string => `p|${card}`;

/** Key of an expandable item; also the key in the "expanded" set. */
export const repeatingKey = (card: string): string => `rep|${card}`;
export const tagKey = (card: string, tagId: string, kind: Kind): string => `t|${card}|${kind}|${tagId}`;

/** A dated row after `today` (never a share row, which has no date). */
function isUpcoming(row: HistoryRow, today: LocalDate | null): boolean {
  return today !== null && row.type !== 'share' && row.date > today;
}

/**
 * The flat item list. Cards come in the order of `summaries` (newest first).
 * A card that `cardFor` has not built yet is a header plus one pending block.
 * In D view a card is one day and its title is that date, so it gets no date
 * divider. With `today`, rows dated after it are flagged `upcoming`.
 */
export function flatten(
  summaries: readonly HistoryCardSummary[],
  cardFor: (s: HistoryCardSummary) => HistoryCard | undefined,
  expanded: ReadonlySet<string>,
  today: LocalDate | null = null,
): Item[] {
  const out: Item[] = [];
  for (const s of summaries) {
    const card = s.period.key;
    out.push({ type: 'head', key: `h|${card}`, card, last: false, summary: s });
    const built = cardFor(s);
    if (!built) {
      out.push({ type: 'pending', key: pendingKey(card), card, last: true, summary: s });
    } else if (built.grouping === 'date') {
      if (built.repeating) {
        const rk = repeatingKey(card);
        const open = expanded.has(rk);
        out.push({ type: 'repeating', key: rk, card, last: false, group: built.repeating, open });
        if (open) {
          for (const row of built.repeating.rows) {
            out.push({ type: 'share', key: `s|${card}|${row.key}`, card, last: false, row });
          }
        }
      }
      const oneDay = s.period.type === 'D';
      // After the Repeating group a day's rows need the hairline the divider would have given.
      let any = built.repeating !== null;
      for (const day of built.days) {
        if (!oneDay) out.push({ type: 'divider', key: `d|${card}|${day.date}`, card, last: false, date: day.date });
        day.rows.forEach((row, i) => {
          const sep = oneDay ? any : i > 0;
          any = true;
          out.push({ type: 'row', key: `r|${card}|${row.key}`, card, last: false, row, sep, upcoming: isUpcoming(row, today) });
        });
      }
    } else {
      built.tags.forEach((group, i) => {
        const tk = tagKey(card, group.tagId, group.kind);
        const open = expanded.has(tk);
        out.push({ type: 'tag', key: tk, card, last: false, group, open, sep: i > 0 });
        if (open) {
          for (const row of group.rows) {
            out.push({ type: 'tagRow', key: `tr|${tk}|${row.key}`, card, last: false, row, upcoming: isUpcoming(row, today) });
          }
        }
      });
    }
    const lastIx = out.length - 1;
    const tail = out[lastIx];
    if (tail && tail.card === card && !tail.last) out[lastIx] = { ...tail, last: true } as Item;
    out.push({ type: 'gap', key: `g|${card}`, card, last: false });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The model: one per (index, period type, query). Builds cards on demand and
// caches the flat layout until something it depends on changes.

export interface Layout {
  readonly items: readonly Item[];
  readonly offsets: Float64Array;
  readonly total: number;
  /** key → index, for scroll anchoring and keeping the focused row mounted. */
  readonly indexOf: ReadonlyMap<string, number>;
}

export class HistoryModel {
  private readonly cards = new Map<string, HistoryCard>();
  private cardsVersion = 0;
  private cached: {
    cardsVersion: number;
    expanded: ReadonlySet<string>;
    heightsVersion: number;
    heights: HeightCache<HeightClass>;
    layout: Layout;
  } | null = null;
  private flat: { cardsVersion: number; expanded: ReadonlySet<string>; items: Item[] } | null = null;

  constructor(
    private readonly ix: DatasetIndex,
    readonly query: HistoryQuery,
    readonly summaries: readonly HistoryCardSummary[],
    /** Builds a card; injectable for tests. */
    private readonly build: (ix: DatasetIndex, p: Period, q: HistoryQuery) => HistoryCard = historyCard,
    /** Rows dated after it are marked "Upcoming"; null marks none. */
    private readonly today: LocalDate | null = null,
  ) {}

  /** The card for a summary, if it has been built. */
  card(s: HistoryCardSummary): HistoryCard | undefined {
    return this.cards.get(s.period.key);
  }

  /** How many cards have been built (tests, diagnostics). */
  get builtCount(): number {
    return this.cards.size;
  }

  /** Builds the cards of any pending items in `range`. Returns true if it built one. */
  resolve(layout: Layout, range: Range, max = 64): boolean {
    let built = 0;
    for (let i = range.start; i < range.end && built < max; i++) {
      const it = layout.items[i];
      if (it?.type !== 'pending') continue;
      this.cards.set(it.card, this.build(this.ix, it.summary.period, this.query));
      built++;
    }
    if (built > 0) this.cardsVersion++;
    return built > 0;
  }

  /** The flat items and their offsets (memoised on cards, expansion and measurements). */
  layout(expanded: ReadonlySet<string>, heights: HeightCache<HeightClass>): Layout {
    const c = this.cached;
    if (
      c &&
      c.cardsVersion === this.cardsVersion &&
      c.expanded === expanded &&
      c.heights === heights &&
      c.heightsVersion === heights.version
    ) {
      return c.layout;
    }
    let items: Item[];
    if (this.flat && this.flat.cardsVersion === this.cardsVersion && this.flat.expanded === expanded) {
      items = this.flat.items;
    } else {
      items = flatten(this.summaries, (s) => this.cards.get(s.period.key), expanded, this.today);
      this.flat = { cardsVersion: this.cardsVersion, expanded, items };
    }
    const hs = new Float64Array(items.length);
    const indexOf = new Map<string, number>();
    let body = 0;
    items.forEach((it, i) => {
      const h = itemHeight(it, heights, this.query.grouping);
      hs[i] = h;
      indexOf.set(it.key, i);
      if (it.type === 'head') body = 0;
      else if (it.type === 'gap') heights.remember(pendingKey(it.card), body);
      else if (it.type !== 'pending') body += h;
    });
    const offsets = prefixSums(hs);
    const layout: Layout = { items, offsets, total: totalOf(offsets), indexOf };
    this.cached = { cardsVersion: this.cardsVersion, expanded, heightsVersion: heights.version, heights, layout };
    return layout;
  }

  /**
   * Layout and visible range for a viewport, building every card that comes
   * into view first (so a card never shows as a placeholder on screen).
   */
  window(
    expanded: ReadonlySet<string>,
    heights: HeightCache<HeightClass>,
    top: number,
    bottom: number,
    overscan: number,
  ): { layout: Layout; range: Range } {
    let layout = this.layout(expanded, heights);
    let range = windowRange(layout.offsets, top, bottom, overscan);
    // Building a card changes its height, which can bring the next one into
    // view. A few rounds settle it; the cap keeps a pathological case bounded.
    for (let round = 0; round < 8 && this.resolve(layout, range); round++) {
      layout = this.layout(expanded, heights);
      range = windowRange(layout.offsets, top, bottom, overscan);
    }
    return { layout, range };
  }
}

export interface Anchor {
  /** The item at the top of the viewport and its offset. */
  readonly key: string;
  readonly offset: number;
  /** Its card's header and offset: the fallback if the item itself goes (deleted, filtered). */
  readonly headKey: string;
  readonly headOffset: number;
}

/** The item at `y` (list coordinates), for scroll anchoring. */
export function anchorAt(layout: Layout, y: number): Anchor | null {
  const i = indexAt(layout.offsets, Math.max(0, y));
  const it = layout.items[i];
  if (!it) return null;
  const headKey = `h|${it.card}`;
  const hi = layout.indexOf.get(headKey);
  return {
    key: it.key,
    offset: layout.offsets[i] ?? 0,
    headKey,
    headOffset: hi === undefined ? (layout.offsets[i] ?? 0) : (layout.offsets[hi] ?? 0),
  };
}

/**
 * How far to scroll so the anchor stays put on screen in a new layout: by its
 * item if still there, else by its card's header, else not at all.
 */
export function anchorShift(a: Anchor, layout: Layout): number {
  const i = layout.indexOf.get(a.key);
  if (i !== undefined) return (layout.offsets[i] ?? 0) - a.offset;
  const h = layout.indexOf.get(a.headKey);
  if (h !== undefined) return (layout.offsets[h] ?? 0) - a.headOffset;
  return 0;
}

// ---------------------------------------------------------------------------
// Words

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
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
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function weekday(d: LocalDate): string {
  const { y, m, d: day } = ymd(d);
  // Zeller-free: UTC date, Monday = 0.
  const w = (new Date(Date.UTC(y, m - 1, day)).getUTCDay() + 6) % 7;
  return WEEKDAYS[w] ?? '';
}

/** "14 Dec", or "14 Dec 2025" outside the current year. */
export function shortDate(d: LocalDate, today: LocalDate): string {
  const { y, m, d: day } = ymd(d);
  const base = `${day} ${MONTHS[m - 1]}`;
  return y === ymd(today).y ? base : `${base} ${y}`;
}

/** Date divider text: "Mon 21 Dec" (sentence case, docs/design.md §8.9). */
export function dividerText(d: LocalDate, today: LocalDate): string {
  return `${weekday(d)} ${shortDate(d, today)}`;
}

/** Card title for a period ("December", "Oct – Dec 2026", "2026", …). */
export function cardTitle(p: Period, today: LocalDate): string {
  const s = ymd(p.start);
  const e = ymd(p.end);
  const thisYear = ymd(today).y;
  switch (p.type) {
    case 'D':
      if (p.start === today) return 'Today';
      return dividerText(p.start, today);
    case 'W':
    case '2W': {
      const sameYear = s.y === e.y;
      const startText = sameYear ? `${s.d} ${MONTHS[s.m - 1]}` : `${s.d} ${MONTHS[s.m - 1]} ${s.y}`;
      const left = s.m === e.m && sameYear ? `${s.d}` : startText;
      const right = `${e.d} ${MONTHS[e.m - 1]}`;
      const year = !sameYear || e.y !== thisYear ? ` ${e.y}` : '';
      return `${left} – ${right}${year}`;
    }
    case 'M':
      return s.y === thisYear ? (MONTHS_LONG[s.m - 1] ?? '') : `${MONTHS_LONG[s.m - 1]} ${s.y}`;
    case '3M':
      return `${MONTHS[s.m - 1]} – ${MONTHS[e.m - 1]} ${s.y}`;
    case 'Y':
      return String(s.y);
  }
}

/**
 * The period for the compact bar once History is scrolled (docs/design.md
 * §8.3): the card title, always with its year ("December 2026",
 * "14 – 20 Dec 2026", "Mon 21 Dec 2026"), since the bar has no other context.
 */
export function barTitle(p: Period): string {
  const s = ymd(p.start);
  switch (p.type) {
    case 'D':
      return `${weekday(p.start)} ${s.d} ${MONTHS[s.m - 1]} ${s.y}`;
    case 'W':
    case '2W': {
      const e = ymd(p.end);
      const sameYear = s.y === e.y;
      const startText = sameYear ? `${s.d} ${MONTHS[s.m - 1]}` : `${s.d} ${MONTHS[s.m - 1]} ${s.y}`;
      const left = s.m === e.m && sameYear ? `${s.d}` : startText;
      return `${left} – ${e.d} ${MONTHS[e.m - 1]} ${e.y}`;
    }
    case 'M':
      return `${MONTHS_LONG[s.m - 1]} ${s.y}`;
    case '3M':
    case 'Y':
      return cardTitle(p, p.start);
  }
}

export const FREQUENCY_WORD: Readonly<Record<Frequency, string>> = {
  daily: 'daily',
  weekly: 'weekly',
  monthly: 'monthly',
  quarterly: 'quarterly',
  yearly: 'yearly',
};

/** Display name of a tag (a placeholder for an unknown id). */
export function tagName(t: Tag): string {
  return t.name || 'Unknown tag';
}

export function tagFor(ix: DatasetIndex, tagId: string, kind: Kind): Tag {
  return tagOf(ix, tagId, kind);
}

/** "−₹280" / "+₹60,000": the sign is the non-colour cue (docs/design.md §2). */
export function signedMoney(kind: Kind, amount: Money, symbol: string): string {
  return `${kind === 'income' ? '+' : '−'}${formatMoney(amount, symbol)}`;
}

/** "₹499 yearly" for a share row's second line. */
export function shareLine(row: ShareRow, symbol: string): string {
  return `${formatMoney(row.seriesAmount, symbol)} ${FREQUENCY_WORD[row.frequency]}`;
}

/** Second line of a dated row: "Upcoming" for one not yet due, then the memo. */
export function subLine(memo: string | undefined, upcoming: boolean): string {
  return [upcoming ? 'Upcoming' : '', memo ?? ''].filter((x) => x !== '').join(' · ');
}

/** Whole-number percentage for "N% of spending". */
export function percentText(group: HistoryTagGroup): string {
  return `${Math.round(group.percent)}% of ${group.kind === 'income' ? 'earnings' : 'spending'}`;
}

/** Spoken name of a row: "Food, ₹280, 14 Dec, note: lunch". */
export function rowLabel(row: HistoryRow, name: string, symbol: string, today: LocalDate): string {
  // "upcoming" follows the date of a row that is not yet due.
  const parts = [name];
  if (row.type !== 'entry') parts.push(`repeating ${FREQUENCY_WORD[row.frequency]}`);
  const money = formatMoney(row.amount, symbol);
  parts.push(row.kind === 'income' ? `income ${money}` : money);
  if (row.type === 'share') parts.push(`share of ${shareLine(row, symbol)}`);
  else parts.push(row.date > today ? `${shortDate(row.date, today)}, upcoming` : shortDate(row.date, today));
  if (row.memo) parts.push(`note: ${row.memo}`);
  return parts.join(', ');
}

/** Totals for a card header, in words for screen readers. */
export function totalsLabel(income: Money, spending: Money, symbol: string): string {
  const parts: string[] = [];
  if (roundRupees(income) !== 0) parts.push(`income ${formatMoney(income, symbol)}`);
  if (roundRupees(spending) !== 0 || parts.length === 0) parts.push(`spending ${formatMoney(spending, symbol)}`);
  return parts.join(', ');
}

// ---------------------------------------------------------------------------
// Motion (docs/motion.md H1, H2, H4). A row that leaves stays as a "ghost" at
// its old place while its height collapses; the list reads the ghost's live
// height like any other item's, so a card never ends short of its own rows.

/** Items that may enter or leave one at a time with motion. */
const MOVING = new Set<Item['type']>(['row', 'share', 'tagRow', 'divider', 'tag', 'repeating']);
/** More changes than this at once is a batch (an import, a restore): no motion. */
export const MAX_MOVING = 3;

export interface Ghost {
  readonly item: Item;
  /** The key of the item it follows: the nearest earlier item still in the list. */
  readonly after: string;
}

export interface ItemDiff {
  readonly removed: readonly Ghost[];
  /** Keys of items that arrived. */
  readonly added: readonly string[];
}

const built = (l: Layout, card: string): boolean =>
  l.indexOf.has(`h|${card}`) && !l.indexOf.has(pendingKey(card));

/**
 * What changed between two layouts of the same query, within the rendered
 * ranges: rows that left (with the item each followed) and rows that arrived.
 * Only cards built in both count (a card built or dropped is not a change).
 * Null when nothing moved, or when more than MAX_MOVING items did.
 */
export function diffItems(
  old: Layout,
  oldRange: Range,
  now: Layout,
  nowRange: Range,
  skip: ReadonlySet<string> = new Set(),
): ItemDiff | null {
  const removed: Ghost[] = [];
  const added: string[] = [];
  for (let i = oldRange.start; i < oldRange.end; i++) {
    const it = old.items[i];
    if (!it || !MOVING.has(it.type) || skip.has(it.key) || now.indexOf.has(it.key) || !built(now, it.card)) continue;
    let after: string | null = null;
    for (let j = i - 1; j >= 0 && after === null; j--) {
      const k = old.items[j]?.key;
      if (k !== undefined && now.indexOf.has(k)) after = k;
    }
    if (after !== null) removed.push({ item: it, after });
    if (removed.length > MAX_MOVING) return null;
  }
  for (let i = nowRange.start; i < nowRange.end; i++) {
    const it = now.items[i];
    if (!it || !MOVING.has(it.type) || old.indexOf.has(it.key) || !built(old, it.card)) continue;
    added.push(it.key);
    if (removed.length + added.length > MAX_MOVING) return null;
  }
  return removed.length + added.length > 0 ? { removed, added } : null;
}

/**
 * The layout with ghosts put back after the items they followed. A ghost whose
 * key is in the list again (an Undo) or whose anchor has gone is left out.
 */
export function withGhosts(layout: Layout, ghosts: readonly Ghost[], height: (it: Item) => number): Layout {
  const live = ghosts.filter((g) => !layout.indexOf.has(g.item.key) && layout.indexOf.has(g.after));
  if (live.length === 0) return layout;
  const items: Item[] = [];
  const hs: number[] = [];
  const indexOf = new Map<string, number>();
  const push = (it: Item, h: number): void => {
    indexOf.set(it.key, items.length);
    items.push(it);
    hs.push(h);
  };
  const follow = (key: string): void => {
    for (const g of live) {
      if (g.after !== key || indexOf.has(g.item.key)) continue;
      push(g.item, height(g.item));
      follow(g.item.key);
    }
  };
  layout.items.forEach((it, i) => {
    push(it, (layout.offsets[i + 1] ?? 0) - (layout.offsets[i] ?? 0));
    follow(it.key);
  });
  const offsets = prefixSums(hs);
  return { items, offsets, total: totalOf(offsets), indexOf };
}

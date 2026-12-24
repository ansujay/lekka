import { describe, expect, it } from 'vitest';
import { toLocalDate } from '../../core/dates';
import { historyCard, historySummaries, type HistoryQuery } from '../../core/history';
import { buildIndex } from '../../core/index-data';
import { periodContaining } from '../../core/periods';
import { entry, fixtureA, prng, series, tag } from '../../core/test-support/fixtures';
import type { Dataset, Entry, PeriodType } from '../../core/types';
import {
  anchorAt,
  anchorShift,
  barTitle,
  cardTitle,
  DEFAULT_HEIGHTS,
  diffItems,
  MAX_MOVING,
  withGhosts,
  dividerText,
  flatten,
  HistoryModel,
  percentText,
  repeatingKey,
  rowLabel,
  scaledDefaults,
  shareLine,
  subLine,
  tagKey,
  type HeightClass,
} from './model';
import { HeightCache, windowRange } from './virtual';

const d = toLocalDate;
const TODAY = d('2026-12-23');
const ALL: HistoryQuery = { grouping: 'date', view: 'all', search: '' };
const BY_TAG: HistoryQuery = { grouping: 'tag', view: 'all', search: '' };

function heights(): HeightCache<HeightClass> {
  return new HeightCache<HeightClass>(DEFAULT_HEIGHTS);
}

/** Six years, about 5,500 entries, a few series: the size the app must handle. */
function bigDataset(): Dataset {
  const r = prng(7);
  const tags = [tag('a', 'Food', 'expense', 0), tag('b', 'Home', 'expense', 1), tag('pay', 'Salary', 'income', 0)];
  const entries: Entry[] = [];
  const start = Date.UTC(2021, 0, 1);
  for (let i = 0; i < 5500; i++) {
    const day = Math.floor((i / 5500) * 2183);
    const date = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
    entries.push(entry(`e${i}`, 'expense', r() < 0.5 ? 'a' : 'b', 100 * (1 + Math.floor(r() * 900)), date, { createdAt: i, ...(r() < 0.4 ? { memo: 'note' } : {}) }));
  }
  return {
    tags,
    entries,
    series: [
      series('s1', 'income', 'pay', 6_000_000, 'monthly', '2021-01-01'),
      series('s2', 'expense', 'b', 49_900, 'yearly', '2021-03-15'),
      series('s3', 'expense', 'a', 15_000, 'weekly', '2022-06-06'),
    ],
  };
}

describe('flatten', () => {
  const ix = buildIndex(fixtureA());
  const dec = periodContaining('M', d('2026-12-01'));
  const s = historySummaries(ix, 'M', ALL, TODAY);

  it('a card not built yet is a header plus one pending block and a gap', () => {
    const items = flatten(s, () => undefined, new Set());
    expect(items.map((i) => i.type)).toEqual(['head', 'pending', 'gap', 'head', 'pending', 'gap', 'head', 'pending', 'gap']);
    expect(items[1]?.last).toBe(true);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
  });

  it('Group by Date: Repeating group first (collapsed), then dividers and rows, newest first', () => {
    const card = historyCard(ix, dec, ALL);
    const items = flatten([s[0]!], () => card, new Set());
    const types = items.map((i) => i.type);
    expect(types[0]).toBe('head');
    expect(types[1]).toBe('repeating');
    expect(types).not.toContain('share');
    const dividers = items.filter((i) => i.type === 'divider').map((i) => (i.type === 'divider' ? i.date : ''));
    expect(dividers).toEqual(['2026-12-30', '2026-12-23', '2026-12-21', '2026-12-14', '2026-12-10', '2026-12-07', '2026-12-05', '2026-12-02', '2026-12-01']);
    // Rows add up to the card (the core's invariant 1, through the flat list).
    let spending = 0;
    let income = 0;
    const open = flatten([s[0]!], () => card, new Set([repeatingKey(dec.key)]));
    for (const it of open) {
      if (it.type === 'row' || it.type === 'share') {
        if (it.row.kind === 'income') income += it.row.amount;
        else spending += it.row.amount;
      }
    }
    expect(income).toBeCloseTo(card.income, 6);
    expect(spending).toBeCloseTo(card.spending, 6);
    expect(open.filter((i) => i.type === 'share')).toHaveLength(1);
    expect(items[items.length - 1]?.type).toBe('gap');
    expect(items[items.length - 2]?.last).toBe(true);
  });

  it('rows after the first in a day draw a separator', () => {
    const card = historyCard(ix, periodContaining('Y', d('2026-01-01')), ALL);
    const items = flatten([historySummaries(ix, 'Y', ALL, TODAY)[0]!], () => card, new Set());
    const firstAfterDivider = items.filter((it, i) => it.type === 'row' && items[i - 1]?.type === 'divider');
    expect(firstAfterDivider.every((it) => it.type === 'row' && !it.sep)).toBe(true);
  });

  it('Group by Tag: one row per tag, expanding lists its entries in place', () => {
    const card = historyCard(ix, dec, BY_TAG);
    const sum = historySummaries(ix, 'M', BY_TAG, TODAY)[0]!;
    const closed = flatten([sum], () => card, new Set());
    expect(closed.filter((i) => i.type === 'tag').map((i) => (i.type === 'tag' ? i.group.tagId : ''))).toEqual(['salary', 'home', 'fun', 'food']);
    const funKey = tagKey(dec.key, 'fun', 'expense');
    const homeKey = tagKey(dec.key, 'home', 'expense');
    const open = flatten([sum], () => card, new Set([funKey, homeKey]));
    const funRows = open.filter((i) => i.type === 'tagRow' && i.key.startsWith(`tr|${funKey}|`));
    expect(funRows.map((i) => (i.type === 'tagRow' ? i.row.type : ''))).toEqual(['share', 'entry']);
    expect(open.filter((i) => i.type === 'tagRow').length).toBe(funRows.length + 1); // Home: the one rent occurrence
  });
});

describe('HistoryModel windowing', () => {
  it('builds only the cards in view, and never shows a pending block on screen', () => {
    const ix = buildIndex(bigDataset());
    const s = historySummaries(ix, 'D', ALL, TODAY);
    expect(s.length).toBeGreaterThan(2000);
    let builds = 0;
    const model = new HistoryModel(ix, ALL, s, (i, p, q) => {
      builds++;
      return historyCard(i, p, q);
    });
    const h = heights();
    const { layout, range } = model.window(new Set(), h, 0, 900, 400);
    expect(builds).toBeGreaterThan(0);
    expect(builds).toBeLessThan(40);
    for (let i = range.start; i < range.end; i++) expect(layout.items[i]?.type).not.toBe('pending');
    // Deep in the list: still only what is visible gets built.
    const mid = layout.total / 2;
    const w = model.window(new Set(), h, mid, mid + 900, 400);
    for (let i = w.range.start; i < w.range.end; i++) expect(w.layout.items[i]?.type).not.toBe('pending');
    expect(builds).toBeLessThan(80);
    expect(model.builtCount).toBe(builds);
  });

  it('Y view lists twelve occurrence rows for a monthly series', () => {
    const ix = buildIndex({
      tags: [tag('h', 'Home', 'expense', 0)],
      entries: [],
      series: [series('rent', 'expense', 'h', 200_000, 'monthly', '2026-01-31')],
    });
    const s = historySummaries(ix, 'Y', ALL, TODAY);
    const model = new HistoryModel(ix, ALL, s);
    const { layout } = model.window(new Set(), heights(), 0, 5000, 0);
    const rows = layout.items.filter((i) => i.type === 'row');
    expect(rows).toHaveLength(12);
    expect(rows.every((i) => i.type === 'row' && i.row.type === 'occurrence')).toBe(true);
  });

  it('caches the layout until cards, expansion or measurements change', () => {
    const ix = buildIndex(fixtureA());
    const model = new HistoryModel(ix, ALL, historySummaries(ix, 'M', ALL, TODAY));
    const h = heights();
    const exp = new Set<string>();
    const a = model.window(exp, h, 0, 3000, 0).layout;
    expect(model.layout(exp, h)).toBe(a);
    const key = a.items[2]?.key ?? '';
    h.set(key, 'row1', 99);
    const b = model.layout(exp, h);
    expect(b).not.toBe(a);
    expect(b.items).toBe(a.items); // same flattening, new offsets
    const c = model.layout(new Set([repeatingKey('M:2026-12-01')]), h);
    expect(c.items.length).toBe(a.items.length + 1);
  });

  it('the offsets follow measured heights; the anchor is the item at the top', () => {
    const ix = buildIndex(fixtureA());
    const model = new HistoryModel(ix, ALL, historySummaries(ix, 'M', ALL, TODAY));
    const h = heights();
    const { layout } = model.window(new Set(), h, 0, 5000, 0);
    expect(layout.offsets[1]).toBe(DEFAULT_HEIGHTS.head);
    const a = anchorAt(layout, DEFAULT_HEIGHTS.head + 1);
    expect(a?.key).toBe(layout.items[1]?.key);
    expect(windowRange(layout.offsets, 0, 1, 0).start).toBe(0);
  });

  it('a rebuilt model keeps built cards at their real height, so nothing above the viewport moves', () => {
    const data = bigDataset();
    const ix = buildIndex(data);
    const s = historySummaries(ix, 'M', ALL, TODAY);
    const h = heights();
    const first = new HistoryModel(ix, ALL, s);
    // Scroll down through ten cards, building them.
    let lay = first.window(new Set(), h, 0, 900, 0).layout;
    for (let y = 0; y < 40_000; y += 800) lay = first.window(new Set(), h, y, y + 900, 0).layout;
    const at = anchorAt(lay, 30_000);
    expect(at).not.toBeNull();
    // An edit: a new dataset and a new model with nothing built yet.
    const edited = { ...data, entries: data.entries.map((e, i) => (i === 5499 ? { ...e, amountMinor: e.amountMinor + 100 } : e)) };
    const ix2 = buildIndex(edited);
    const second = new HistoryModel(ix2, ALL, historySummaries(ix2, 'M', ALL, TODAY));
    const lay2 = second.window(new Set(), h, 30_000, 30_900, 0).layout;
    expect(anchorShift(at!, lay2)).toBe(0);
  });

  it('anchorShift falls back to the card header when the anchored row is gone', () => {
    const ix = buildIndex(fixtureA());
    const model = new HistoryModel(ix, ALL, historySummaries(ix, 'M', ALL, TODAY));
    const h = heights();
    const { layout } = model.window(new Set(), h, 0, 5000, 0);
    const i = layout.items.findIndex((it) => it.type === 'row');
    const a = anchorAt(layout, (layout.offsets[i] ?? 0) + 1)!;
    expect(a.key).toBe(layout.items[i]?.key);
    expect(anchorShift({ ...a, key: 'gone' }, layout)).toBe(0);
    expect(anchorShift({ ...a, key: 'gone', headOffset: a.headOffset + 10 }, layout)).toBe(-10);
    expect(anchorShift({ ...a, key: 'gone', headKey: 'gone' }, layout)).toBe(0);
  });

  it('every period type flattens 6 years of data within budget', () => {
    const ix = buildIndex(bigDataset());
    for (const t of ['D', 'W', '2W', 'M', '3M', 'Y'] as PeriodType[]) {
      const t0 = performance.now();
      const s = historySummaries(ix, t, ALL, TODAY);
      const model = new HistoryModel(ix, ALL, s);
      model.window(new Set(), heights(), 0, 1000, 800);
      expect(performance.now() - t0, t).toBeLessThan(500);
    }
  });
});

describe('words', () => {
  it('card titles per period type', () => {
    expect(cardTitle(periodContaining('M', d('2026-12-05')), TODAY)).toBe('December');
    expect(cardTitle(periodContaining('M', d('2025-12-05')), TODAY)).toBe('December 2025');
    expect(cardTitle(periodContaining('3M', d('2026-11-05')), TODAY)).toBe('Oct – Dec 2026');
    expect(cardTitle(periodContaining('Y', d('2026-11-05')), TODAY)).toBe('2026');
    expect(cardTitle(periodContaining('D', TODAY), TODAY)).toBe('Today');
    expect(cardTitle(periodContaining('D', d('2026-12-21')), TODAY)).toBe('Mon 21 Dec');
    expect(cardTitle(periodContaining('W', d('2026-12-23')), TODAY)).toBe('21 – 27 Dec');
    expect(cardTitle(periodContaining('W', d('2026-11-30')), TODAY)).toBe('30 Nov – 6 Dec');
    expect(cardTitle(periodContaining('W', d('2026-12-30')), TODAY)).toBe('28 Dec 2026 – 3 Jan 2027');
    expect(cardTitle(periodContaining('2W', d('2025-06-10')), TODAY)).toBe('9 – 22 Jun 2025');
  });

  it('the compact bar title always carries the year', () => {
    expect(barTitle(periodContaining('M', d('2026-12-05')))).toBe('December 2026');
    expect(barTitle(periodContaining('M', d('2025-03-05')))).toBe('March 2025');
    expect(barTitle(periodContaining('3M', d('2026-11-05')))).toBe('Oct – Dec 2026');
    expect(barTitle(periodContaining('Y', d('2026-11-05')))).toBe('2026');
    expect(barTitle(periodContaining('D', TODAY))).toBe('Wed 23 Dec 2026');
    expect(barTitle(periodContaining('W', d('2026-12-23')))).toBe('21 – 27 Dec 2026');
    expect(barTitle(periodContaining('W', d('2026-11-30')))).toBe('30 Nov – 6 Dec 2026');
    expect(barTitle(periodContaining('W', d('2026-12-30')))).toBe('28 Dec 2026 – 3 Jan 2027');
  });

  it('dividers, share lines, percentages and row labels', () => {
    expect(dividerText(d('2026-12-21'), TODAY)).toBe('Mon 21 Dec');
    expect(dividerText(d('2025-12-21'), TODAY)).toBe('Sun 21 Dec 2025');
    const ix = buildIndex(fixtureA());
    const card = historyCard(ix, periodContaining('M', d('2026-12-01')), ALL);
    if (card.grouping !== 'date' || !card.repeating) throw new Error('expected a date card');
    const share = card.repeating.rows[0]!;
    expect(shareLine(share, '₹')).toBe('₹499 yearly');
    const e4 = card.days.flatMap((x) => x.rows).find((r) => r.type === 'entry' && r.entryId === 'E4')!;
    expect(rowLabel(e4, 'Food', '₹', TODAY)).toBe('Food, ₹450, 2 Dec, note: Lunch');
    expect(rowLabel(share, 'Fun', '₹', TODAY)).toBe('Fun, repeating yearly, ₹42, share of ₹499 yearly, note: Streaming');
    const tagCard = historyCard(ix, periodContaining('M', d('2026-12-01')), BY_TAG);
    if (tagCard.grouping !== 'tag') throw new Error('expected a tag card');
    expect(tagCard.tags.map(percentText)).toEqual(['100% of earnings', '90% of spending', '6% of spending', '5% of spending']);
  });

  it('D view: a card is one day, so it has no date divider; rows after the first get the hairline', () => {
    const ix = buildIndex(fixtureA());
    const sums = historySummaries(ix, 'D', ALL, TODAY);
    const items = flatten(sums, (x) => historyCard(ix, x.period, ALL), new Set(), TODAY);
    expect(items.some((i) => i.type === 'divider')).toBe(false);
    // 23 Dec: the Repeating group, then E5, separated from it.
    const today = items.filter((i) => i.card === 'D:2026-12-23').map((i) => i.type);
    expect(today).toEqual(['head', 'repeating', 'row', 'gap']);
    const e5 = items.find((i) => i.type === 'row' && i.card === 'D:2026-12-23');
    expect(e5?.type === 'row' && e5.sep).toBe(true);
    // Other views keep their dividers.
    const month = flatten(historySummaries(ix, 'M', ALL, TODAY), (x) => historyCard(ix, x.period, ALL), new Set(), TODAY);
    expect(month.some((i) => i.type === 'divider')).toBe(true);
  });

  it('rows dated after today are marked upcoming (still counted in the card)', () => {
    const ix = buildIndex(fixtureA());
    const dec = periodContaining('M', d('2026-12-01'));
    const one = historySummaries(ix, 'M', ALL, TODAY).filter((x) => x.period.key === dec.key);
    const items = flatten(one, (x) => historyCard(ix, x.period, ALL), new Set(), TODAY);
    const upcoming = items.filter((i) => i.type === 'row' && i.upcoming).map((i) => (i.type === 'row' ? i.row.key : ''));
    expect(upcoming).toEqual(['e:E6']); // 30 Dec
    const e6 = items.find((i) => i.type === 'row' && i.row.key === 'e:E6');
    if (e6?.type !== 'row') throw new Error('no E6');
    expect(rowLabel(e6.row, 'Fun', '₹', TODAY)).toBe('Fun, ₹1,200, 30 Dec, upcoming');
    expect(subLine(undefined, true)).toBe('Upcoming');
    expect(subLine('Rent', true)).toBe('Upcoming · Rent');
    expect(subLine('Rent', false)).toBe('Rent');
    // Without a today nothing is marked.
    expect(flatten(one, (x) => historyCard(ix, x.period, ALL), new Set()).some((i) => i.type === 'row' && i.upcoming)).toBe(false);
    // By tag, too.
    const byTag = historySummaries(ix, 'M', BY_TAG, TODAY).filter((x) => x.period.key === dec.key);
    const card = historyCard(ix, dec, BY_TAG);
    if (card.grouping !== 'tag') throw new Error('expected a tag card');
    const open = new Set(card.tags.map((g) => tagKey(dec.key, g.tagId, g.kind)));
    const rows = flatten(byTag, () => card, open, TODAY).filter((i) => i.type === 'tagRow' && i.upcoming);
    expect(rows).toHaveLength(1);
  });

  it('default heights grow with the root font size, never shrink', () => {
    expect(scaledDefaults(17).row1).toBe(52);
    expect(scaledDefaults(34).row1).toBe(104);
    expect(scaledDefaults(13).row1).toBe(52);
    expect(scaledDefaults(34).gap).toBe(DEFAULT_HEIGHTS.gap);
  });
});

describe('motion: leaving and arriving rows (H1, H2)', () => {
  const tags = [tag('a', 'Food', 'expense', 0), tag('b', 'Home', 'expense', 1)];
  const base = [
    entry('e1', 'expense', 'a', 10_000, '2026-12-20'),
    entry('e2', 'expense', 'b', 20_000, '2026-12-20'),
    entry('e3', 'expense', 'a', 30_000, '2026-12-21'),
    entry('e4', 'expense', 'a', 40_000, '2026-11-02'),
  ];
  const layoutOf = (entries: Entry[]) => {
    const ix = buildIndex({ tags, entries, series: [] });
    const m = new HistoryModel(ix, ALL, historySummaries(ix, 'M', ALL, TODAY), undefined, TODAY);
    const h = heights();
    const { layout, range } = m.window(new Set(), h, 0, 2000, 800);
    return { layout, range, h };
  };
  const rowKey = (l: { items: readonly { key: string }[] }, id: string): string =>
    l.items.find((it) => it.key.endsWith(`e:${id}`))?.key ?? '';

  it('finds one deleted row and the item it followed', () => {
    const a = layoutOf(base);
    const b = layoutOf(base.filter((e) => e.id !== 'e2'));
    const diff = diffItems(a.layout, a.range, b.layout, b.range);
    expect(diff?.added).toEqual([]);
    expect(diff?.removed.map((g) => g.item.key)).toEqual([rowKey(a.layout, 'e2')]);
    const at = a.layout.indexOf.get(rowKey(a.layout, 'e2')) ?? 0;
    expect(diff?.removed[0]?.after).toBe(a.layout.items[at - 1]?.key);
  });

  it('a row restored by Undo is an arrival', () => {
    const a = layoutOf(base.filter((e) => e.id !== 'e2'));
    const b = layoutOf(base);
    expect(diffItems(a.layout, a.range, b.layout, b.range)).toEqual({ removed: [], added: [rowKey(b.layout, 'e2')] });
  });

  it('a lone row takes its date divider with it, in order', () => {
    const a = layoutOf(base);
    const b = layoutOf(base.filter((e) => e.id !== 'e3'));
    const diff = diffItems(a.layout, a.range, b.layout, b.range);
    expect(diff?.removed.map((g) => g.item.type)).toEqual(['divider', 'row']);
  });

  it('a batch (more than MAX_MOVING) does not move', () => {
    const many = Array.from({ length: MAX_MOVING + 1 }, (_, i) => entry(`n${i}`, 'expense', 'a', 500, '2026-12-22'));
    const a = layoutOf(base);
    const b = layoutOf([...base, ...many]);
    expect(diffItems(a.layout, a.range, b.layout, b.range)).toBeNull();
    expect(diffItems(a.layout, a.range, a.layout, a.range)).toBeNull();
  });

  it('a ghost goes back after the item it followed, and the offsets add up', () => {
    const a = layoutOf(base);
    const b = layoutOf(base.filter((e) => e.id !== 'e2'));
    const diff = diffItems(a.layout, a.range, b.layout, b.range);
    const ghosts = diff?.removed ?? [];
    const g = withGhosts(b.layout, ghosts, () => 17);
    expect(g.items.map((it) => it.key)).toEqual(a.layout.items.map((it) => it.key));
    expect(g.total).toBeCloseTo(b.layout.total + 17);
    const i = g.indexOf.get(rowKey(a.layout, 'e2')) ?? -1;
    expect((g.offsets[i + 1] ?? 0) - (g.offsets[i] ?? 0)).toBe(17);
    // Back in the list (an Undo while it collapses): the ghost is dropped.
    expect(withGhosts(a.layout, ghosts, () => 17)).toBe(a.layout);
  });
});

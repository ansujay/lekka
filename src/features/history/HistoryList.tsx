// The virtualised History list (BRIEF §7.4). Hand-written windowing over the
// flat item model in model.ts: measured heights per item (estimated per height
// class until measured), prefix sums, binary search, overscan, and scroll
// anchoring so that cards built or measured above the viewport never make the
// content jump. The page (window) is the scroll container, as on every screen.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { HistoryRow } from '../../core/history';
import type { DatasetIndex } from '../../core/index-data';
import { formatMoney } from '../../core/money';
import type { LocalDate } from '../../core/types';
import { openEdit, wasRestored } from '../edit/editTarget';
import { canAnimate, fadeIn, ms, play, reducedMotion, token } from '../../ui/motion';
import { Roll } from '../../ui/Roll';
import {
  anchorAt,
  anchorShift,
  diffItems,
  withGhosts,
  type Ghost,
  cardTitle,
  dividerText,
  heightClass,
  itemHeight,
  percentText,
  rowLabel,
  scaledDefaults,
  shareLine,
  shortDate,
  signedMoney,
  subLine,
  tagFor,
  tagName,
  totalsLabel,
  type Anchor,
  type HeightClass,
  type HistoryModel,
  type Layout,
  type Item,
} from './model';
import { HeightCache, indexAt, windowRange, type Range } from './virtual';

/** Rendered beyond each edge of the viewport, in px. */
const OVERSCAN = 800;
/** The viewport is tracked in steps of this many px, so scrolling re-renders only every few rows. */
const STEP = 120;

function rootPx(): number {
  const v = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(v) && v > 0 ? v : 16;
}

function newHeights(): HeightCache<HeightClass> {
  return new HeightCache<HeightClass>(scaledDefaults(rootPx()));
}

// Measured heights are kept for the session, per list (period type and
// grouping) and text size. Coming back to History then lays the list out
// exactly as it was left, so the scroll offset the shell restores lands on the
// same rows (estimates alone would put other rows there). Memory only.
const sessionHeights = new Map<string, HeightCache<HeightClass>>();
function heightsFor(list: string): HeightCache<HeightClass> {
  const key = `${list}|${rootPx()}`;
  let h = sessionHeights.get(key);
  if (!h) {
    h = newHeights();
    sessionHeights.set(key, h);
  }
  return h;
}

/** A sheet is open: the body is pinned (Sheet's scroll lock), so the window does not scroll. */
function scrollLocked(): boolean {
  return document.body.style.position === 'fixed';
}

/** H1: a deleted row starts to go while the sheet is still leaving. */
const LEAVE_DELAY = 120;
const NO_GHOSTS: readonly Ghost[] = [];

function recordId(it: Item): string | null {
  if (it.type !== 'row' && it.type !== 'tagRow' && it.type !== 'share') return null;
  const r = it.row;
  return r.type === 'entry' ? r.entryId : r.seriesId;
}

function openRow(row: HistoryRow): void {
  if (row.type === 'entry') openEdit({ type: 'entry', id: row.entryId });
  else openEdit({ type: 'series', id: row.seriesId });
}

export function HistoryList({
  listKey,
  model,
  ix,
  expanded,
  onToggle,
  symbol,
  today,
  onCurrent,
}: {
  /** Which list this is (period type and grouping): its measured heights are kept under it. */
  readonly listKey: string;
  readonly model: HistoryModel;
  readonly ix: DatasetIndex;
  readonly expanded: ReadonlySet<string>;
  readonly onToggle: (key: string) => void;
  readonly symbol: string;
  readonly today: LocalDate;
  /** The card under the compact bar's bottom edge (its period key), whenever it changes. */
  readonly onCurrent?: (card: string | null) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  // The card at the top of what is visible, for the compact bar (§8.3).
  const current = useRef<string | null>(null);
  const onCurrentRef = useRef(onCurrent);
  useLayoutEffect(() => {
    onCurrentRef.current = onCurrent;
  }, [onCurrent]);
  const reportCurrent = useCallback((l: Layout): void => {
    const el = listRef.current;
    const report = onCurrentRef.current;
    if (!el || !report) return;
    // The bar is fixed at the top of the viewport; its height is its bottom
    // edge (0 on wide, where it is not shown). Not its rect: while a tab
    // slides in, the screen's transform makes the fixed bar scroll with it.
    const bar = document.querySelector<HTMLElement>('.navbar');
    const edge = bar ? bar.offsetHeight : 0;
    const it = l.items[indexAt(l.offsets, Math.max(0, edge - el.getBoundingClientRect().top))];
    const card = it ? it.card : null;
    if (card === current.current) return;
    current.current = card;
    report(card);
  }, []);
  const [heights, setHeights] = useState(() => heightsFor(listKey));
  const [, setMeasured] = useState(0);
  const [view, setView] = useState({ top: 0, bottom: 1200, locked: false });
  // The row that last had focus stays mounted even when scrolled out of the
  // window, so focus is never lost (and returns to it when a sheet closes).
  const [keep, setKeep] = useState<string | null>(null);

  // The anchor and the layout it was taken from (written in effects and
  // scroll handlers only).
  const anchor = useRef<Anchor | null>(null);
  const laid = useRef<Layout | null>(null);

  // Rows that left and are still collapsing (H1), kept at their old place.
  const [ghosts, setGhosts] = useState<readonly Ghost[]>(NO_GHOSTS);
  const base = model.window(expanded, heights, view.top, view.bottom, OVERSCAN);
  let { layout, range } = base;
  if (ghosts.length > 0) {
    layout = withGhosts(base.layout, ghosts, (it) => itemHeight(it, heights, model.query.grouping));
    range = windowRange(layout.offsets, view.top, view.bottom, OVERSCAN);
  }

  // The list's first paint, for the Playwright timing (diagnostics only).
  useEffect(() => {
    try {
      performance.mark('lekka-history-list');
    } catch {
      // ignore
    }
  }, []);

  // ---- viewport tracking ----
  useEffect(() => {
    let frame = 0;
    let px = rootPx();
    const update = (): void => {
      frame = 0;
      const el = listRef.current;
      if (!el) return;
      const top = -el.getBoundingClientRect().top;
      const h = window.innerHeight;
      const qTop = Math.floor(top / STEP) * STEP;
      const qBottom = Math.ceil((top + h) / STEP) * STEP;
      const locked = scrollLocked();
      // Re-anchor to what is on screen now (against the layout on screen), so
      // a jump of more than the overscan is not "corrected" by changes that
      // happened above an anchor recorded before the jump.
      if (!locked && laid.current) anchor.current = top > 0 ? anchorAt(laid.current, top) : null;
      setView((v) =>
        v.top === qTop && v.bottom === qBottom && v.locked === locked ? v : { top: qTop, bottom: qBottom, locked },
      );
      if (laid.current) reportCurrent(laid.current);
    };
    const onScroll = (): void => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onResize = (): void => {
      // A different text size makes every measurement stale.
      const now = rootPx();
      if (now !== px) {
        px = now;
        setHeights(heightsFor(listKey));
      }
      onScroll();
    };
    frame = requestAnimationFrame(update);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, [listKey, reportCurrent]);

  // ---- measurement ----
  // One ResizeObserver for every mounted item, created on first use (outside
  // render). It writes into the current height cache and bumps a counter.
  const heightsRef = useRef(heights);
  useLayoutEffect(() => {
    heightsRef.current = heights;
  }, [heights]);
  const observerRef = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observerRef.current?.disconnect(), []);

  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el || !el.dataset['hc'] || typeof ResizeObserver !== 'function') return;
    let ro = observerRef.current;
    if (!ro) {
      ro = new ResizeObserver((entries) => {
        let changed = false;
        for (const e of entries) {
          const node = e.target as HTMLElement;
          const key = node.dataset['key'];
          const cls = node.dataset['hc'] as HeightClass | undefined;
          if (!key || !cls) continue;
          const h = e.borderBoxSize?.[0]?.blockSize ?? node.offsetHeight;
          if (heightsRef.current.set(key, cls, h)) changed = true;
        }
        if (changed) setMeasured((n) => n + 1);
      });
      observerRef.current = ro;
    }
    const obs = ro;
    obs.observe(el);
    return () => obs.unobserve(el);
  }, []);

  // ---- scroll anchoring ----
  // After every layout change, keep the item at the top of the viewport where
  // it was on screen. Without this, a card built just above the viewport (its
  // estimate replaced by real rows), a measurement, or a new model after an
  // edit would shift the content. Keys are stable across models, so this
  // holds across edits too. While a sheet pins the body nothing is recorded,
  // and the render that follows the unlock (view.locked flips) applies it.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || scrollLocked()) return;
    const a = anchor.current;
    if (a) {
      const d = anchorShift(a, layout);
      if (Math.abs(d) >= 1) window.scrollBy(0, d);
    }
    const top = -el.getBoundingClientRect().top;
    anchor.current = top > 0 ? anchorAt(layout, top) : null;
    laid.current = layout;
    reportCurrent(layout);
  });

  // ---- motion (docs/motion.md H1, H2, H4, H6) ----
  // A new model of the same query is a data change: rows that left collapse
  // as ghosts, rows that arrived grow in. A different query (search, view) is
  // new content and does not move. Detected after the commit and before
  // paint, so the frame without the ghost is never shown.
  const seen = useRef<{ model: HistoryModel; layout: Layout; range: Range; expanded: ReadonlySet<string> } | null>(
    null,
  );
  const arriving = useRef<string[]>([]);
  const moving = useRef(0);
  useEffect(() => () => window.clearTimeout(moving.current), []);
  const leaving = useRef<Ghost[]>([]);
  useLayoutEffect(() => {
    const prev = seen.current;
    seen.current = { model, layout, range, expanded };
    if (!prev || !canAnimate()) return;
    const list = listRef.current;
    if (prev.model !== model && prev.model.query === model.query) {
      const skip = new Set(ghosts.map((g) => g.item.key));
      const diff = diffItems(prev.layout, prev.range, base.layout, base.range, skip);
      if (!diff) return;
      if (diff.removed.length > 0) {
        leaving.current = [...leaving.current, ...diff.removed];
        setGhosts((g) => [...g.filter((x) => !base.layout.indexOf.has(x.item.key)), ...diff.removed]);
      }
      if (diff.added.length > 0 && !reducedMotion()) {
        // Arriving rows start at no height: the list closes up around them first.
        for (const key of diff.added) {
          const i = base.layout.indexOf.get(key);
          const it = i === undefined ? undefined : base.layout.items[i];
          const cls = it ? heightClass(it) : null;
          if (cls) heights.set(key, cls, 0);
        }
        setMeasured((n) => n + 1);
      }
      arriving.current = [...arriving.current, ...diff.added];
      return;
    }
    // H6: a group opened or closed. Rows move to their new places on the
    // spring; the rows it shows unroll from under it.
    if (prev.expanded !== expanded && list && !reducedMotion()) {
      const opened = [...expanded].find((k) => !prev.expanded.has(k)) ?? null;
      list.classList.remove('is-opening', 'is-closing');
      list.classList.add(opened ? 'is-opening' : 'is-closing');
      window.clearTimeout(moving.current);
      moving.current = window.setTimeout(() => list.classList.remove('is-opening', 'is-closing'), ms('spring-soft-dur'));
      const at = opened === null ? undefined : layout.indexOf.get(opened);
      if (at !== undefined) {
        const from = layout.offsets[at] ?? 0;
        const dur = ms('spring-soft-dur');
        const easing = token('spring-soft');
        for (const el of list.querySelectorAll<HTMLElement>('[data-key]')) {
          const k = el.dataset['key'] ?? '';
          const i = layout.indexOf.get(k);
          if (i === undefined || prev.layout.indexOf.has(k)) continue;
          const top = layout.offsets[i] ?? 0;
          el.style.zIndex = '-1';
          play(el, [{ transform: `translateY(${from}px)`, opacity: 0 }, { transform: `translateY(${top}px)`, opacity: 1 }], {
            duration: dur,
            easing,
          })?.finished.then(
            () => (el.style.zIndex = ''),
            // Cancelled (the row was taken out mid-way): never leave it behind the others.
            () => (el.style.zIndex = ''),
          );
        }
      }
    }
  }, [model, layout, range, expanded, ghosts, base.layout, base.range, heights]);

  // Start the collapse of new ghosts and the growth of arrived rows, once
  // their elements are in the DOM.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const find = (key: string): HTMLElement | null => list.querySelector(`[data-key="${CSS.escape(key)}"]`);
    const rm = reducedMotion();
    // A ghost is in the DOM from the render after the one that found it.
    const ready = leaving.current.filter((g) => layout.indexOf.has(g.item.key));
    leaving.current = leaving.current.filter((g) => !ready.includes(g));
    for (const g of ready) {
      const el = find(g.item.key);
      const cls = heightClass(g.item);
      const h0 = cls ? heights.get(g.item.key, cls) : 0;
      const done = (): void => {
        if (cls) heights.set(g.item.key, cls, h0);
        setGhosts((all) => all.filter((x) => x !== g));
      };
      if (!el) {
        done();
        continue;
      }
      const content = el.firstElementChild ?? el;
      let a: Animation | null;
      if (rm) {
        // Fades out, then the list closes up at once.
        a = play(content, [{ opacity: 1 }, { opacity: 0 }], { duration: ms('dur-fade'), easing: 'linear', fill: 'forwards' });
      } else {
        play(content, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-8px)' }], {
          duration: ms('dur-fast'),
          easing: token('ease-in'),
          delay: LEAVE_DELAY,
          fill: 'both',
        });
        a = play(el, [{ height: `${el.offsetHeight}px` }, { height: '0px' }], {
          duration: ms('dur-base'),
          easing: token('ease-in-out'),
          delay: LEAVE_DELAY,
          fill: 'both',
        });
      }
      if (a) a.finished.then(done, done);
      else done();
    }
    let flashed: HTMLElement | null = null;
    for (const key of arriving.current.splice(0)) {
      const el = find(key);
      if (!el) continue;
      const i = layout.indexOf.get(key);
      const it = i === undefined ? undefined : layout.items[i];
      const id = it ? recordId(it) : null;
      if (rm) fadeIn(el);
      else {
        el.classList.add('hi--grow');
        const h = el.scrollHeight;
        const a = play(el, [{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], {
          duration: ms('dur-base'),
          easing: token('ease-out'),
        });
        const end = (): void => el.classList.remove('hi--grow');
        if (a) a.finished.then(end, end);
        else end();
      }
      if (id !== null && wasRestored(id)) {
        // H2: the restored row flashes, so the eye finds it.
        el.classList.remove('hi--flash');
        void el.offsetWidth;
        el.classList.add('hi--flash');
        flashed = el;
      }
    }
    if (flashed) {
      const r = flashed.getBoundingClientRect();
      const clear = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tab-h')) || 62;
      if (r.top < 56 || r.bottom > window.innerHeight - clear - 24) {
        window.scrollBy({ top: r.top - window.innerHeight / 3, behavior: rm ? 'auto' : 'smooth' });
      }
    }
  });

  // ---- keyboard: arrows move between rows ----
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = listRef.current;
    if (!list) return;
    // A row that is collapsing away (a ghost, inert) is not a stop.
    const all = [...list.querySelectorAll<HTMLElement>('[data-nav]')].filter((el) => el.closest('[inert]') === null).sort(
      (a, b) => Number(a.dataset['i']) - Number(b.dataset['i']),
    );
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const next = all[e.key === 'ArrowDown' ? at + 1 : at - 1];
    if (!next) return;
    e.preventDefault();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  };

  const onFocus = (e: React.FocusEvent<HTMLDivElement>): void => {
    const host = (e.target as HTMLElement).closest<HTMLElement>('[data-key]');
    const key = host?.dataset['key'];
    if (key && key !== keep) setKeep(key);
  };

  // In list order, so the kept row's DOM node never moves (moving a focused
  // node blurs it) and Tab order stays the visual order.
  const indices: number[] = [];
  const keepIx = keep === null ? undefined : layout.indexOf.get(keep);
  if (keepIx !== undefined && keepIx < range.start) indices.push(keepIx);
  for (let i = range.start; i < range.end; i++) indices.push(i);
  if (keepIx !== undefined && keepIx >= range.end) indices.push(keepIx);

  return (
    <div
      ref={listRef}
      className="hlist"
      style={{ height: layout.total }}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      data-testid="history-list"
      data-items={layout.items.length}
      data-built={model.builtCount}
    >
      {indices.map((i) => {
        const it = layout.items[i];
        if (!it) return null;
        return (
          <ItemView
            key={it.key}
            item={it}
            index={i}
            top={layout.offsets[i] ?? 0}
            height={it.type === 'pending' ? itemHeight(it, heights, model.query.grouping) : undefined}
            ghost={!base.layout.indexOf.has(it.key)}
            epoch={model.query}
            measure={measure}
            ix={ix}
            symbol={symbol}
            today={today}
            onToggle={onToggle}
          />
        );
      })}
    </div>
  );
}

function Chevron({ open }: { readonly open: boolean }) {
  return (
    <svg
      className={`hrow__chev${open ? ' is-open' : ''}`}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 2.5L8 6l-3.5 3.5" />
    </svg>
  );
}

function Repeat() {
  return (
    <>
      {' '}
      <span className="hrow__rep" aria-hidden="true">
        ↻
      </span>
    </>
  );
}

const ItemView = memo(function ItemView({
  item,
  index,
  top,
  height,
  ghost,
  epoch,
  measure,
  ix,
  symbol,
  today,
  onToggle,
}: {
  readonly item: Item;
  readonly index: number;
  readonly top: number;
  readonly height: number | undefined;
  /** A row that has left and is collapsing (H1): not interactive. */
  readonly ghost: boolean;
  /** The query: card totals roll only on a change within one query (H3). */
  readonly epoch: unknown;
  readonly measure: (el: HTMLDivElement | null) => void;
  readonly ix: DatasetIndex;
  readonly symbol: string;
  readonly today: LocalDate;
  readonly onToggle: (key: string) => void;
}) {
  const cls = heightClass(item);
  const style = { transform: `translateY(${top}px)`, ...(height !== undefined ? { height } : {}) };
  const piece = `hi hi--${item.type}${item.last ? ' hi--last' : ''}${ghost ? ' hi--ghost' : ''}`;
  const common = {
    ref: measure,
    className: piece,
    style,
    'data-key': item.key,
    ...(cls ? { 'data-hc': cls } : {}),
    ...(ghost ? { 'aria-hidden': true, inert: true } : {}),
  };

  switch (item.type) {
    case 'gap':
      return <div {...common} aria-hidden="true" />;
    case 'pending':
      return <div {...common} aria-hidden="true" />;
    case 'head': {
      const s = item.summary;
      return (
        <div {...common}>
          <div className="hcard-head">
            <h2 className="hcard-head__title">{cardTitle(s.period, today)}</h2>
            <p className="hcard-head__totals" aria-label={totalsLabel(s.income, s.spending, symbol)}>
              {s.income > 0 && (
                <Roll className="amount--income" text={`+${formatMoney(s.income, symbol)}`} value={s.income} epoch={epoch} />
              )}
              {(s.spending > 0 || s.income <= 0) && (
                <Roll
                  className="amount--expense"
                  text={`−${formatMoney(s.spending, symbol)}`}
                  value={s.spending}
                  epoch={epoch}
                />
              )}
            </p>
          </div>
        </div>
      );
    }
    case 'divider':
      return (
        <div {...common}>
          <h3 className="hdiv">{dividerText(item.date, today)}</h3>
        </div>
      );
    case 'row': {
      const r = item.row;
      const t = tagFor(ix, r.tagId, r.kind);
      const name = tagName(t);
      return (
        <div {...common}>
          <button
            type="button"
            className="hrow"
            aria-label={rowLabel(r, name, symbol, today)}
            onClick={() => openRow(r)}
            data-nav=""
            data-i={index}
          >
            <span className="hrow__well" aria-hidden="true">
              {t.emoji ?? ''}
            </span>
            <span className="hrow__text">
              <span className="hrow__name">
                {name}
                {r.type === 'occurrence' && <Repeat />}
              </span>
              {(r.memo || item.upcoming) && <span className="hrow__sub">{subLine(r.memo, item.upcoming)}</span>}
            </span>
            <span className={`hrow__amount amount--${r.kind}`}>{signedMoney(r.kind, r.amount, symbol)}</span>
          </button>
        </div>
      );
    }
    case 'repeating': {
      const g = item.group;
      const label = `Repeating, ${g.count} ${g.count === 1 ? 'item' : 'items'}, ${totalsLabel(g.income, g.spending, symbol)}`;
      return (
        <div {...common}>
          <button
            type="button"
            className="hrow hrow--group"
            aria-expanded={item.open}
            aria-label={label}
            onClick={() => onToggle(item.key)}
            data-nav=""
            data-i={index}
            data-testid="repeating-group"
          >
            <span className="hrow__well hrow__well--rep" aria-hidden="true">
              ↻
            </span>
            <span className="hrow__text">
              <span className="hrow__name">Repeating · {g.count}</span>
            </span>
            <span className="hrow__totals">
              {g.income > 0 && <span className="amount--income">+{formatMoney(g.income, symbol)}</span>}
              {g.spending > 0 && <span className="amount--expense">−{formatMoney(g.spending, symbol)}</span>}
            </span>
            <Chevron open={item.open} />
          </button>
        </div>
      );
    }
    case 'share': {
      const r = item.row;
      const t = tagFor(ix, r.tagId, r.kind);
      const name = tagName(t);
      return (
        <div {...common}>
          <button
            type="button"
            className="hrow hrow--sep hrow--nested"
            aria-label={rowLabel(r, name, symbol, today)}
            onClick={() => openRow(r)}
            data-nav=""
            data-i={index}
          >
            <span className="hrow__well" aria-hidden="true">
              {t.emoji ?? ''}
            </span>
            <span className="hrow__text">
              <span className="hrow__name">
                {name}
                <Repeat />
              </span>
              <span className="hrow__sub">
                {shareLine(r, symbol)}
                {r.memo ? ` · ${r.memo}` : ''}
              </span>
            </span>
            <span className={`hrow__amount amount--${r.kind}`}>{signedMoney(r.kind, r.amount, symbol)}</span>
          </button>
        </div>
      );
    }
    case 'tag': {
      const g = item.group;
      const t = tagFor(ix, g.tagId, g.kind);
      const name = tagName(t);
      const pct = percentText(g);
      return (
        <div {...common}>
          <button
            type="button"
            className={`hrow hrow--tag${item.sep ? ' hrow--sep' : ''}`}
            aria-expanded={item.open}
            aria-label={`${name}, ${formatMoney(g.total, symbol)}, ${pct}`}
            onClick={() => onToggle(item.key)}
            data-nav=""
            data-i={index}
          >
            <span className="hrow__well" aria-hidden="true">
              {t.emoji ?? ''}
            </span>
            <span className="hrow__text">
              <span className="hrow__name">{name}</span>
              <span className="hrow__sub">{pct}</span>
            </span>
            <span className={`hrow__amount amount--${g.kind}`}>{signedMoney(g.kind, g.total, symbol)}</span>
            <Chevron open={item.open} />
          </button>
        </div>
      );
    }
    case 'tagRow': {
      const r = item.row;
      const t = tagFor(ix, r.tagId, r.kind);
      const name = tagName(t);
      const main = r.type === 'share' ? shareLine(r, symbol) : shortDate(r.date, today);
      return (
        <div {...common}>
          <button
            type="button"
            className="hrow hrow--sep hrow--nested hrow--entry"
            aria-label={rowLabel(r, name, symbol, today)}
            onClick={() => openRow(r)}
            data-nav=""
            data-i={index}
          >
            <span className="hrow__text">
              <span className="hrow__name">
                {main}
                {r.type !== 'entry' && <Repeat />}
              </span>
              {(r.memo || item.upcoming) && <span className="hrow__sub">{subLine(r.memo, item.upcoming)}</span>}
            </span>
            <span className={`hrow__amount amount--${r.kind}`}>{signedMoney(r.kind, r.amount, symbol)}</span>
          </button>
        </div>
      );
    }
  }
});

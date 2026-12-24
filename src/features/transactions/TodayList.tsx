import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { entriesBetween, tagOf } from '../../core/index-data';
import { formatMoney } from '../../core/money';
import { occurrencesBetween } from '../../core/recurrence';
import type { Frequency, Kind, LocalDate } from '../../core/types';
import type { AppState } from '../../state/app';
import { useAppState } from '../../state/react';
import { selectIndex } from '../../state/selectors';
import { openEdit, preloadEdit } from '../edit/editTarget';
import { flipList, offsetsOf } from '../../ui/motion';
import { InlineRepeat } from '../../ui/icons';

interface Row {
  readonly id: string;
  readonly kind: Kind;
  readonly name: string;
  readonly emoji: string | undefined;
  readonly memo: string | undefined;
  readonly amount: number;
  /** Set for an occurrence of a repeating item. */
  readonly frequency: Frequency | null;
  readonly at: number;
}

const identity = (s: AppState): AppState => s;

/**
 * Wide screens: what is dated today, newest first (docs/design.md §8.14). A
 * row opens Edit Transaction (a repeating row edits its series).
 *
 * Ruling (Phase 5–6 gate, docs/core-api.md R16): this is a log of dated
 * items, not the D period of §6. It lists the one-offs dated today and every
 * occurrence of a repeating item that falls today, each at its full amount and
 * marked as repeating, the way History lists occurrences (§7.4, first case).
 * It never shows shares: a monthly rent appears here on its day only, at the
 * full rent. The totals in its header add up the rows listed, so they differ
 * by design from the "Today" card of History's D view and from Insights' D
 * figures, which spread longer-interval items over their days (§6.2).
 */
export const TodayList = memo(function TodayList({
  today,
  symbol,
}: {
  readonly today: LocalDate;
  readonly symbol: string;
}) {
  const state = useDeferredValue(useAppState(identity));
  const ready = state.status === 'ready';
  const ix = ready ? selectIndex(state) : null;
  // Rows saved after the list first appeared slide in; the first fill does not animate.
  const [shownAt] = useState(() => Date.now());
  // Rows open Edit Transaction: have its code ready before the first click.
  useEffect(preloadEdit, []);

  const rows = useMemo<Row[] | null>(() => {
    if (!ix) return null;
    const out: Row[] = [];
    for (const e of entriesBetween(ix, today, today)) {
      const t = tagOf(ix, e.tagId, e.kind);
      out.push({
        id: e.id,
        kind: e.kind,
        name: t.name,
        emoji: t.emoji,
        memo: e.memo,
        amount: e.amountMinor,
        frequency: null,
        at: e.createdAt,
      });
    }
    for (const s of ix.series) {
      if (occurrencesBetween(s, today, today).length === 0) continue;
      const t = tagOf(ix, s.tagId, s.kind);
      out.push({
        id: s.id,
        kind: s.kind,
        name: t.name,
        emoji: t.emoji,
        memo: s.memo,
        amount: s.amountMinor,
        frequency: s.frequency,
        at: s.updatedAt,
      });
    }
    return out.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  }, [ix, today]);

  // T7: rows already listed glide to their new place (FLIP) when one arrives.
  const listRef = useRef<HTMLUListElement>(null);
  const tops = useRef<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    const ul = listRef.current;
    tops.current = ul ? (tops.current.size ? flipList(ul, tops.current) : offsetsOf(ul)) : new Map();
  }, [rows]);

  let income = 0;
  let spending = 0;
  for (const r of rows ?? []) {
    if (r.kind === 'income') income += r.amount;
    else spending += r.amount;
  }

  return (
    <section className="today" aria-labelledby="today-title">
      <div className="today__head">
        <h2 id="today-title" className="today__title">
          Today
        </h2>
        {rows && rows.length > 0 && (
          <p key={`${income}|${spending}`} className="today__totals">
            {income > 0 && <span className="amount--income">+{formatMoney(income, symbol)}</span>}
            {spending > 0 && <span className="amount--expense">−{formatMoney(spending, symbol)}</span>}
          </p>
        )}
      </div>
      {rows && rows.length === 0 && <p className="today__empty">Nothing yet today</p>}
      {rows && rows.length > 0 && (
        <ul ref={listRef} className="today__list" data-testid="today-list">
          {rows.map((r) => (
            <li key={r.id} data-key={r.id} className={`today-row${r.at > shownAt ? ' today-row--new' : ''}`}>
              <button
                type="button"
                className="today-row__btn"
                aria-label={`${r.name}${r.frequency ? `, repeating ${r.frequency}` : ''}, ${r.kind === 'income' ? 'income ' : ''}${formatMoney(r.amount, symbol)}${r.memo ? `, note: ${r.memo}` : ''}`}
                onClick={() => openEdit({ type: r.frequency ? 'series' : 'entry', id: r.id })}
              >
                <span className="today-row__well" aria-hidden="true">
                  {r.emoji ?? ''}
                </span>
                <span className="today-row__text">
                  <span className="today-row__name">
                    {r.name}
                    {r.frequency && (
                      <>
                        {' '}
                        <InlineRepeat />
                        <span className="sr-only">repeating</span>
                      </>
                    )}
                  </span>
                  {r.memo && <span className="today-row__memo">{r.memo}</span>}
                </span>
                <span className={`today-row__amount amount--${r.kind}`}>
                  {r.kind === 'income' ? '+' : '−'}
                  {formatMoney(r.amount, symbol)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});

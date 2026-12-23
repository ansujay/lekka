import { memo, useDeferredValue, useMemo, useState } from 'react';
import { entriesBetween, tagOf } from '../../core/index-data';
import { formatMoney } from '../../core/money';
import { occurrencesBetween } from '../../core/recurrence';
import type { Kind, LocalDate } from '../../core/types';
import type { AppState } from '../../state/app';
import { useAppState } from '../../state/react';
import { selectIndex } from '../../state/selectors';
import { openEdit } from '../edit/editTarget';

interface Row {
  readonly id: string;
  readonly kind: Kind;
  readonly name: string;
  readonly emoji: string | undefined;
  readonly memo: string | undefined;
  readonly amount: number;
  readonly repeating: boolean;
  readonly at: number;
}

const identity = (s: AppState): AppState => s;

/**
 * Wide screens: today's entries and repeating occurrences, newest first
 * (docs/design.md §8.14). A row opens Edit Transaction (a repeating row edits its series).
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
        repeating: false,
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
        repeating: true,
        at: s.updatedAt,
      });
    }
    return out.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  }, [ix, today]);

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
        <ul className="today__list" data-testid="today-list">
          {rows.map((r) => (
            <li key={r.id} className={`today-row${r.at > shownAt ? ' today-row--new' : ''}`}>
              <button
                type="button"
                className="today-row__btn"
                aria-label={`${r.name}${r.repeating ? ', repeating' : ''}, ${r.kind === 'income' ? 'income ' : ''}${formatMoney(r.amount, symbol)}${r.memo ? `, note: ${r.memo}` : ''}`}
                onClick={() => openEdit({ type: r.repeating ? 'series' : 'entry', id: r.id })}
              >
                <span className="today-row__well" aria-hidden="true">
                  {r.emoji ?? ''}
                </span>
                <span className="today-row__text">
                  <span className="today-row__name">
                    {r.name}
                    {r.repeating && (
                      <>
                        {' '}
                        <span aria-hidden="true">↻</span>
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

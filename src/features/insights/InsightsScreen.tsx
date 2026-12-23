// Insights (BRIEF §7.3, docs/design.md §8.8): summary cards, highlights and one
// card per expense tag, all for the selected period type. Every figure comes
// from core's `insights` and `chartPoints`; this file only lays it out.
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import './insights.css';
import { tagOf } from '../../core/index-data';
import type { PeriodType } from '../../core/types';
import { LargeTitle } from '../../ui/LargeTitle';
import { Highlights } from './Highlights';
import { SummaryCard } from './SummaryCard';
import { TagCard } from './TagCard';
import { useInsights } from './useInsights';
import { PERIOD_OPTIONS, thisUnit } from './wording';

// Kept for the session, so coming back to Insights shows the same period.
let lastType: PeriodType = 'M';

function PeriodSelector({ value, onChange }: { readonly value: PeriodType; readonly onChange: (t: PeriodType) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = PERIOD_OPTIONS.findIndex((o) => o.type === value);
    const size = PERIOD_OPTIONS.length;
    let n: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % size;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i + size - 1) % size;
    else return;
    e.preventDefault();
    const next = PERIOD_OPTIONS[n];
    if (next) {
      onChange(next.type);
      refs.current[n]?.focus();
    }
  };
  return (
    <div className="segmented insights__periods" role="radiogroup" aria-label="Period" onKeyDown={onKeyDown}>
      {PERIOD_OPTIONS.map((o, i) => (
        <button
          key={o.type}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={value === o.type}
          aria-label={o.name}
          tabIndex={value === o.type ? 0 : -1}
          className={`segmented__item${value === o.type ? ' is-selected' : ''}`}
          onClick={() => onChange(o.type)}
        >
          {o.short}
        </button>
      ))}
    </div>
  );
}

export function InsightsScreen() {
  const [type, setTypeState] = useState<PeriodType>(lastType);
  // Remembered for the session whichever way the period changes (tap or arrow keys).
  const setType = (t: PeriodType): void => {
    lastType = t;
    setTypeState(t);
  };
  const data = useInsights(type);
  const { model, ix, symbol } = data;

  return (
    <section className="screen insights" aria-busy={!data.ready}>
      <LargeTitle title="Insights" />
      <PeriodSelector value={type} onChange={setType} />
      {!data.ready ? (
        <div className="insights__skeleton skeleton" aria-hidden="true" />
      ) : (
        <>
          <div className="insights__summary" role="list" aria-label="Summary">
            {model.summary.map((card) => (
              <SummaryCard key={card.measure} card={card} type={type} data={data} />
            ))}
          </div>

          <Highlights model={model} ix={ix} symbol={symbol} />

          <h2 className="group-title">By tag</h2>
          {model.tagCards.length === 0 ? (
            <p className="note insights__empty" data-testid="no-tag-cards">
              No spending {thisUnit(type)} yet. Tags with spending appear here.
            </p>
          ) : (
            <div className="insights__tags" role="list" aria-label="Spending by tag">
              {model.tagCards.map((card) => (
                <TagCard
                  key={card.tagId}
                  card={card}
                  tag={tagOf(ix, card.tagId, 'expense')}
                  type={type}
                  data={data}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

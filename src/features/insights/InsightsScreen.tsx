// Insights (BRIEF §7.3, docs/design.md §8.8): summary cards, highlights and one
// card per expense tag, all for the selected period type. Every figure comes
// from core's `insights` and `chartPoints`; this file only lays it out.
import { useState } from 'react';
import './insights.css';
import { tagOf } from '../../core/index-data';
import type { PeriodType } from '../../core/types';
import { LargeTitle } from '../../ui/LargeTitle';
import { PeriodSelector } from '../../ui/PeriodSelector';
import { Highlights } from './Highlights';
import { SummaryCard } from './SummaryCard';
import { TagCard } from './TagCard';
import { useInsights } from './useInsights';
import { thisUnit } from './wording';

// Kept for the session, so coming back to Insights shows the same period.
let lastType: PeriodType = 'M';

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
      <PeriodSelector value={type} onChange={setType} className="insights__periods" thumb />
      {!data.ready ? (
        <div className="insights__skeleton skeleton" aria-hidden="true" />
      ) : (
        <>
          <div className="insights__summary" role="list" aria-label="Summary">
            {model.summary.map((card, i) => (
              <SummaryCard key={card.measure} card={card} type={type} data={data} order={i} />
            ))}
          </div>

          <Highlights model={model} ix={ix} symbol={symbol} order={model.summary.length} />

          <h2 className="group-title">By tag</h2>
          {model.tagCards.length === 0 ? (
            <p className="note insights__empty" data-testid="no-tag-cards">
              No spending {thisUnit(type)} yet. Tags with spending appear here.
            </p>
          ) : (
            <div className="insights__tags" role="list" aria-label="Spending by tag">
              {model.tagCards.map((card, i) => (
                <TagCard
                  key={card.tagId}
                  order={Math.min(model.summary.length + 3 + i, 7)}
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

import { useId, useState } from 'react';
import { formatMoney, roundRupees } from '../../core/money';
import type { SummaryCard as Card } from '../../core/insights';
import type { PeriodType } from '../../core/types';
import { Arrow, Chevron, Collapse, MeasureChart, type PickedValue } from './parts';
import type { InsightsData } from './useInsights';
import { comparison, directionWord, isGood, MEASURE_NAME, projectionSentence, unitName } from './wording';
import type { ChartPoint } from '../../core/insights';

const PICK: Record<Card['measure'], (p: ChartPoint) => PickedValue> = {
  budget: (p) => ({ actual: p.figures.underOver, tip: 0 }),
  spending: (p) => ({ actual: p.figures.spending, tip: (p.projection?.spending ?? p.figures.spending) - p.figures.spending }),
  income: (p) => ({ actual: p.figures.income, tip: (p.projection?.income ?? p.figures.income) - p.figures.income }),
  savings: (p) => ({ actual: p.figures.savings, tip: (p.projection?.savings ?? p.figures.savings) - p.figures.savings }),
};

export function SummaryCard({ card, type, data }: { readonly card: Card; readonly type: PeriodType; readonly data: InsightsData }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { symbol } = data;
  const good = isGood(card.measure, card.direction);
  const tone = good === null ? 'neutral' : good ? 'good' : 'bad';
  const over = card.measure === 'budget' && roundRupees(card.actual) < 0;
  const name = MEASURE_NAME[card.measure];
  const sentence = [
    projectionSentence(card.measure, type, card.projected, symbol),
    comparison(card.direction, card.average, symbol),
  ]
    .filter((s) => s !== '')
    .join(' ');

  return (
    <article className={`icard${open ? ' is-open' : ''}`} data-testid={`summary-${card.measure}`} role="listitem">
      <button type="button" className="icard__head" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="icard__top">
          <span className={`icard__well icard__well--${tone}`} role="img" aria-label={`${name} ${directionWord(card.direction)}`}>
            <Arrow dir={card.direction} />
          </span>
          <span className="icard__name">{name}</span>
          <Chevron />
        </span>
        <span className="icard__figure" data-testid={`summary-${card.measure}-figure`}>
          {card.measure === 'budget' ? (
            <>
              <span className="icard__num">{formatMoney(Math.abs(card.actual), symbol)}</span>{' '}
              <span className={over ? 'icard__over' : 'icard__under'}>{over ? 'over' : 'under'}</span>
            </>
          ) : (
            formatMoney(card.actual, symbol)
          )}
        </span>
        <span className="icard__sentence" data-testid={`summary-${card.measure}-sentence`}>
          {sentence}
        </span>
      </button>
      <Collapse id={id} open={open}>
        <MeasureChart
          type={type}
          points={data.points}
          pick={PICK[card.measure]}
          average={card.measure === 'budget' ? null : card.average}
          tone={card.measure === 'budget' ? 'budget' : 'plain'}
          signed={card.measure === 'budget' || card.measure === 'savings'}
          title={`${name} per ${unitName(type)}`}
          symbol={symbol}
        />
      </Collapse>
    </article>
  );
}

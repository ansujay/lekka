import { useId, useState } from 'react';
import { tagFigures } from '../../core/figures';
import type { TagCard as Card } from '../../core/insights';
import { formatMoney } from '../../core/money';
import type { PeriodType, Tag } from '../../core/types';
import { Chevron, Collapse, MeasureChart } from './parts';
import type { InsightsData } from './useInsights';
import { byEnd, comparison, unitName } from './wording';

export function TagCard({
  card,
  tag,
  type,
  data,
}: {
  readonly card: Card;
  readonly tag: Tag;
  readonly type: PeriodType;
  readonly data: InsightsData;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { symbol } = data;
  const line = [`Projected ${formatMoney(card.projected, symbol)} ${byEnd(type)}.`, comparison(card.direction, card.average, symbol)]
    .filter((s) => s !== '')
    .join(' ');
  return (
    <article className={`icard icard--tag${open ? ' is-open' : ''}`} data-testid="tag-card" data-tag={card.tagId} role="listitem">
      <button type="button" className="icard__head icard__head--tag" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="icard__emoji" aria-hidden="true">
          {tag.emoji ?? '•'}
        </span>
        <span className="icard__tagtext">
          <span className="icard__tagrow">
            <span className="icard__tagname">{tag.name}</span>
            <span className="icard__amount">{formatMoney(card.actual, symbol)}</span>
            <Chevron />
          </span>
          <span className="icard__sentence">{line}</span>
        </span>
      </button>
      <Collapse id={id} open={open}>
        <MeasureChart
          type={type}
          points={data.points}
          pick={(p) => {
            const actual = tagFigures(p.figures, card.tagId, 'expense').total;
            return { actual, tip: p.projection ? card.projected - actual : 0 };
          }}
          average={card.average}
          tone="plain"
          signed={false}
          title={`${tag.name} per ${unitName(type)}`}
          symbol={symbol}
        />
      </Collapse>
    </article>
  );
}

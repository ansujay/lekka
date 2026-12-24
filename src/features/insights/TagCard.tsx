import { useId } from 'react';
import { tagFigures } from '../../core/figures';
import type { TagCard as Card } from '../../core/insights';
import { formatMoney, roundRupees } from '../../core/money';
import { Roll } from '../../ui/Roll';
import { TagGlyph } from '../../ui/icons';
import type { PeriodType, Tag } from '../../core/types';
import { CardChevron, Collapse, MeasureChart, useSessionOpen } from './parts';
import type { InsightsData } from './useInsights';
import { byEnd, comparison, unitName } from './wording';

export function TagCard({
  card,
  tag,
  type,
  data,
  order,
}: {
  /** Reading order, for staggering the roll of its figure (I2). */
  readonly order: number;
  readonly card: Card;
  readonly tag: Tag;
  readonly type: PeriodType;
  readonly data: InsightsData;
}) {
  const [open, setOpen, restored] = useSessionOpen(`tag:${card.tagId}`);
  const id = useId();
  const sentenceId = `${id}-s`;
  const { symbol } = data;
  const line = [`Projected ${formatMoney(card.projected, symbol)} ${byEnd(type)}.`, comparison(card.direction, card.average, symbol)]
    .filter((s) => s !== '')
    .join(' ');
  return (
    <article className={`icard icard--tag${open ? ' is-open' : ''}`} data-testid="tag-card" data-tag={card.tagId} role="listitem">
      <button
        type="button"
        className="icard__head icard__head--tag"
        aria-label={`${tag.name}, ${formatMoney(card.actual, symbol)}`}
        aria-describedby={sentenceId}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span className="icard__emoji" aria-hidden="true">
          {tag.emoji ?? <TagGlyph className="glyph-tag" />}
        </span>
        <span className="icard__tagtext">
          <span className="icard__tagrow">
            <span className="icard__tagname">{tag.name}</span>
            <Roll className="icard__amount" text={formatMoney(card.actual, symbol)} value={roundRupees(card.actual)} order={order} />
            <CardChevron />
          </span>
          <span key={line} id={sentenceId} className="icard__sentence fade-in">
            {line}
          </span>
        </span>
      </button>
      <Collapse id={id} open={open}>
        <MeasureChart
          open={open}
          still={restored}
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

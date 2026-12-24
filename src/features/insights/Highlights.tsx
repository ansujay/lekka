import { tagOf, type DatasetIndex } from '../../core/index-data';
import type { InsightsModel } from '../../core/insights';
import { formatMoney, roundRupees } from '../../core/money';
import { Roll } from '../../ui/Roll';
import { TagGlyph } from '../../ui/icons';
import { signedMoney, percent } from './wording';

interface Row {
  readonly key: string;
  readonly label: string;
  readonly tagId: string;
  readonly figure: string;
  readonly value: number;
  readonly detail: string;
}

export function Highlights({
  model,
  ix,
  symbol,
  order,
}: {
  readonly model: InsightsModel;
  readonly ix: DatasetIndex;
  readonly symbol: string;
  /** Reading order of the first figure, for staggering the rolls (I2). */
  readonly order: number;
}) {
  const h = model.highlights;
  const rows: Row[] = [];
  if (h.mostSpendy) {
    rows.push({
      key: 'spendy',
      label: 'Most Spendy',
      tagId: h.mostSpendy.tagId,
      figure: formatMoney(h.mostSpendy.variable, symbol),
      value: roundRupees(h.mostSpendy.variable),
      detail: `${percent(h.mostSpendy.share)} of variable spending`,
    });
  }
  if (h.biggestDrop) {
    rows.push({
      key: 'drop',
      label: 'Biggest Drop',
      tagId: h.biggestDrop.tagId,
      figure: signedMoney(h.biggestDrop.change, symbol),
      value: roundRupees(h.biggestDrop.change),
      detail: `Average ${formatMoney(h.biggestDrop.average, symbol)}`,
    });
  }
  if (h.biggestJump) {
    rows.push({
      key: 'jump',
      label: 'Biggest Jump',
      tagId: h.biggestJump.tagId,
      figure: signedMoney(h.biggestJump.change, symbol),
      value: roundRupees(h.biggestJump.change),
      detail: `Average ${formatMoney(h.biggestJump.average, symbol)}`,
    });
  }
  if (rows.length === 0) return null;
  return (
    <>
      <h2 className="group-title">Highlights</h2>
      <div className="insights__highlights" role="list" aria-label="Highlights" data-testid="highlights">
        {rows.map((r, i) => {
          const tag = tagOf(ix, r.tagId, 'expense');
          // A row whose tag changed is new content: it crossfades whole (keyed) instead of rolling.
          return (
            <div key={`${r.key}|${r.tagId}`} className="icard__hl fade-in" role="listitem" data-testid={`highlight-${r.key}`}>
              <span className="icard__emoji" aria-hidden="true">
                {tag.emoji ?? <TagGlyph className="glyph-tag" />}
              </span>
              <span className="icard__tagtext">
                <span className="icard__hllabel">{r.label}</span>
                <span className="icard__tagname">{tag.name}</span>
              </span>
              <span className="icard__hlfig">
                <Roll className="icard__hlnum" text={r.figure} value={r.value} order={Math.min(order + i, 7)} />
                <span key={r.detail} className="icard__hldetail fade-in">
                  {r.detail}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

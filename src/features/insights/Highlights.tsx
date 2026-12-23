import { tagOf, type DatasetIndex } from '../../core/index-data';
import type { InsightsModel } from '../../core/insights';
import { formatMoney } from '../../core/money';
import { signedMoney, percent } from './wording';

interface Row {
  readonly key: string;
  readonly label: string;
  readonly tagId: string;
  readonly figure: string;
  readonly detail: string;
}

export function Highlights({ model, ix, symbol }: { readonly model: InsightsModel; readonly ix: DatasetIndex; readonly symbol: string }) {
  const h = model.highlights;
  const rows: Row[] = [];
  if (h.mostSpendy) {
    rows.push({
      key: 'spendy',
      label: 'Most Spendy',
      tagId: h.mostSpendy.tagId,
      figure: formatMoney(h.mostSpendy.variable, symbol),
      detail: `${percent(h.mostSpendy.share)} of variable spending`,
    });
  }
  if (h.biggestDrop) {
    rows.push({
      key: 'drop',
      label: 'Biggest Drop',
      tagId: h.biggestDrop.tagId,
      figure: signedMoney(h.biggestDrop.change, symbol),
      detail: `Average ${formatMoney(h.biggestDrop.average, symbol)}`,
    });
  }
  if (h.biggestJump) {
    rows.push({
      key: 'jump',
      label: 'Biggest Jump',
      tagId: h.biggestJump.tagId,
      figure: signedMoney(h.biggestJump.change, symbol),
      detail: `Average ${formatMoney(h.biggestJump.average, symbol)}`,
    });
  }
  if (rows.length === 0) return null;
  return (
    <>
      <h2 className="group-title">Highlights</h2>
      <div className="insights__highlights" role="list" aria-label="Highlights" data-testid="highlights">
        {rows.map((r) => {
          const tag = tagOf(ix, r.tagId, 'expense');
          return (
            <div key={r.key} className="icard__hl" role="listitem" data-testid={`highlight-${r.key}`}>
              <span className="icard__emoji" aria-hidden="true">
                {tag.emoji ?? '•'}
              </span>
              <span className="icard__tagtext">
                <span className="icard__hllabel">{r.label}</span>
                <span className="icard__tagname">{tag.name}</span>
              </span>
              <span className="icard__hlfig">
                <span className="icard__hlnum">{r.figure}</span>
                <span className="icard__hldetail">{r.detail}</span>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

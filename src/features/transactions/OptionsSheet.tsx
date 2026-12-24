// The ⋯ sheet (BRIEF §7.1): Date and Repeat, and in income mode a Budget
// section with the Spending Money / Savings split. Loaded on demand.
import { useId, type MouseEvent } from 'react';
import '../../ui/controls.css';
import { isLocalDate } from '../../core/dates';
import type { LocalDate } from '../../core/types';
import { Sheet } from '../../ui/Sheet';
import { MinusGlyph, PlusGlyph, UpDownGlyph } from '../../ui/icons';
import { afterSavings, amountOf, REPEATS, type Repeat } from './entry';
import { entryStore, groupRupees, useEntry } from './useEntry';

const REPEAT_LABEL: Record<Repeat, string> = {
  never: 'Never',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

// Detents for the shared sheet (docs/design.md §8.4): the ⋯ sheet is as tall
// as its rows and Done, no taller, so no empty panel sits under them.
const sheetLayout = {
  detents: ['fit'],
  initialDetent: 'fit',
} as const;

/**
 * A tap anywhere on a Date or Repeat row opens its control, so the whole row
 * (48px) is the target and not only the value pill (A6). Taps on the control
 * itself are left to it.
 */
function openRowControl(e: MouseEvent<HTMLElement>): void {
  const control = e.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement>('.pill-input');
  if (!control || (e.target instanceof Node && control.contains(e.target))) return;
  // The label would also pass the click on; one opening is enough.
  e.preventDefault();
  control.focus();
  try {
    control.showPicker();
  } catch {
    // Not allowed here or not supported: focus alone (a select's menu opens on focus on iOS).
  }
}

function longDate(d: LocalDate): string {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, day ?? 1).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function OptionsSheet({
  open,
  onClose,
  today,
  symbol,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly today: LocalDate;
  readonly symbol: string;
}) {
  const mode = useEntry((s) => s.mode);
  const date = useEntry((s) => s.draft.date);
  const repeat = useEntry((s) => s.draft.repeat);
  const pct = useEntry((s) => s.draft.savingsPct);
  const amount = useEntry((s) => amountOf(s.draft.digits));
  const ids = useId();
  const spend = afterSavings(amount, pct);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={mode === 'income' ? 'Income options' : 'Expense options'}
      {...sheetLayout}
    >
      <div className="options" data-testid="options-sheet">
        {mode === 'income' && (
          <section aria-labelledby={`${ids}-budget`}>
            <h3 id={`${ids}-budget`} className="options__group-title">
              Budget
            </h3>
            <div className="split">
              <div className="split__box">
                <span className="split__name">Spending Money</span>
                <span className="split__amount" data-testid="split-spending">
                  {symbol}
                  {groupRupees(spend)}
                </span>
                <span className="split__pct">{100 - pct}%</span>
              </div>
              <div className="split__box split__box--savings">
                <span className="split__name">Savings</span>
                <span className="split__amount" data-testid="split-savings">
                  {symbol}
                  {groupRupees(amount - spend)}
                </span>
                <span className="split__pct">{pct}%</span>
              </div>
            </div>
            <div className="split__control">
              <button
                type="button"
                className="round-btn"
                aria-label="Save 1% less"
                disabled={pct <= 0}
                onClick={() => entryStore.dispatch({ type: 'setSavingsPct', pct: pct - 1 })}
              >
                <MinusGlyph />
              </button>
              <input
                type="range"
                className="split__slider"
                min={0}
                max={100}
                step={1}
                value={pct}
                aria-label="Savings percentage"
                aria-valuetext={`${pct}% saved, ${100 - pct}% to spend`}
                style={{ ['--pct' as string]: `${pct}%` }}
                onChange={(e) =>
                  entryStore.dispatch({
                    type: 'setSavingsPct',
                    pct: Number(e.target.value),
                  })
                }
              />
              <button
                type="button"
                className="round-btn"
                aria-label="Save 1% more"
                disabled={pct >= 100}
                onClick={() => entryStore.dispatch({ type: 'setSavingsPct', pct: pct + 1 })}
              >
                <PlusGlyph />
              </button>
            </div>
          </section>
        )}
        <ul className="group options__group">
          <li className="group__row options__row" onClick={openRowControl}>
            <label htmlFor={`${ids}-date`}>Date</label>
            <input
              id={`${ids}-date`}
              type="date"
              className="pill-input"
              value={date ?? today}
              required
              onChange={(e) => {
                const v = e.target.value;
                entryStore.dispatch({
                  type: 'setDate',
                  date: isLocalDate(v) && v !== today ? v : null,
                });
              }}
            />
          </li>
          <li className="group__row options__row" onClick={openRowControl}>
            <label htmlFor={`${ids}-repeat`}>Repeat</label>
            <span className="select-pill">
              <select
                id={`${ids}-repeat`}
                className="pill-input"
                value={repeat}
                onChange={(e) =>
                  entryStore.dispatch({
                    type: 'setRepeat',
                    repeat: e.target.value as Repeat,
                  })
                }
              >
                {REPEATS.map((r) => (
                  <option key={r} value={r}>
                    {REPEAT_LABEL[r]}
                  </option>
                ))}
              </select>
              <span className="select-pill__chev" aria-hidden="true">
                <UpDownGlyph />
              </span>
            </span>
          </li>
        </ul>
        {repeat !== 'never' && (
          <p className="options__note">
            Repeats {REPEAT_LABEL[repeat].toLowerCase()} from{' '}
            {date === null || date === today ? 'today' : longDate(date)}, with no end date.
          </p>
        )}
        <div className="options__done">
          <button type="button" className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}

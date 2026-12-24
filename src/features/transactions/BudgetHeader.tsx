import { memo, useDeferredValue, useMemo } from 'react';
import { figuresForPeriod } from '../../core/figures';
import type { DatasetIndex } from '../../core/index-data';
import { formatMoney, roundRupees } from '../../core/money';
import { periodContaining } from '../../core/periods';
import type { LocalDate } from '../../core/types';
import type { AppState } from '../../state/app';
import { useAppState } from '../../state/react';
import { selectIndex } from '../../state/selectors';
import { Roll } from '../../ui/Roll';
import { MoreGlyph } from '../../ui/icons';

const identity = (s: AppState): AppState => s;

/** The header's figure: the current month's under/over, exactly as Insights' Budget card has it in M view. */
export function monthUnderOver(ix: DatasetIndex, today: LocalDate): number {
  return figuresForPeriod(ix, periodContaining('M', today)).underOver;
}

/**
 * The month's under/over figure: the same call the Insights Budget card makes
 * in M view, so the two always agree (docs/decisions.md #5). Computed at low
 * priority (deferred), so it never delays a key press. Until entries and
 * series are loaded a placeholder of the same size holds its place.
 */
export function useMonthUnderOver(today: LocalDate): number | null {
  const state = useAppState(identity);
  const deferred = useDeferredValue(state);
  const ready = deferred.status === 'ready';
  const ix = ready ? selectIndex(deferred) : null;
  return useMemo(() => (ix ? monthUnderOver(ix, today) : null), [ix, today]);
}

export const BudgetHeader = memo(function BudgetHeader({
  today,
  symbol,
  optionsActive,
  onOptions,
}: {
  readonly today: LocalDate;
  readonly symbol: string;
  /** Date or repeat differ from today / Never: a dot on ⋯ says so. */
  readonly optionsActive: boolean;
  readonly onOptions: () => void;
}) {
  const value = useMonthUnderOver(today);
  const over = value !== null && roundRupees(value) < 0;
  // T5: after a save or an edit only the changed digits roll, inside the
  // figure's own width; the first fill after the skeleton is a fade, not a roll.
  return (
    <header className="tx-header">
      <p className="tx-header__text" data-testid="budget-header">
        {value === null ? (
          <span className="skeleton" aria-label="Loading this month’s budget" role="img" />
        ) : (
          <span className="tx-header__fill">
            <Roll className="tx-header__fig" text={formatMoney(Math.abs(value), symbol)} value={roundRupees(value)} />{' '}
            <span key={over ? 'over' : 'under'} className={over ? 'tx-header__over' : 'tx-header__under'}>
              {over ? 'over' : 'under'}
            </span>{' '}
            budget this month
          </span>
        )}
      </p>
      <button
        type="button"
        className="round-btn tx-header__more"
        aria-label={optionsActive ? 'Date and repeat (changed)' : 'Date and repeat'}
        aria-haspopup="dialog"
        onClick={onOptions}
        data-testid="options-button"
      >
        <MoreGlyph />
        {optionsActive && <span className="round-btn__dot" aria-hidden="true" />}
      </button>
    </header>
  );
});

import { useState } from 'react';
import { useApp, useAppState } from '../../state/react';
import { applyUpdate, useUpdateReady } from '../../state/updateReady';
import { amountOf } from '../transactions/entry';
import { groupRupees, useEntry } from '../transactions/useEntry';
import './update-row.css';

type Phase = 'idle' | 'updating' | 'other-windows' | 'failed';

/**
 * Settings > About, while a new version waits: Update switches to it and
 * reloads. Closing and reopening the app does the same, and is what the row
 * asks for if the switch does not happen.
 */
export function UpdateRow() {
  const app = useApp();
  const ready = useUpdateReady();
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const unsaved = useEntry((s) => amountOf(s.draft.digits));
  const [phase, setPhase] = useState<Phase>('idle');
  if (!ready) return null;

  const update = async (): Promise<void> => {
    if (phase === 'updating') return;
    setPhase('updating');
    const result = await applyUpdate();
    if (result !== 'updated') {
      setPhase(result);
      return;
    }
    // Whatever was changed up to now is stored before the page goes away.
    await app.savesDone();
    window.location.reload();
  };

  const note =
    phase === 'failed'
      ? 'Close and reopen Lekka to update.'
      : phase === 'other-windows'
        ? 'Close other Lekka windows, then try again.'
        : unsaved > 0
          ? `The ${symbol}${groupRupees(unsaved)} typed in Transactions is not saved and will be cleared.`
          : '';

  return (
    <li className="group__row update-row" data-testid="update-ready">
      <div className="update-row__text" role="status">
        <span>Update Ready</span>
        {note && <span className="update-row__note">{note}</span>}
      </div>
      {phase !== 'failed' && (
        <button
          type="button"
          className="btn-plain btn-plain--strong update-row__button"
          aria-disabled={phase === 'updating'}
          onClick={() => void update()}
        >
          {phase === 'updating' ? 'Updating…' : 'Update'}
        </button>
      )}
    </li>
  );
}

// Step 3: what was imported, and where to go next.
import type { LocalDate } from '../../core/types';
import { dateLabel, plural } from './importView';
import { Check } from '../../ui/icons';

export interface DoneSummary {
  readonly entries: number;
  readonly series: number;
  readonly tags: number;
  readonly firstDate: LocalDate | null;
  readonly lastDate: LocalDate | null;
}

export function DoneStep({
  summary: s,
  onFinish,
}: {
  readonly summary: DoneSummary;
  readonly onFinish: (tab: 'transactions' | 'history') => void;
}) {
  return (
    <>
      <div className="import-done" role="status" data-testid="import-done">
        <span className="import-done__mark" aria-hidden="true">
          <Check size={34} />
        </span>
        <p className="import-done__text">
          Imported {plural(s.entries, 'entry', 'entries')}, {plural(s.series, 'repeating item', 'repeating items')} and{' '}
          {plural(s.tags, 'new tag', 'new tags')}
          {s.firstDate && s.lastDate ? `, from ${dateLabel(s.firstDate)} to ${dateLabel(s.lastDate)}` : ''}.
        </p>
      </div>
      <p className="import__lead-text">
        Imported repeating items start on the 1st of their first month. If one is really due on another day, open it in
        History and change it “From a date onward”.
      </p>
      <p className="import__lead-text">
        A snapshot of your data from just before the import is in Settings → Snapshots, so the import can be undone. Back
        up soon: only a backup protects against losing this device.
      </p>
      <div className="import__actions">
        <button type="button" className="btn btn--primary btn--large" onClick={() => onFinish('transactions')}>
          Go to Transactions
        </button>
        <button type="button" className="btn btn--secondary btn--large" onClick={() => onFinish('history')}>
          See History
        </button>
      </div>
    </>
  );
}

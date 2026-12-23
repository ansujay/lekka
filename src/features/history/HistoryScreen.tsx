import { LargeTitle } from '../../ui/LargeTitle';
import { PlaceholderRows } from '../../ui/Placeholder';

export function HistoryScreen() {
  return (
    <section className="screen">
      <LargeTitle title="History" />
      <p className="note">Periods, grouping and search arrive in a later phase.</p>
      <PlaceholderRows count={24} label="History row" />
    </section>
  );
}

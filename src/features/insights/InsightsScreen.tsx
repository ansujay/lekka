import { LargeTitle } from '../../ui/LargeTitle';
import { PlaceholderRows } from '../../ui/Placeholder';

export function InsightsScreen() {
  return (
    <section className="screen">
      <LargeTitle title="Insights" />
      <p className="note">Projections, averages and charts arrive in a later phase.</p>
      <PlaceholderRows count={24} label="Insight card" />
    </section>
  );
}

import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { INITIAL_TAB, TABS, type TabId } from './state/tabs';
import { TransactionsScreen } from './features/transactions/TransactionsScreen';
import { TabBar } from './ui/TabBar';
import { Sidebar } from './ui/Sidebar';
import { useCompactOnScroll } from './ui/useCompactOnScroll';

const InsightsScreen = lazy(() =>
  import('./features/insights/InsightsScreen').then((m) => ({ default: m.InsightsScreen })),
);
const HistoryScreen = lazy(() =>
  import('./features/history/HistoryScreen').then((m) => ({ default: m.HistoryScreen })),
);
const SettingsScreen = lazy(() =>
  import('./features/settings/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);

function Screen({ tab }: { readonly tab: TabId }) {
  switch (tab) {
    case 'transactions':
      return <TransactionsScreen />;
    case 'insights':
      return <InsightsScreen />;
    case 'history':
      return <HistoryScreen />;
    case 'settings':
      return <SettingsScreen />;
  }
}

export function App() {
  // Tab state lives in memory only: a cold start always opens Transactions.
  const [tab, setTab] = useState<TabId>(INITIAL_TAB);
  const compact = useCompactOnScroll(tab !== 'transactions', tab);
  const select = useCallback((id: TabId) => setTab(id), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      const target = Number.isInteger(n) ? TABS[n - 1] : undefined;
      if (target) {
        e.preventDefault();
        setTab(target.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <Sidebar active={tab} onSelect={select} />
      <main className="app__main">
        <Suspense fallback={<div className="screen" aria-busy="true" />}>
          <Screen tab={tab} />
        </Suspense>
      </main>
      <TabBar active={tab} compact={compact} onSelect={select} />
    </div>
  );
}

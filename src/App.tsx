import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { INITIAL_TAB, TABS, type TabId } from './state/tabs';
import { useAppState } from './state/react';
import { applyTheme } from './state/theme';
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
const FirstRunScreen = lazy(() =>
  import('./features/first-run/FirstRunScreen').then((m) => ({ default: m.FirstRunScreen })),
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

function StorageError() {
  return (
    <main className="screen" aria-labelledby="storage-error-title">
      <div className="empty-state">
        <h1 id="storage-error-title" className="empty-state__title">
          Lekka can’t open its storage
        </h1>
        <p className="empty-state__text">
          The browser refused access to this app’s data (private browsing can do this). Close other Lekka windows
          and reopen the app.
        </p>
      </div>
    </main>
  );
}

export function App() {
  const firstRun = useAppState((s) => s.firstRun);
  const failed = useAppState((s) => s.status === 'error');
  const theme = useAppState((s) => (s.status === 'loading' ? null : s.settings.theme));

  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  if (failed) return <StorageError />;
  if (firstRun) {
    return (
      <Suspense fallback={<div className="screen" aria-busy="true" />}>
        <FirstRunScreen />
      </Suspense>
    );
  }
  return <Shell />;
}

function Shell() {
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

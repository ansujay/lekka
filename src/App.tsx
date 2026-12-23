import { useCallback, useEffect, useState } from 'react';
import { INITIAL_TAB, TABS, type TabId } from './state/tabs';
import { useApp, useAppState, useNow } from './state/react';
import { selectBackupStatus } from './state/selectors';
import { applyTheme } from './state/theme';
import { TransactionsScreen } from './features/transactions/TransactionsScreen';
import { EditHost } from './features/edit/EditHost';
import { closeImport, ImportFlow, useImportOpen } from './features/import/importHost';
import { onTabRequest } from './state/nav';
import { ChunkBoundary } from './ui/ChunkBoundary';
import { lazyChunk } from './ui/lazyChunk';
import { TabBar } from './ui/TabBar';
import { Sidebar } from './ui/Sidebar';
import { useCompactOnScroll } from './ui/useCompactOnScroll';

const InsightsScreen = lazyChunk(() =>
  import('./features/insights/InsightsScreen').then((m) => ({
    default: m.InsightsScreen,
  })),
);
const HistoryScreen = lazyChunk(() =>
  import('./features/history/HistoryScreen').then((m) => ({
    default: m.HistoryScreen,
  })),
);
const FirstRunScreen = lazyChunk(() =>
  import('./features/first-run/FirstRunScreen').then((m) => ({
    default: m.FirstRunScreen,
  })),
);
const SettingsScreen = lazyChunk(() =>
  import('./features/settings/SettingsScreen').then((m) => ({
    default: m.SettingsScreen,
  })),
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
          The browser refused access to this app’s data (private browsing can do this). Close other Lekka windows and
          reopen the app.
        </p>
      </div>
    </main>
  );
}

/**
 * Says, on whatever screen is showing, that a change was not saved or that the
 * app must be reloaded (BRIEF §8: a lost edit must never pass silently). Fixed
 * over the page, so nothing beneath it moves.
 */
function StorageAlert() {
  const app = useApp();
  const alert = useAppState((s) => s.alert);
  if (alert === null) return null;
  const stale = alert === 'stale';
  return (
    <div className={stale ? 'storage-alert storage-alert--blocking' : 'storage-alert'}>
      <div
        className="storage-alert__card"
        role="alertdialog"
        aria-labelledby="storage-alert-title"
        aria-describedby="storage-alert-text"
      >
        <p id="storage-alert-title" className="storage-alert__title">
          {stale ? 'Reload Lekka to continue' : 'Your last change was not saved'}
        </p>
        <p id="storage-alert-text" className="storage-alert__text">
          {stale
            ? 'Lekka was updated or its storage was closed, so changes can no longer be saved here. Anything entered just now may not have been saved: check after reloading.'
            : 'The device refused the write, so the change has been taken back out. Check what is shown and enter it again. If this keeps happening, free up storage and back up from Settings.'}
        </p>
        <div className="storage-alert__actions">
          {!stale && (
            <button type="button" className="btn-plain" onClick={() => app.dismissAlert()}>
              OK
            </button>
          )}
          <button type="button" className="btn-plain" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const importing = useImportOpen();
  return (
    <>
      {/* Kept mounted under the import flow, so Settings is still there on Cancel. */}
      <div className="app-content" hidden={importing}>
        <Content />
      </div>
      {importing && (
        <ChunkBoundary variant="overlay" onDismiss={closeImport} fallback={<div className="screen" aria-busy="true" />}>
          <ImportFlow />
        </ChunkBoundary>
      )}
      <StorageAlert />
    </>
  );
}

function Content() {
  const firstRun = useAppState((s) => s.firstRun);
  const failed = useAppState((s) => s.status === 'error');
  const theme = useAppState((s) => (s.status === 'loading' ? null : s.settings.theme));

  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  if (failed) return <StorageError />;
  if (firstRun) {
    return (
      <ChunkBoundary fallback={<div className="screen" aria-busy="true" />}>
        <FirstRunScreen />
      </ChunkBoundary>
    );
  }
  return <Shell />;
}

function Shell() {
  // Tab state lives in memory only: a cold start always opens Transactions.
  const [tab, setTab] = useState<TabId>(INITIAL_TAB);
  const compact = useCompactOnScroll(tab !== 'transactions', tab);
  const select = useCallback((id: TabId) => setTab(id), []);
  useEffect(() => onTabRequest(setTab), []);
  // The backup prompt (BRIEF §8: after 7 days or 50 new entries). On the entry
  // screen nothing may appear or move (§7.1), so the prompt is a dot on the
  // Settings destination, where the reminder and "Back up now" are.
  const now = useNow();
  const backupDue = useAppState((s) => s.status === 'ready' && selectBackupStatus(s, now).due);
  const badge: TabId | null = backupDue && tab !== 'settings' ? 'settings' : null;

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
      <Sidebar active={tab} badge={badge} onSelect={select} />
      <main className="app__main">
        {/* Keyed by tab: a screen that failed to load does not block the others. */}
        <ChunkBoundary key={tab} fallback={<div className="screen" aria-busy="true" />}>
          <Screen tab={tab} />
        </ChunkBoundary>
      </main>
      <TabBar active={tab} badge={badge} compact={compact} onSelect={select} />
      <EditHost />
    </div>
  );
}

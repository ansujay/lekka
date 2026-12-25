import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { INITIAL_TAB, TABS, type TabId } from './state/tabs';
import { useApp, useAppState, useNow } from './state/react';
import { selectBackupStatus } from './state/selectors';
import { applyTheme } from './state/theme';
import { TransactionsScreen } from './features/transactions/TransactionsScreen';
import { useWide } from './features/transactions/useEntry';
import { EditHost } from './features/edit/EditHost';
import { closeImport, ImportFlow, useImportOpen } from './features/import/importHost';
import { onTabRequest } from './state/nav';
import { popSubpage } from './state/subpage';
import { ChunkBoundary } from './ui/ChunkBoundary';
import { lazyChunk } from './ui/lazyChunk';
import { TabBar } from './ui/TabBar';
import { Sidebar } from './ui/Sidebar';
import { restoreScroll, rememberScroll } from './ui/scrollMemory';
import { enterScreen, reducedMotion } from './ui/motion';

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

/**
 * N1: the incoming screen's content arrives (docs/motion.md). Rendered inside
 * the screen's Suspense boundary, so a lazy screen animates when the real
 * screen mounts, once, and not its fallback. `dir` is 0 on first paint (no
 * animation), else the sign of the move between tabs.
 */
function Enter({
  tab,
  dir,
  entry,
  host,
  children,
}: {
  readonly tab: TabId;
  readonly dir: number;
  readonly entry: boolean;
  readonly host: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}) {
  const wide = useWide();
  useLayoutEffect(() => {
    // The screen is back where it was left (docs/design.md 8.1), before its first paint.
    restoreScroll(tab);
    const el = host.current?.firstElementChild;
    if (dir !== 0 && el) enterScreen(el, dir, entry, wide);
    // Once per mount: the boundary is keyed by tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return children;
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
          {stale ? 'Reload Lekka to Continue' : 'Your last change was not saved'}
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
  const palette = useAppState((s) => s.settings.palette ?? 'lekka');

  useEffect(() => {
    if (theme) applyTheme(theme, palette);
  }, [theme, palette]);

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
  const current = useRef(tab);
  useLayoutEffect(() => {
    current.current = tab;
  }, [tab]);
  // Another tab: remember where this one is, so coming back finds it there.
  // (Not when the import flow asks: the page offset then is the import's.)
  const go = useCallback((id: TabId, remember = true) => {
    if (id === current.current) return;
    if (remember) rememberScroll(current.current);
    current.current = id;
    setTab(id);
  }, []);
  // The tab bar and sidebar: tapping the tab already shown pops a page pushed
  // in it (Settings), else scrolls it to the top, as on iOS (Transactions
  // never scrolls).
  const select = useCallback(
    (id: TabId) => {
      if (id !== current.current) go(id);
      else if (id === 'settings' && popSubpage()) return;
      else if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    },
    [go],
  );
  // The direction of the last move between tabs (0: none yet, so no animation on launch).
  const mainRef = useRef<HTMLElement>(null);
  const [move, setMove] = useState({ tab, dir: 0 });
  if (move.tab !== tab) {
    const from = TABS.findIndex((t) => t.id === move.tab);
    const to = TABS.findIndex((t) => t.id === tab);
    setMove({ tab, dir: to > from ? 1 : -1 });
  }
  useEffect(() => onTabRequest((id) => go(id, false)), [go]);
  // The other tabs' code, fetched once the launch is over (the data is in and
  // the page is idle), so the first tap on a tab shows it at once. Without
  // this React shows the blank fallback and keeps it up for 300 ms.
  const ready = useAppState((s) => s.status === 'ready');
  useEffect(() => {
    if (!ready) return;
    const warm = (): void => {
      InsightsScreen.preload();
      HistoryScreen.preload();
      SettingsScreen.preload();
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(warm, { timeout: 4000 });
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 500);
    return () => window.clearTimeout(id);
  }, [ready]);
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
        go(target.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  return (
    <div className="app">
      <Sidebar active={tab} badge={badge} onSelect={select} />
      <main ref={mainRef} className="app__main">
        {/* Keyed by tab: a screen that failed to load does not block the others. */}
        <ChunkBoundary key={tab} fallback={<div className="screen" aria-busy="true" />}>
          <Enter tab={tab} dir={move.tab === tab ? move.dir : 0} entry={tab === 'transactions'} host={mainRef}>
            <Screen tab={tab} />
          </Enter>
        </ChunkBoundary>
      </main>
      <TabBar active={tab} badge={badge} onSelect={select} />
      <EditHost />
    </div>
  );
}

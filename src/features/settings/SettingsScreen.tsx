import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import '../../ui/controls.css';
import type { Settings } from '../../core/types';
import { useApp, useAppState, useNow } from '../../state/react';
import { lastBackupText, selectBackupStatus } from '../../state/selectors';
import { useUpdateReady } from '../../state/updateReady';
import { nextSegment } from '../../ui/PeriodSelector';
import { persistenceStatus, type PersistStatus } from '../../storage/persist';
import { ChunkBoundary } from '../../ui/ChunkBoundary';
import { Check, Chevron } from '../../ui/icons';
import { LargeTitle } from '../../ui/LargeTitle';
import { lazyChunk } from '../../ui/lazyChunk';
import { Sheet } from '../../ui/Sheet';
import { FIT_SHEET } from '../../ui/sheetMath';
import { reducedMotion } from '../../ui/motion';
import { applyTheme } from '../../state/theme';
import { InstallNotice } from '../data/InstallNotice';
import { backUpNow, backupOutcomeMessage, csvOutcomeMessage, exportCsv, formatCalendarDate } from '../data/operations';
import { RestoreButton } from '../data/RestoreButton';
import { SnapshotList } from '../data/SnapshotList';
import { openImport } from '../import/importHost';
import type { SubpageId } from '../../state/subpage';
import { SettingsStack, type PageDef, type Push } from './SettingsStack';

// Lazy: the pages' content is only needed when one is pushed, and stays out of the initial chunk.
const TagsBody = lazyChunk(() => import('../tags/TagsBody').then((m) => ({ default: m.TagsBody })));
const AboutPage = lazyChunk(() => import('./AboutPage').then((m) => ({ default: m.AboutPage })));
const DiagnosticsPage = lazyChunk(() => import('./DiagnosticsPage').then((m) => ({ default: m.DiagnosticsPage })));

type ThemeChoice = Settings['theme'];

/** Disclosure chevron size on rows that push a page (about 12px tall). */
const CHEVRON = 20;

const THEMES: readonly { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const PERSIST_TEXT: Record<PersistStatus, string> = {
  protected: 'Protected',
  'not-protected': 'Not Protected',
  unknown: 'Unknown',
};

/**
 * The last status read, for the session: Settings mounts again on each visit
 * and its scroll offset is put back before paint, so whatever it shows must
 * have its height from the first frame. A footer that appeared only once the
 * read came back would push the list down under the restored offset.
 */
let lastPersist: PersistStatus | null = null;

function usePersistStatus(): PersistStatus | null {
  const [status, setStatus] = useState<PersistStatus | null>(lastPersist);
  useEffect(() => {
    let live = true;
    // The browser may grant persistence after the first read (the request is
    // made at boot), so read again whenever the app comes back into view.
    const read = (): void => {
      void persistenceStatus().then((s) => {
        lastPersist = s;
        if (live) setStatus(s);
      });
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') read();
    };
    read();
    window.addEventListener('focus', read);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      window.removeEventListener('focus', read);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return status;
}

function ThemeControl() {
  const app = useApp();
  const theme = useAppState((s) => s.settings.theme);
  const ref = useRef<HTMLDivElement>(null);
  const index = THEMES.findIndex((t) => t.id === theme);
  // S1: the colours crossfade (a view transition where there is one).
  const choose = (id: ThemeChoice): void => {
    if (id === theme) return;
    crossfadeTheme(() => {
      applyTheme(id);
      void app.updateSettings({ theme: id });
    });
  };
  // Arrow keys move and select; only the selected radio is in the Tab order.
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = nextSegment(e.key, index, THEMES.length);
    const t = next < 0 ? undefined : THEMES[next];
    if (!t) return;
    e.preventDefault();
    choose(t.id);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div ref={ref} className="segmented" role="radiogroup" aria-label="Theme" onKeyDown={onKey}>
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={theme === t.id}
          tabIndex={theme === t.id ? 0 : -1}
          className={`segmented__item${theme === t.id ? ' is-selected' : ''}`}
          onClick={() => choose(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function CurrencyRow() {
  const app = useApp();
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const commit = (): void => {
    const v = (draft ?? symbol).trim();
    setDraft(null);
    if (v && v !== symbol) void app.updateSettings({ currencySymbol: v });
  };
  return (
    <li className="group__row">
      <label htmlFor={id}>Currency Symbol</label>
      <input
        id={id}
        className="inline-input"
        type="text"
        maxLength={4}
        autoComplete="off"
        spellCheck={false}
        value={draft ?? symbol}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </li>
  );
}

function DeleteAllSheet({
  open,
  onClose,
  onBackup,
  onDone,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onBackup: () => Promise<string>;
  readonly onDone: (message: string) => void;
}) {
  const app = useApp();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const id = useId();
  const confirmed = typed.trim().toLowerCase() === 'delete';
  const close = (): void => {
    if (busy) return;
    setTyped('');
    setNote('');
    onClose();
  };
  const run = (): void => {
    if (!confirmed) return;
    setBusy(true);
    app.deleteAll().then(
      () => {
        setBusy(false);
        setTyped('');
        onClose();
      },
      () => {
        setBusy(false);
        onDone('Could not delete the data. Nothing was changed.');
      },
    );
  };
  return (
    <Sheet open={open} title="Delete All Data" onClose={close} {...FIT_SHEET}>
      <p className="sheet-text">
        This removes every entry, repeating item and tag from this device, and resets settings.
      </p>
      <p className="sheet-text sheet-text--secondary">
        Back up first if you may want this data again. Internal snapshots are kept, so a mistake can still be undone
        from Snapshots.
      </p>
      <button
        type="button"
        className="btn btn--secondary btn--large"
        onClick={() => void onBackup().then(setNote)}
      >
        Back Up First
      </button>
      <p className="status-line" role="status" aria-live="polite">
        {note}
      </p>
      <label className="field-label" htmlFor={id}>
        Type “delete” to confirm
      </label>
      <input
        id={id}
        className="text-input"
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') run();
        }}
      />
      <div className="sheet-actions">
        <button
          type="button"
          className="btn btn--destructive btn--large"
          disabled={!confirmed || busy}
          onClick={run}
        >
          {busy ? 'Deleting…' : 'Delete All Data'}
        </button>
      </div>
    </Sheet>
  );
}

/**
 * A1: a theme the user picks crossfades the whole page (a same-document View
 * Transition, Safari 18+). The theme is applied inside the callback, after the
 * old page is captured. Without the API, or under reduced motion, it switches
 * at once. A change of the system's scheme is never animated (theme.ts).
 */
function crossfadeTheme(apply: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (typeof doc.startViewTransition !== 'function' || reducedMotion() || document.visibilityState !== 'visible') {
    apply();
    return;
  }
  try {
    doc.startViewTransition(apply);
  } catch {
    apply();
  }
}

const PAGE_TITLES: Record<SubpageId, string> = {
  'tags-expense': 'Expense Tags',
  'tags-income': 'Income Tags',
  about: 'About Lekka',
  diagnostics: 'Device Diagnostics',
};

function describePage(id: SubpageId): PageDef {
  const content =
    id === 'about' ? (
      <AboutPage />
    ) : id === 'diagnostics' ? (
      <DiagnosticsPage />
    ) : (
      <TagsBody kind={id === 'tags-expense' ? 'expense' : 'income'} />
    );
  return {
    title: PAGE_TITLES[id],
    content: (
      <ChunkBoundary key={id} fallback={<div aria-busy="true" />}>
        {content}
      </ChunkBoundary>
    ),
  };
}

/**
 * Settings: the root list, and the pages its chevron rows push (Expense Tags,
 * Income Tags, About Lekka, Device Diagnostics). Rows that act, or start a task in a sheet
 * or the import flow, have no chevron and end in "…" where a choice follows.
 */
export function SettingsScreen() {
  // Warm the pages' code while the list is read, so a push slides in with its content.
  useEffect(() => {
    const warm = (): void => {
      TagsBody.preload();
      AboutPage.preload();
      DiagnosticsPage.preload();
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(warm, { timeout: 3000 });
      return () => cancelIdleCallback(id);
    }
    const t = window.setTimeout(warm, 1000);
    return () => window.clearTimeout(t);
  }, []);
  return <SettingsStack root={SettingsRoot} page={describePage} />;
}

/** One row that pushes a page: label, chevron, and `data-push` so focus can come back to it. */
function PushRow({ id, push, disabled }: { readonly id: SubpageId; readonly push: Push; readonly disabled?: boolean }) {
  return (
    <li className="group__row group__row--action">
      <button
        type="button"
        className="row-action row-action--nav"
        data-push={id}
        disabled={disabled}
        onClick={() => push(id)}
      >
        <span>{PAGE_TITLES[id]}</span>
        <Chevron className="row-action__chev" size={CHEVRON} />
      </button>
    </li>
  );
}

function SettingsRoot({ push }: { readonly push: Push }) {
  const app = useApp();
  const now = useNow();
  const ready = useAppState((s) => s.status === 'ready');
  const submitOnTag = useAppState((s) => s.settings.submitOnTag);
  const backup = useAppState((s) => selectBackupStatus(s, now));
  const persist = usePersistStatus();
  const updateReady = useUpdateReady();
  const switchRef = useRef<HTMLInputElement>(null);
  // The native `switch` attribute gives the iOS haptic for free; set it directly in case React drops it.
  useEffect(() => {
    switchRef.current?.setAttribute('switch', '');
  }, []);
  const [message, setMessage] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const submitId = useId();

  // Synchronous from the tap to share(): the file is built from memory inside backUpNow.
  const backupMessage = (): Promise<string> => backUpNow(app).then(backupOutcomeMessage);
  const onBackup = (): void => {
    void backupMessage().then(setMessage);
  };
  const onCsv = (): void => {
    void exportCsv(app).then((o) => setMessage(csvOutcomeMessage(o)));
  };

  return (
    <section className="screen">
      <LargeTitle title="Settings" />

      {ready && backup.due && (
        <div className="callout" role="note">
          <p>
            {backup.daysSinceBackup === null
              ? 'You have not backed up yet.'
              : `Your last backup was ${lastBackupText(backup.daysSinceBackup).toLowerCase()}.`}{' '}
            {backup.newEntries > 0 &&
              `${backup.newEntries.toLocaleString('en-IN')} ${backup.newEntries === 1 ? 'entry is' : 'entries are'} not in a backup.`}
          </p>
          <button type="button" className="btn btn--primary" onClick={onBackup}>
            Back Up Now
          </button>
        </div>
      )}

      <h2 className="group-title">Data</h2>
      <ul className="group">
        <li className="group__row group__row--action">
          <button type="button" className="row-action" disabled={!ready} onClick={onBackup}>
            <span>Back Up Now</span>
            <span className="row-action__value">Last: {lastBackupText(backup.daysSinceBackup)}</span>
          </button>
        </li>
        <li className="group__row group__row--action">
          <RestoreButton className="row-action" onDone={setMessage}>
            <span>Restore from Backup…</span>
          </RestoreButton>
        </li>
        <li className="group__row group__row--action">
          <button type="button" className="row-action" disabled={!ready} onClick={onCsv}>
            <span>Export CSV</span>
          </button>
        </li>
        <li className="group__row group__row--action">
          <button type="button" className="row-action" disabled={!ready} onClick={openImport}>
            <span>Import from Nudget…</span>
          </button>
        </li>
      </ul>
      <p className="status-line" role="status" aria-live="polite">
        {message}
      </p>
      <ul className="group">
        <li className="group__row">
          <span>Last Backup</span>
          <span className="group__value" data-testid="last-backup">
            {lastBackupText(backup.daysSinceBackup)}
          </span>
        </li>
        <li className="group__row">
          <span>Persistent Storage</span>
          <span className="group__value" data-testid="persist-status">
            {persist ? PERSIST_TEXT[persist] : '…'}
          </span>
        </li>
      </ul>
      {persist === 'not-protected' && (
        <p className="group-footer" data-testid="persist-advice">
          The browser may clear this app’s data when storage runs low, so back up regularly.
        </p>
      )}

      <h2 className="group-title">Snapshots</h2>
      <SnapshotList onDone={setMessage} />
      <p className="group-footer">
        Snapshots guard against mistakes. They live on this device, so only a backup protects against losing it.
      </p>

      <ul className="group">
        <li className="group__row group__row--action">
          <button
            type="button"
            className="row-action row-action--destructive"
            disabled={!ready}
            onClick={() => setDeleteOpen(true)}
          >
            Delete All Data…
          </button>
        </li>
      </ul>

      <h2 className="group-title">Appearance</h2>
      <div className="group group--pad">
        <ThemeControl />
      </div>
      <ul className="group">
        <CurrencyRow />
      </ul>

      <h2 className="group-title">Tags</h2>
      <ul className="group">
        <PushRow id="tags-expense" push={push} disabled={!ready} />
        <PushRow id="tags-income" push={push} disabled={!ready} />
      </ul>

      <h2 className="group-title">Entry</h2>
      <ul className="group">
        <li className="group__row">
          <label className="toggle-row" htmlFor={submitId}>
            Submit Expense When Tagged
          </label>
          <input
            id={submitId}
            ref={switchRef}
            className="switch"
            type="checkbox"
            role="switch"
            checked={submitOnTag}
            onChange={(e) => void app.updateSettings({ submitOnTag: e.target.checked })}
          />
        </li>
      </ul>
      <p className="group-footer">
        When off, tapping a tag selects it and <Check className="glyph-inline" />
        <span className="sr-only">the tick</span> saves.
      </p>

      <h2 className="group-title">About</h2>
      <ul className="group">
        <PushRow id="about" push={push} />
        <li className="group__row">
          <span>Version</span>
          <span className="group__value">{__APP_VERSION__}</span>
        </li>
        {updateReady && (
          <li className="group__row" data-testid="update-ready">
            <span role="status">Update ready — close and reopen Lekka</span>
          </li>
        )}
        <li className="group__row">
          <span>Build Date</span>
          <span className="group__value">{formatCalendarDate(__BUILD_DATE__)}</span>
        </li>
        <PushRow id="diagnostics" push={push} />
      </ul>
      <InstallNotice />

      <DeleteAllSheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onBackup={backupMessage}
        onDone={setMessage}
      />
    </section>
  );
}

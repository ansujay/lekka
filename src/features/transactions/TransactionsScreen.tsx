// The entry screen (BRIEF §7.1, docs/design.md §8.5 and §8.14). Fixed layout,
// never scrolls; every box has its size before data arrives, so nothing moves
// after first paint. Keys act on pointerdown through the entry store.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chipTags } from '../../core/tags';
import type { EntryInput } from '../../core/ops';
import type { Tag } from '../../core/types';
import type { AppState } from '../../state/app';
import { useApp, useAppState, useClock, useNow } from '../../state/react';
import { addEntryHere } from '../../state/location';
import { ChunkBoundary } from '../../ui/ChunkBoundary';
import { lazyChunk } from '../../ui/lazyChunk';
import { AmountTile } from './AmountTile';
import { BudgetHeader } from './BudgetHeader';
import { checkAction, saveDraft, type Captured } from './entry';
import { Keypad } from './Keypad';
import { TagChips, type ChipFlash } from './TagChips';
import { TodayList } from './TodayList';
import { entryStore, groupRupees, mark, useEntry, useWide } from './useEntry';
import './transactions.css';

const OptionsSheet = lazyChunk(() => import('./OptionsSheet'));
const TagsSheet = lazyChunk(() => import('../tags/TagsSheet').then((m) => ({ default: m.TagsSheet })));

const NO_TAGS: readonly Tag[] = [];
const selectTags = (s: AppState): readonly Tag[] => s.dataset.tags;
const HINT_MS = 1400;

function isTextField(el: EventTarget | null): boolean {
  return el instanceof Element && el.closest('input, textarea, select, [contenteditable="true"]') !== null;
}

let interactiveMarked = false;

export function TransactionsScreen() {
  const app = useApp();
  const clock = useClock();
  useNow(); // re-render on focus and every minute, so "today" and the month stay current
  const today = clock.today();
  const wide = useWide();

  const status = useAppState((s) => s.status);
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const submitOnTag = useAppState((s) => s.settings.submitOnTag);
  const allTags = useAppState(selectTags);
  const mode = useEntry((s) => s.mode);
  const optionsActive = useEntry(
    (s) => s.draft.repeat !== 'never' || (s.draft.date !== null && s.draft.date !== today),
  );
  const loading = status === 'loading';
  const tags = useMemo(() => (loading ? NO_TAGS : chipTags(allTags, mode)), [allTags, mode, loading]);

  const [sheet, setSheet] = useState<'options' | 'tags' | null>(null);
  const [mounted, setMounted] = useState<{ options: boolean; tags: boolean }>({
    options: false,
    tags: false,
  });
  const [flash, setFlash] = useState<ChipFlash | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const chipsRef = useRef<HTMLDivElement>(null);

  // The keypad and tags are usable now: record it once per launch (Playwright reads it).
  useEffect(() => {
    if (!loading && !interactiveMarked) {
      interactiveMarked = true;
      mark('lekka-entry-interactive');
    }
  }, [loading]);

  // Fetch the sheets' code while idle, so the first ⋯ tap opens at once.
  useEffect(() => {
    const warm = (): void => {
      OptionsSheet.preload();
      TagsSheet.preload();
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(warm, { timeout: 4000 });
      return () => cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1500);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (hint === null) return;
    const t = window.setTimeout(() => setHint(null), HINT_MS);
    return () => window.clearTimeout(t);
  }, [hint]);

  const tagName = useCallback(
    (id: string): string => app.getState().dataset.tags.find((t) => t.id === id)?.name ?? '',
    [app],
  );

  const onSaved = useCallback(
    (c: Captured) => {
      mark('lekka-entry-save-committed');
      const money = `${symbol}${groupRupees(c.amountRupees)}`;
      setAnnounce(`Saved ${c.kind === 'income' ? 'income ' : ''}${money}, ${tagName(c.tagId)}`);
    },
    [symbol, tagName],
  );

  // The app shows the failed write on any screen (StorageAlert); this is the
  // spoken part, naming the entry.
  const onFailed = useCallback(
    (c: Captured) => {
      const money = `${symbol}${groupRupees(c.amountRupees)}`;
      setAnnounce(`Not saved: ${c.kind === 'income' ? 'income ' : ''}${money}, ${tagName(c.tagId)}`);
    },
    [symbol, tagName],
  );

  const save = useCallback(
    (tagId: string): void => {
      mark('lekka-entry-save-start');
      // "Today" is read at the tap, so an app left open past midnight saves under the new day.
      const day = clock.today();
      const sink = { addSeries: app.addSeries, addEntry: (input: EntryInput) => addEntryHere(app, input, day) };
      const c = saveDraft(entryStore, sink, tagId, day, onSaved, onFailed);
      if (c) setFlash((f) => ({ tagId, n: (f?.n ?? 0) + 1 }));
    },
    [app, clock, onSaved, onFailed],
  );

  const focusTags = useCallback(() => {
    const el =
      chipsRef.current?.querySelector<HTMLButtonElement>('.chip[tabindex="0"]') ??
      chipsRef.current?.querySelector<HTMLButtonElement>('.chip');
    el?.focus();
    setHint('Choose a tag');
  }, []);

  const onTag = useCallback(
    (tagId: string) => {
      if (submitOnTag) {
        save(tagId);
        return;
      }
      const cur = entryStore.getState().draft.tagId;
      entryStore.dispatch({
        type: 'selectTag',
        tagId: cur === tagId ? null : tagId,
      });
    },
    [submitOnTag, save],
  );

  const onCheck = useCallback(() => {
    const s = entryStore.getState();
    const action = checkAction(s, submitOnTag);
    if (action === 'save' && s.draft.tagId) {
      // A tag archived or deleted (Edit Tags) after it was selected is no longer a choice.
      const id = s.draft.tagId;
      const live = chipTags(app.getState().dataset.tags, s.mode).some((t) => t.id === id);
      if (live) save(id);
      else {
        entryStore.dispatch({ type: 'selectTag', tagId: null });
        focusTags();
      }
    } else if (action === 'pickTag') focusTags();
  }, [app, submitOnTag, save, focusTags]);

  const openSheet = useCallback((which: 'options' | 'tags') => {
    setMounted((m) => (m[which] ? m : { ...m, [which]: true }));
    setSheet(which);
  }, []);
  const closeSheet = useCallback(() => setSheet(null), []);
  const openOptions = useCallback(() => openSheet('options'), [openSheet]);
  const openTags = useCallback(() => openSheet('tags'), [openSheet]);

  // Laptop keyboard: digits and Backspace edit the amount anywhere on the
  // screen unless a text field has focus; Enter saves; Escape clears.
  useEffect(() => {
    if (sheet !== null) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTextField(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="alertdialog"]')) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        entryStore.dispatch({ type: 'digit', digit: Number(e.key) });
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        entryStore.dispatch({ type: 'backspace' });
      } else if (e.key === 'Escape') {
        entryStore.dispatch({ type: 'clear' });
      } else if (e.key === 'Enter') {
        // A focused button (a chip, the tile) acts on Enter itself.
        if (e.target instanceof Element && e.target.closest('button, a')) return;
        e.preventDefault();
        onCheck();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, onCheck]);

  return (
    <section className="tx" data-fixed-screen="" aria-labelledby="transactions-title">
      <h1 id="transactions-title" className="sr-only">
        Transactions
      </h1>
      <BudgetHeader today={today} symbol={symbol} optionsActive={optionsActive} onOptions={openOptions} />
      <div className="tx__body">
        <div className="tx__entry">
          <div className="tx__spacer" />
          <AmountTile symbol={symbol} hint={hint} />
          <MemoField />
          <div className="tx__spacer tx__spacer--note" />
          <div ref={chipsRef} className="tx__chips">
            <TagChips
              tags={tags}
              kind={mode}
              loading={loading}
              submitOnTag={submitOnTag}
              flash={flash}
              onTag={onTag}
              onEditTags={openTags}
            />
          </div>
          <Keypad submitOnTag={submitOnTag} wide={wide} onCheck={onCheck} />
        </div>
        {wide && <TodayList today={today} symbol={symbol} />}
      </div>
      <p className="sr-only" aria-live="polite" data-testid="entry-status">
        {announce}
      </p>
      <AmountAnnouncer symbol={symbol} />
      {mounted.options && (
        <ChunkBoundary variant="overlay" onDismiss={closeSheet}>
          <OptionsSheet open={sheet === 'options'} onClose={closeSheet} today={today} symbol={symbol} />
        </ChunkBoundary>
      )}
      {mounted.tags && (
        <ChunkBoundary variant="overlay" onDismiss={closeSheet}>
          <TagsSheet open={sheet === 'tags'} kind={mode} onClose={closeSheet} />
        </ChunkBoundary>
      )}
    </section>
  );
}

function MemoField() {
  const memo = useEntry((s) => s.draft.memo);
  return (
    <input
      className="memo"
      type="text"
      value={memo}
      placeholder="Add a note"
      aria-label="Note"
      autoComplete="off"
      enterKeyHint="done"
      maxLength={200}
      onChange={(e) => entryStore.dispatch({ type: 'setMemo', memo: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      data-testid="memo"
    />
  );
}

/** Announces the amount politely as it is typed (VoiceOver). */
function AmountAnnouncer({ symbol }: { readonly symbol: string }) {
  const digits = useEntry((s) => s.draft.digits);
  const mode = useEntry((s) => s.mode);
  const text =
    digits === '' ? '' : `${mode === 'income' ? 'Income' : 'Expense'} ${symbol}${groupRupees(Number(digits))}`;
  return (
    <p className="sr-only" aria-live="polite" data-testid="amount-live">
      {text}
    </p>
  );
}

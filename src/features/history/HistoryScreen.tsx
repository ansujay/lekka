// History (BRIEF §7.4): one card per period, newest first, back through all
// data, with grouping and recurring filters (remembered in Settings), a period
// selector and search. Loaded as its own chunk.
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { canAnimate, fadeIn } from '../../ui/motion';
import { historySummaries, type HistoryQuery } from '../../core/history';
import type { HistoryGrouping, HistoryView, PeriodType } from '../../core/types';
import type { AppState } from '../../state/app';
import { useApp, useAppState, useClock, useNow } from '../../state/react';
import { selectIndex } from '../../state/selectors';
import { LargeTitle } from '../../ui/LargeTitle';
import { PeriodSelector } from '../../ui/PeriodSelector';
import { preloadEdit } from '../edit/editTarget';
import { FilterMenu } from './FilterMenu';
import { HistoryList } from './HistoryList';
import { barTitle, HistoryModel } from './model';
import './history.css';

// The period type is kept for the session (switching tabs and back keeps it),
// not between launches: the brief remembers only the filter menu's choices.
let sessionType: PeriodType = 'M';
let sessionSearch = '';
// Open groups (Repeating, a tag's rows) survive a switch to another tab and back.
let sessionExpanded: ReadonlySet<string> = new Set();

const selectIx = (s: AppState) => (s.status === 'ready' ? selectIndex(s) : null);


function toTop(): void {
  if (window.scrollY > 0) window.scrollTo({ top: 0 });
}

export function HistoryScreen() {
  const app = useApp();
  const clock = useClock();
  useNow();
  // Every row opens Edit Transaction: have its code ready before the first tap.
  useEffect(preloadEdit, []);
  const today = clock.today();
  const ix = useAppState(selectIx);
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const grouping = useAppState((s) => s.settings.historyGrouping);
  const view = useAppState((s) => s.settings.historyView);

  const [type, setTypeState] = useState<PeriodType>(sessionType);
  const [search, setSearchState] = useState(sessionSearch);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(sessionExpanded);
  const deferredSearch = useDeferredValue(search);

  const setType = useCallback((t: PeriodType) => {
    sessionType = t;
    setTypeState(t);
    toTop();
  }, []);
  const setSearch = (q: string): void => {
    sessionSearch = q;
    setSearchState(q);
  };

  const query = useMemo<HistoryQuery>(
    () => ({ grouping, view, search: deferredSearch }),
    [grouping, view, deferredSearch],
  );
  const summaries = useMemo(() => (ix ? historySummaries(ix, type, query, today) : null), [ix, type, query, today]);
  const model = useMemo(
    () => (ix && summaries ? new HistoryModel(ix, query, summaries, undefined, today) : null),
    [ix, query, summaries, today],
  );

  const onToggle = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      sessionExpanded = next;
      return next;
    });
  }, []);

  // A new period type, grouping or view is a different list: start it from the
  // newest card rather than at whatever lies at the old scroll offset.
  const onGrouping = useCallback(
    (g: HistoryGrouping) => {
      toTop();
      void app.updateSettings({ historyGrouping: g });
    },
    [app],
  );
  const onView = useCallback(
    (v: HistoryView) => {
      toTop();
      void app.updateSettings({ historyView: v });
    },
    [app],
  );

  // H5: another period, grouping or view is new content: the list crossfades,
  // never row by row.
  const bodyRef = useRef<HTMLDivElement>(null);
  const shownKey = useRef(`${type}|${grouping}|${view}`);
  useLayoutEffect(() => {
    const key = `${type}|${grouping}|${view}`;
    if (shownKey.current === key) return;
    shownKey.current = key;
    if (bodyRef.current && canAnimate()) fadeIn(bodyRef.current);
  }, [type, grouping, view]);

  // C5: "/" or Cmd/Ctrl+F jumps to the search field, unless a text field has
  // focus (the browser's own find stays then) or a sheet is open.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.altKey || e.shiftKey) return;
      const find = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f';
      const slash = e.key === '/' && !e.metaKey && !e.ctrlKey;
      if (!find && !slash) return;
      const a = document.activeElement;
      if (a instanceof HTMLElement && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The compact bar names the period on screen once the large title has
  // scrolled away (docs/design.md §8.3).
  const [currentCard, setCurrentCard] = useState<string | null>(null);
  const current = currentCard === null ? undefined : model?.summaries.find((s) => s.period.key === currentCard);
  const compactTitle = current ? barTitle(current.period) : null;

  const searching = deferredSearch.trim() !== '';
  const stale = search !== deferredSearch;

  return (
    <section className="screen history">
      <LargeTitle
        title="History"
        compactTitle={compactTitle}
        trailing={<FilterMenu grouping={grouping} view={view} onGrouping={onGrouping} onView={onView} />}
      />
      <div className="history__controls">
        <PeriodSelector value={type} onChange={setType} thumb />
        <label className="hsearch">
          <svg className="hsearch__glyph" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L20 20" />
          </svg>
          <span className="sr-only">Search Notes and Tags</span>
          <input
            ref={searchRef}
            type="search"
            className="hsearch__input"
            placeholder="Search"
            value={search}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape' && search) {
                e.preventDefault();
                setSearch('');
              }
            }}
            data-testid="history-search"
          />
        </label>
      </div>
      <div ref={bodyRef} className={`history__body${stale ? ' is-stale' : ''}`}>
        {!model && <div className="history__loading" aria-busy="true" aria-label="Loading History" />}
        {model && model.summaries.length === 0 && (
          <div className="empty-state history__empty">
            <p className="empty-state__title">{searching ? 'No matches' : 'Nothing here yet'}</p>
            <p className="empty-state__text">
              {searching
                ? `Nothing in ${view === 'all' ? 'your history' : 'this view'} matches “${deferredSearch.trim()}”.`
                : view === 'all'
                  ? 'Transactions you add appear here, grouped by period.'
                  : 'No transactions in this view. Choose View All in the filter menu to see everything.'}
            </p>
          </div>
        )}
        {model && ix && model.summaries.length > 0 && (
          <HistoryList
            key={`${type}|${grouping}`}
            listKey={`${type}|${grouping}`}
            model={model}
            ix={ix}
            expanded={expanded}
            onToggle={onToggle}
            symbol={symbol}
            today={today}
            onCurrent={setCurrentCard}
          />
        )}
      </div>
    </section>
  );
}

// The History filter menu (BRIEF §7.4): two independent choices, remembered
// between launches through Settings. A glass popover anchored to the round
// filter button, with menu semantics: two groups of menuitemradio, arrow keys
// move, Enter/Space choose, Escape closes and returns focus to the button.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { HistoryGrouping, HistoryView } from '../../core/types';

const GROUPINGS: readonly { value: HistoryGrouping; label: string }[] = [
  { value: 'date', label: 'Group by Date' },
  { value: 'tag', label: 'Group by Tag' },
];
const VIEWS: readonly { value: HistoryView; label: string }[] = [
  { value: 'all', label: 'View All' },
  { value: 'nonRecurring', label: 'View Non-Recurring' },
  { value: 'recurring', label: 'View Recurring' },
];

function FilterGlyph() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M7 12h10M10 17h4" />
    </svg>
  );
}

function Check({ on }: { readonly on: boolean }) {
  return (
    <svg className="fmenu__check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ visibility: on ? 'visible' : 'hidden' }}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

export function FilterMenu({
  grouping,
  view,
  onGrouping,
  onView,
}: {
  readonly grouping: HistoryGrouping;
  readonly view: HistoryView;
  readonly onGrouping: (g: HistoryGrouping) => void;
  readonly onView: (v: HistoryView) => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const filtered = view !== 'all';

  const items = (): HTMLElement[] => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];

  // Focus the checked grouping on open.
  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    first?.focus();
  }, [open]);

  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (at + 1) % list.length;
    else if (e.key === 'ArrowUp') next = (at - 1 + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (next >= 0) {
      e.preventDefault();
      list[next]?.focus();
    }
  };

  return (
    <div className="fmenu-anchor">
      <button
        ref={btnRef}
        type="button"
        className={`hist-round${filtered ? ' hist-round--on' : ''}`}
        aria-label={filtered ? `Filter, ${VIEWS.find((v) => v.value === view)?.label}` : 'Filter'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => setOpen((o) => !o)}
        data-testid="history-filter"
      >
        <FilterGlyph />
      </button>
      {/* A tap outside only closes the menu, as on iOS: a transparent backdrop
          takes it (and any scroll), so the row or control beneath is not
          activated. Closed on click, not pointerdown, so the whole tap lands
          on the backdrop and no click falls through once it has gone. */}
      {open && <div className="fmenu-backdrop" aria-hidden="true" data-testid="fmenu-backdrop" onClick={() => close(false)} />}
      {open && (
        <div
          ref={menuRef}
          id={`${id}-menu`}
          className="fmenu glass glass-spec"
          role="menu"
          aria-label="History filter"
          onKeyDown={onKey}
        >
          <div role="group" aria-label="Grouping" className="fmenu__group">
            {GROUPINGS.map((g) => (
              <button
                key={g.value}
                type="button"
                role="menuitemradio"
                aria-checked={grouping === g.value}
                tabIndex={-1}
                className="fmenu__item"
                onClick={() => {
                  onGrouping(g.value);
                  close(true);
                }}
              >
                <Check on={grouping === g.value} />
                {g.label}
              </button>
            ))}
          </div>
          <div role="separator" className="fmenu__sep" />
          <div role="group" aria-label="Show" className="fmenu__group">
            {VIEWS.map((v) => (
              <button
                key={v.value}
                type="button"
                role="menuitemradio"
                aria-checked={view === v.value}
                tabIndex={-1}
                className="fmenu__item"
                onClick={() => {
                  onView(v.value);
                  close(true);
                }}
              >
                <Check on={view === v.value} />
                {v.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

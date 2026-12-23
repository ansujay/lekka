import { useRef, type KeyboardEvent } from 'react';
import { TABS, type TabId } from '../state/tabs';
import { TabIcon } from './icons';
import { NavBadge, navLabel } from './TabBar';

interface SidebarProps {
  readonly active: TabId;
  /** The destination that shows a dot, if any. */
  readonly badge?: TabId | null;
  readonly onSelect: (id: TabId) => void;
}

/** Wide-screen navigation: the same four destinations as the tab bar. */
export function Sidebar({ active, badge = null, onSelect }: SidebarProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const current = refs.current.findIndex((b) => b === document.activeElement);
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const next = (Math.max(current, 0) + step + TABS.length) % TABS.length;
    refs.current[next]?.focus();
  };

  return (
    <nav className="sidebar" aria-label="Main" onKeyDown={onKeyDown}>
      <div className="sidebar__brand">Lekka</div>
      <div className="sidebar__items" style={{ ['--i' as string]: TABS.findIndex((t) => t.id === active) }}>
        <div className="sidebar__fill" aria-hidden="true" />
      {TABS.map((t, i) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            ref={(el) => {
              refs.current[i] = el;
            }}
            className={`sidebar__item${isActive ? ' is-active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            aria-label={navLabel(t.label, badge === t.id)}
            onClick={() => onSelect(t.id)}
          >
            <TabIcon id={t.id} active={isActive} size={20} />
            <span>{t.label}</span>
            {badge === t.id && <NavBadge inline />}
            <kbd className="sidebar__kbd" aria-hidden="true">
              {'\u2318'}
              {i + 1}
            </kbd>
          </button>
        );
      })}
      </div>
    </nav>
  );
}

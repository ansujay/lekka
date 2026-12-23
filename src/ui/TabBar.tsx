import { TABS, type TabId } from '../state/tabs';
import { TabIcon } from './icons';

/**
 * A dot on a destination that wants attention (a backup is due, BRIEF §8).
 * Absolutely placed, so it never moves anything; the tab's name says what the
 * dot means, so it is not colour alone. Styled by `.nav-badge` in shell.css.
 */
export function NavBadge({ inline = false }: { readonly inline?: boolean }) {
  return (
    <i
      className={inline ? 'nav-badge nav-badge--inline' : 'nav-badge'}
      aria-hidden="true"
      data-testid="nav-badge"
    />
  );
}

/** The accessible name of a destination, with the reason for its badge. */
export function navLabel(label: string, badged: boolean): string | undefined {
  return badged ? `${label}, backup due` : undefined;
}

interface TabBarProps {
  readonly active: TabId;
  /** The destination that shows a dot, if any. */
  readonly badge?: TabId | null;
  readonly compact: boolean;
  readonly onSelect: (id: TabId) => void;
}

/** Floating glass capsule. position: fixed (never sticky: iOS 26). */
export function TabBar({ active, badge = null, compact, onSelect }: TabBarProps) {
  const index = TABS.findIndex((t) => t.id === active);
  return (
    <nav className={`tabbar glass${compact ? ' tabbar--compact' : ''}`} aria-label="Main">
      <div className="tabbar__pill" style={{ transform: `translateX(${index * 100}%)` }} aria-hidden="true" />
      {TABS.map((t) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            className={`tabbar__tab${isActive ? ' is-active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            aria-label={navLabel(t.label, badge === t.id)}
            onClick={() => onSelect(t.id)}
          >
            <TabIcon id={t.id} active={isActive} />
            {badge === t.id && <NavBadge />}
            <span className="tabbar__label">{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

import { TABS, type TabId } from '../state/tabs';
import { TabIcon } from './icons';

interface TabBarProps {
  readonly active: TabId;
  readonly compact: boolean;
  readonly onSelect: (id: TabId) => void;
}

/** Floating glass capsule. position: fixed (never sticky: iOS 26). */
export function TabBar({ active, compact, onSelect }: TabBarProps) {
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
            onClick={() => onSelect(t.id)}
          >
            <TabIcon id={t.id} active={isActive} />
            <span className="tabbar__label">{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

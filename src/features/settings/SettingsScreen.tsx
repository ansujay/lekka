import { LargeTitle } from '../../ui/LargeTitle';
import { setTheme, useTheme, type ThemeChoice } from '../../state/theme';

const THEMES: readonly { id: ThemeChoice; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export function SettingsScreen() {
  const theme = useTheme();
  return (
    <section className="screen">
      <LargeTitle title="Settings" />
      <h2 className="group-title">Appearance</h2>
      <div className="group group--pad">
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={theme === t.id}
              className={`segmented__item${theme === t.id ? ' is-selected' : ''}`}
              onClick={() => setTheme(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <h2 className="group-title">About</h2>
      <ul className="group">
        <li className="group__row">
          <span>Version</span>
          <span className="group__value">{__APP_VERSION__}</span>
        </li>
      </ul>
      <p className="note">Data, backup and entry settings arrive in later phases.</p>
    </section>
  );
}

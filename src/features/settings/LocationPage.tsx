// Settings › Save Location (decisions #35): the switch, what it does, and the
// one-time step that stops Safari asking for permission again and again.
import { useEffect, useId, useRef, useState } from 'react';
import { forgetDenied, locate, safariKind, wasDenied } from '../../state/location';
import { useApp, useAppState } from '../../state/react';
import './location.css';

const SAFARI = safariKind(navigator.userAgent, navigator.maxTouchPoints);

const BLOCKED_HELP =
  SAFARI === 'phone'
    ? 'In the Settings app, open Privacy & Security, Location Services, Safari Websites and choose While Using the App. If it is already on, follow the steps below.'
    : 'Allow it for this site in your browser’s settings.';

function inHomeScreenApp(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function LocationPage() {
  const app = useApp();
  const on = useAppState((s) => s.settings.saveLocation === true);
  const [blocked, setBlocked] = useState(wasDenied);
  const ref = useRef<HTMLInputElement>(null);
  const asked = useRef(0);
  const id = useId();
  // The native `switch` attribute gives the iOS haptic; set directly in case React drops it.
  useEffect(() => {
    ref.current?.setAttribute('switch', '');
  }, []);

  const toggle = (next: boolean): void => {
    const n = ++asked.current;
    setBlocked(false);
    forgetDenied();
    void app.updateSettings({ saveLocation: next });
    if (!next) return;
    // Ask now, where the question makes sense, and not at the first entry.
    void locate().then((r) => {
      if (n !== asked.current || r !== 'denied') return;
      void app.updateSettings({ saveLocation: false });
      setBlocked(true);
    });
  };

  return (
    <div data-testid="location-page">
      <ul className="group">
        <li className="group__row">
          <label className="toggle-row" htmlFor={id}>
            Save Location
          </label>
          <input
            id={id}
            ref={ref}
            className="switch"
            type="checkbox"
            role="switch"
            checked={on}
            onChange={(e) => toggle(e.target.checked)}
          />
        </li>
      </ul>
      <p className="group-footer">
        Remembers where you are when you add an entry for today. It stays on this device and in your backups. To see the
        place, tap the entry in History.
      </p>
      <p className={blocked ? 'group-footer' : 'sr-only'} role="status">
        {blocked && (
          <>
            <strong className="location__blocked">Location is off for Lekka.</strong> {BLOCKED_HELP}{' '}
            {on ? 'Lekka tries again at your next entry.' : 'Then turn Save Location on again.'}
          </>
        )}
      </p>
      {SAFARI && (on || blocked) && <SafariSteps phone={SAFARI === 'phone'} />}
    </div>
  );
}

function SafariSteps({ phone }: { readonly phone: boolean }) {
  // Someone already in Safari has no address to open.
  const [elsewhere] = useState(inHomeScreenApp);
  return (
    <>
      <h2 className="group-title">Allow Location in Safari</h2>
      <div className="group location__guide">
        <p>Do this once, or Safari may keep asking for your location.</p>
        <ol className="location__steps">
          {elsewhere && <AddressStep />}
          {phone ? (
            <li>
              Tap the menu button beside the address, then <strong>Website Settings</strong>.
            </li>
          ) : (
            <li>
              In the menu bar, open the Safari menu and choose <strong>Settings for This Website</strong>.
            </li>
          )}
          <li>
            Set Location to <strong>Allow</strong>.
          </li>
        </ol>
      </div>
      {elsewhere && (
        <p className="group-footer">
          Lekka will look empty in Safari, because it keeps separate data from this app. Just change the setting and come
          back.
        </p>
      )}
    </>
  );
}

const COPIED_MS = 2000;

/** The permission belongs to this exact address, so it is read from the page and not written here. */
function AddressStep() {
  const path = import.meta.env.BASE_URL.replace(/\/$/, '');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);
  const copy = (): void => {
    // The address can also be selected by hand, so a refusal needs no message.
    navigator.clipboard.writeText(`${window.location.origin}${path}/`).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  return (
    <li>
      In Safari, go to <strong className="location__address">{`${window.location.host}${path}`}</strong>
      <button type="button" className="btn btn--secondary location__copy" onClick={copy}>
        {copied ? 'Copied' : 'Copy Address'}
      </button>
      <span className="sr-only" role="status">
        {copied ? 'Address copied' : ''}
      </span>
    </li>
  );
}

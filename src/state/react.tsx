// React bindings: the app store and the clock come from context so tests and
// later phases can inject their own (BRIEF §11: a fixed clock in tests).
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { systemClock, type Clock } from '../core/clock';
import type { App, AppState } from './app';

const AppContext = createContext<App | null>(null);
const ClockContext = createContext<Clock | null>(null);

export function AppProvider({ app, children }: { readonly app: App; readonly children: ReactNode }) {
  return <AppContext.Provider value={app}>{children}</AppContext.Provider>;
}

export function ClockProvider({ clock, children }: { readonly clock: Clock; readonly children: ReactNode }) {
  return <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>;
}

export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error('useApp outside AppProvider');
  return app;
}

/** Subscribes to a slice of state. The selector must return a stable value for unchanged input. */
export function useAppState<T>(select: (s: AppState) => T): T {
  const app = useApp();
  return useSyncExternalStore(app.subscribe, () => select(app.getState()));
}

let fallbackClock: Clock | undefined;
export function useClock(): Clock {
  const c = useContext(ClockContext);
  if (c) return c;
  fallbackClock ??= systemClock();
  return fallbackClock;
}

/** The current time, refreshed on focus and at least once a minute while visible (BRIEF §6.4). */
export function useNow(): number {
  const clock = useClock();
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    const tick = (): void => {
      if (document.visibilityState === 'visible') setNow(clock.now());
    };
    const id = window.setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [clock]);
  return now;
}

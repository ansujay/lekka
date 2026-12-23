// Clock and ids (docs/core-api.md §2.3).
import { epochDay, fromYmd, toLocalDate } from './dates';
import type { EpochMs, LocalDate } from './types';

const DAY_MS = 86_400_000;

export interface Clock {
  now(): EpochMs;
  today(): LocalDate;
  /** (ms since local midnight) / 86_400_000, in [0, 1). */
  dayFraction(): number;
  readonly tz?: string;
}

export interface Moment {
  readonly now: EpochMs;
  readonly today: LocalDate;
  readonly dayFraction: number;
}

/** Returns a new unique id. The app passes `() => crypto.randomUUID()`. */
export type IdGen = () => string;

/** Reads the clock once. If `today()` changes during the read (midnight), reads again. */
export function momentOf(clock: Clock): Moment {
  for (let attempt = 0; ; attempt++) {
    const today = clock.today();
    const now = clock.now();
    const dayFraction = clock.dayFraction();
    if (clock.today() === today || attempt >= 2) return { now, today, dayFraction };
  }
}

function clampFraction(f: number): number {
  if (!Number.isFinite(f) || f < 0) return 0;
  return f >= 1 ? 1 - Number.EPSILON / 2 : f;
}

/** A clock frozen at the given reading, for tests. dayFraction defaults to 0. */
export function fixedClock(today: string, dayFraction = 0, now?: EpochMs): Clock {
  const d = toLocalDate(today);
  const f = clampFraction(dayFraction);
  const n = now ?? Math.round(epochDay(d) * DAY_MS + f * DAY_MS);
  return {
    now: () => n,
    today: () => d,
    dayFraction: () => f,
  };
}

/** The real clock: the only function in core that reads the real time. */
export function systemClock(): Clock {
  let tz: string | undefined;
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    tz = undefined;
  }
  // eslint-disable-next-line no-restricted-syntax -- the single sanctioned clock read
  const read = (): Date => new Date();
  const clock: Clock = {
    now: () => read().getTime(),
    today: () => {
      const d = read();
      return fromYmd(d.getFullYear(), d.getMonth() + 1, d.getDate());
    },
    dayFraction: () => {
      const d = read();
      const ms = ((d.getHours() * 60 + d.getMinutes()) * 60 + d.getSeconds()) * 1000 + d.getMilliseconds();
      return clampFraction(ms / DAY_MS);
    },
  };
  return tz ? { ...clock, tz } : clock;
}

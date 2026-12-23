// A damped spring with an initial velocity (docs/motion.md §4.2), for drag
// releases that CSS cannot do: a linear() curve always starts at rest. Lives
// with the sheet code (a lazy chunk), not in the initial bundle.

export interface SpringParams {
  /** Period of the undamped spring, in seconds (SwiftUI's "response"). */
  readonly response: number;
  /** Damping fraction ζ: 1 is critical, below 1 overshoots. */
  readonly damping: number;
}

/** --spring-sheet and --spring-snappy, as parameters. */
export const SHEET: SpringParams = { response: 0.4, damping: 0.92 };
export const SNAPPY: SpringParams = { response: 0.28, damping: 0.74 };

export interface SpringState {
  x: number;
  /** Velocity, units per second. */
  v: number;
}

/** Stiffness and damping coefficient for unit mass. */
export function coefficients(p: SpringParams): { k: number; c: number } {
  const k = (2 * Math.PI / p.response) ** 2;
  return { k, c: 2 * p.damping * Math.sqrt(k) };
}

/**
 * Advances `s` towards `to` by `dt` seconds: semi-implicit Euler in sub-steps
 * of at most 1/240 s, so a long frame stays stable.
 */
export function springStep(s: SpringState, to: number, p: SpringParams, dt: number): void {
  const { k, c } = coefficients(p);
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.v += (-k * (s.x - to) - c * s.v) * h;
    s.x += s.v * h;
  }
}

/** At rest: within half a pixel and slower than 5 px/s. */
export function settled(s: SpringState, to: number): boolean {
  return Math.abs(s.x - to) < 0.5 && Math.abs(s.v) < 5;
}

export interface SpringOptions extends SpringParams {
  readonly onUpdate: (x: number) => void;
  /** Called once, when at rest or when `doneAt` says so; the spring keeps running after an early done. */
  readonly onDone?: () => void;
  /** Counts as done early (a dismiss is done at 95% of the way). */
  readonly doneAt?: (x: number) => boolean;
}

/** Springs from `from` to `to` starting at velocity `v0` (units/s). Returns cancel(). */
export function springTo(from: number, to: number, v0: number, o: SpringOptions): () => void {
  const s: SpringState = { x: from, v: v0 };
  let last = performance.now();
  let id = 0;
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    o.onDone?.();
  };
  const frame = (now: number): void => {
    const dt = Math.min(1 / 30, Math.max(0, (now - last) / 1000));
    last = now;
    springStep(s, to, o, dt);
    if (settled(s, to)) {
      o.onUpdate(to);
      finish();
      return;
    }
    o.onUpdate(s.x);
    if (o.doneAt?.(s.x)) finish();
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(id);
}

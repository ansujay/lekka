import { describe, expect, it } from 'vitest';
import { SHEET, SNAPPY, coefficients, settled, springStep, type SpringParams, type SpringState } from './spring';

const DT = 1 / 60;

/** Runs a spring from `from` to `to` at `v0`, returning every position and the time to rest. */
function run(p: SpringParams, from: number, to: number, v0 = 0): { xs: number[]; t: number } {
  const s: SpringState = { x: from, v: v0 };
  const xs: number[] = [];
  let t = 0;
  while (!settled(s, to) && t < 5) {
    springStep(s, to, p, DT);
    xs.push(s.x);
    t += DT;
  }
  return { xs, t };
}

describe('spring', () => {
  it('stiffness and damping follow response and ζ', () => {
    const { k, c } = coefficients({ response: 0.4, damping: 0.92 });
    expect(k).toBeCloseTo((2 * Math.PI / 0.4) ** 2);
    expect(c).toBeCloseTo(2 * 0.92 * Math.sqrt(k));
  });

  it('the sheet spring settles in about its token duration, without overshoot', () => {
    const { xs, t } = run(SHEET, 0, 400);
    expect(t).toBeGreaterThan(0.3);
    // --spring-sheet-dur (410ms) is the settle to 0.2%; to half a pixel of 400px takes a little longer.
    expect(t).toBeLessThan(0.6);
    expect(Math.max(...xs)).toBeLessThanOrEqual(400.5);
  });

  it('the snappy spring overshoots about 3%', () => {
    const { xs } = run(SNAPPY, 0, 100);
    const peak = Math.max(...xs);
    expect(peak).toBeGreaterThan(101.5);
    expect(peak).toBeLessThan(104.5);
  });

  it('a release velocity carries on before it turns back', () => {
    // Released at 300px moving down at 2000px/s, aimed back at 0: it keeps going first.
    const { xs } = run(SHEET, 300, 0, 2000);
    expect(xs[0]).toBeGreaterThan(300);
    expect(Math.max(...xs)).toBeGreaterThan(305);
    expect(xs[xs.length - 1]).toBeCloseTo(0, 0);
  });

  it('a long frame is split into small steps and stays stable', () => {
    const s: SpringState = { x: 0, v: 0 };
    springStep(s, 100, SNAPPY, 1 / 30);
    springStep(s, 100, SNAPPY, 1 / 30);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(s.x).toBeGreaterThan(0);
    expect(s.x).toBeLessThan(110);
  });

  it('is settled only when close and slow', () => {
    expect(settled({ x: 99.8, v: 1 }, 100)).toBe(true);
    expect(settled({ x: 99.8, v: 50 }, 100)).toBe(false);
    expect(settled({ x: 98, v: 0 }, 100)).toBe(false);
  });
});

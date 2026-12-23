import { describe, expect, it } from 'vitest';
import { direction, rollPlan, toMs } from './motion';

describe('rollPlan (digit roll)', () => {
  it('rolls only the changed characters, rightmost first', () => {
    const p = rollPlan('₹12,340', '₹12,390');
    expect(p.map((s) => s.c).join('')).toBe('₹12,390');
    expect(p.filter((s) => s.rank !== undefined)).toEqual([{ c: '9', rank: 0, old: '4' }]);
  });

  it('ranks changed slots from the right and aligns strings of different lengths from the right', () => {
    const p = rollPlan('₹10,050', '₹9,870');
    expect(p.map((s) => s.c).join('')).toBe('₹9,870');
    // Right-aligned: 0→0 same; 5→7, 0→8, ,→, same, 0→9, 1→₹.
    expect(p.map((s) => s.rank ?? '-')).toEqual([3, 2, '-', 1, 0, '-']);
    expect(p[3]).toEqual({ c: '8', rank: 1, old: '0' });
    // A symbol replacing a digit rolls in, with no leaving glyph.
    expect(p[0]).toEqual({ c: '₹', rank: 3 });
  });

  it('leaves the final text intact however it changes', () => {
    for (const [a, b] of [
      ['₹0', '₹1,250'],
      ['+₹5,48,622', '+₹48,622'],
      ['−₹30', '−₹1,280'],
    ] as const) {
      expect(rollPlan(a, b).map((s) => s.c).join('')).toBe(b);
    }
  });

  it('caps the stagger rank', () => {
    const p = rollPlan('₹11,11,11,111', '₹22,22,22,222');
    expect(Math.max(...p.map((s) => s.rank ?? 0))).toBe(6);
  });

  it('does not roll a first value or an unchanged one', () => {
    expect(rollPlan(null, '₹5').every((s) => s.rank === undefined)).toBe(true);
    expect(rollPlan('₹5', '₹5').every((s) => s.rank === undefined)).toBe(true);
  });

  it('rolls up for a rise and down for a fall', () => {
    expect(direction(10, 12)).toBe(1);
    expect(direction(12, 10)).toBe(-1);
  });
});

describe('toMs', () => {
  it('reads ms and s (the build writes 240ms as .24s)', () => {
    expect(toMs('240ms')).toBe(240);
    expect(toMs('.24s')).toBe(240);
    expect(toMs(' 0.016s ')).toBe(16);
    expect(toMs('1ms')).toBe(1);
    expect(toMs('')).toBe(0);
  });
});

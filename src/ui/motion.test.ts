import { describe, expect, it } from 'vitest';
import { direction, rollPlan, toMs } from './motion';

describe('rollPlan (digit roll)', () => {
  it('rolls only the changed characters, rightmost first', () => {
    const p = rollPlan('₹12,340', '₹12,390');
    expect(p.map((s) => s.c).join('')).toBe('₹12,390');
    expect(p.filter((s) => s.rank !== undefined)).toEqual([{ c: '9', rank: 0, old: '4' }]);
  });

  it('ranks changed slots from the right and aligns numbers of different lengths from the right', () => {
    const p = rollPlan('₹10,050', '₹9,870');
    expect(p.map((s) => s.c).join('')).toBe('₹9,870');
    // Right-aligned: 0→0 same; 5→7, 0→8, ,→, same, 0→9; the leading 1 has no slot.
    expect(p.map((s) => s.rank ?? '-')).toEqual(['-', 2, '-', 1, 0, '-']);
    expect(p[3]).toEqual({ c: '8', rank: 1, old: '0' });
  });

  it('never rolls the sign or the currency symbol, whatever the width does', () => {
    for (const [a, b] of [
      ['₹35,710', '₹2,762'],
      ['₹0', '₹5,250'],
      ['−₹30', '−₹1,280'],
      ['+₹5,48,622', '+₹48,622'],
      ['₹500', '−₹200'],
    ] as const) {
      const p = rollPlan(a, b);
      const fixed = b.search(/\d/);
      expect(p.slice(0, fixed).every((s) => s.rank === undefined && s.old === undefined)).toBe(true);
      // The old symbol is never drawn as a leaving glyph inside the number.
      expect(p.some((s) => s.old !== undefined && /[₹+−]/.test(s.old))).toBe(false);
    }
  });

  it('draws a leaving copy of every character that is replaced, digit or not', () => {
    // 1,000 → 9999 (right-aligned): the comma's slot now holds a 9.
    const p = rollPlan('₹1,000', '₹99,999');
    expect(p.map((s) => s.old ?? '-')).toEqual(['-', '-', '1', '-', '0', '0', '0']);
    expect(rollPlan('₹1,000', '₹9999')[1]).toEqual({ c: '9', rank: 3, old: ',' });
    // A slot with nothing before it rolls in with no leaving glyph.
    expect(rollPlan('₹0', '₹5,250')[1]).toEqual({ c: '5', rank: 3 });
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

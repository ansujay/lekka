import { describe, expect, it } from 'vitest';
import { dropIndex, moveItem, pickEmoji, shiftFor } from './tagMath';

describe('pickEmoji', () => {
  it('clears on empty', () => {
    expect(pickEmoji('')).toEqual({ kind: 'clear' });
    expect(pickEmoji('  ')).toEqual({ kind: 'clear' });
  });
  it('accepts one emoji of any shape', () => {
    expect(pickEmoji('🍔')).toEqual({ kind: 'emoji', value: '🍔' });
    expect(pickEmoji('✈️')).toEqual({ kind: 'emoji', value: '✈️' });
    expect(pickEmoji('👨‍👩‍👧')).toEqual({ kind: 'emoji', value: '👨‍👩‍👧' });
    expect(pickEmoji('🇮🇳')).toEqual({ kind: 'emoji', value: '🇮🇳' });
    expect(pickEmoji('👍🏽')).toEqual({ kind: 'emoji', value: '👍🏽' });
    expect(pickEmoji('1️⃣')).toEqual({ kind: 'emoji', value: '1️⃣' });
  });
  it('keeps the last emoji when several are present', () => {
    expect(pickEmoji('🍔🛒')).toEqual({ kind: 'emoji', value: '🛒' });
    expect(pickEmoji('🍔 x 🛒')).toEqual({ kind: 'emoji', value: '🛒' });
  });
  it('rejects text and digits', () => {
    expect(pickEmoji('a')).toEqual({ kind: 'invalid' });
    expect(pickEmoji('12')).toEqual({ kind: 'invalid' });
    expect(pickEmoji('#')).toEqual({ kind: 'invalid' });
  });
});

describe('reorder math', () => {
  it('moves items', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 0, 9)).toEqual(['b', 'a']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('drop index rounds to the nearest row and clamps', () => {
    expect(dropIndex(2, 0, 52, 5)).toBe(2);
    expect(dropIndex(2, 30, 52, 5)).toBe(3);
    expect(dropIndex(2, 20, 52, 5)).toBe(2);
    expect(dropIndex(2, -120, 52, 5)).toBe(0);
    expect(dropIndex(2, 999, 52, 5)).toBe(4);
    expect(dropIndex(2, 100, 0, 5)).toBe(2);
  });
  it('shifts rows between the grab and the drop', () => {
    const shifts = (from: number, over: number) => [0, 1, 2, 3, 4].map((i) => shiftFor(i, from, over));
    expect(shifts(1, 3)).toEqual([0, 0, -1, -1, 0]);
    expect(shifts(3, 1)).toEqual([0, 1, 1, 0, 0]);
    expect(shifts(2, 2)).toEqual([0, 0, 0, 0, 0]);
  });
});

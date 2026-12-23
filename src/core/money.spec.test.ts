// Independent spec tests for money.ts (docs/core-api.md §12.3; BRIEF §5, §6.2; decisions #14).
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  formatMoney, multiplyDecimalToRupees, parseDecimalToPaise, rescaleAmount, roundRupees, rupeesToPaise,
  savingsPortion, significantDecimals, spendingPortion,
} from './money';
import { expectMoney } from './__spec__/fixtures';

const MINUS = '\u2212';

describe('savings split', () => {
  it('spendingPortion and savingsPortion are unrounded and add up', () => {
    expectMoney(spendingPortion(6000000, 20), 4800000);
    expectMoney(savingsPortion(6000000, 20), 1200000);
    expectMoney(spendingPortion(101, 33), 67.67);
    expectMoney(savingsPortion(101, 33), 33.33);
    expect(spendingPortion(500)).toBe(500);
    expect(savingsPortion(500)).toBe(0);
    expect(spendingPortion(500, 0)).toBe(500);
    expect(spendingPortion(500, 100)).toBe(0);
    expectMoney(spendingPortion(6000000 * 12 / 365, 20), 157808.219178082); // = 6000000 × 12 / 365 × 0.8 // §16.3 budget for the day
  });
  it('property: portions sum to the amount', async () => {
    await fc.assert(fc.property(fc.double({ min: 0, max: 1e9, noNaN: true }), fc.integer({ min: 0, max: 100 }), (a, p) => {
      expect(Math.abs(spendingPortion(a, p) + savingsPortion(a, p) - a)).toBeLessThanOrEqual(1e-6);
    }));
  });
});

describe('roundRupees (half away from zero, never −0)', () => {
  it.each([
    [4158.33, 42], [4158.333333, 42], [150, 2], [149, 1], [149.999, 1], [50, 1], [49, 0], [0, 0],
    [-150, -2], [-149, -1], [-50, -1], [-49, 0], [-1, 0], [54862200, 548622], [250, 3], [350, 4],
    [197260.273973, 1973], [13680821.917808, 136808],
  ])('roundRupees(%f) = %i', (p, r) => {
    const got = roundRupees(p);
    expect(got).toBe(r);
    expect(Object.is(got, -0)).toBe(false);
  });
});

describe('formatMoney', () => {
  it.each([
    [54862200, '\u20B9', '\u20B95,48,622'],
    [-150, '\u20B9', `${MINUS}\u20B92`],
    [-49, '\u20B9', '\u20B90'],
    [0, '\u20B9', '\u20B90'],
    [4158.333333, '\u20B9', '\u20B942'],
    [10000000, '\u20B9', '\u20B91,00,000'],
    [1000000000, '\u20B9', '\u20B91,00,00,000'],
    [99900, '\u20B9', '\u20B9999'],
    [100000, '\u20B9', '\u20B91,000'],
    [-306884166.6667, '\u20B9', `${MINUS}\u20B930,68,842`],
    [150, '$', '$2'],
    [123456789, 'Rs ', 'Rs 12,34,568'],
  ])('formatMoney(%f, %j) = %j', (p, sym, want) => {
    expect(formatMoney(p, sym)).toBe(want);
  });
});

describe('rupeesToPaise', () => {
  it('converts whole rupees', () => {
    expect(rupeesToPaise(0)).toBe(0);
    expect(rupeesToPaise(280)).toBe(28000);
    expect(rupeesToPaise(60000)).toBe(6000000);
  });
});

describe('parseDecimalToPaise (no floating point)', () => {
  it.each<[string, number | null]>([
    ['280', 28000],
    ['41.583378904109589041095890410958904109', 4158],
    ['0.005', 1],
    ['0.0049', 0],
    ['0.0050000000000000000001', 1],
    ['0.5', 50],
    ['.5', 50],
    ['12.', 1200],
    ['0', 0],
    ['0.00', 0],
    ['00280', 28000],
    ['41.585', 4159], // half up
    ['41.584999999999999999999', 4158], // a float parse would round this to 41.585
    ['0.995', 100],
    ['9.995', 1000],
    ['1.10', 110],
    ['1234567890123', 123456789012300], // 13 integer digits
    ['', null],
    ['.', null],
    ['-1', null],
    ['+1', null],
    ['1e3', null],
    ['1E3', null],
    ['1,000', null],
    ['1.2.3', null],
    ['abc', null],
    ['12a', null],
    ['1234567890123456', null], // 16 integer digits
    ['NaN', null],
    ['Infinity', null],
    ['0x10', null],
    ['१२', null], // non-ASCII digits
  ])('parseDecimalToPaise(%j) = %s', (text, want) => {
    expect(parseDecimalToPaise(text)).toBe(want);
  });

  it('property: agrees with exact integer arithmetic on generated digit strings', async () => {
    await fc.assert(fc.property(
      fc.integer({ min: 0, max: 10_000_000 }), fc.string({ unit: fc.constantFrom('0', '1', '2', '3', '4', '5', '6', '7', '8', '9'), minLength: 0, maxLength: 30 }),
      (intPart, frac) => {
        const text = frac === '' ? String(intPart) : `${intPart}.${frac}`;
        const padded = (frac + '000').slice(0, 3);
        const twoDigits = Number(padded.slice(0, 2));
        const third = Number(padded[2]);
        const paise = intPart * 100 + twoDigits + (third >= 5 ? 1 : 0);
        expect(parseDecimalToPaise(text)).toBe(paise);
      },
    ));
  });
});

describe('significantDecimals', () => {
  it.each<[string, number | null]>([
    ['280', 0], ['280.50', 1], ['41.5833789', 7], ['0.10', 1], ['1.000', 0], ['12.', 0], ['.25', 2],
    ['41.583378904109589041095890410958904109', 36], ['x', null], ['', null], ['-1.5', null],
  ])('significantDecimals(%j) = %s', (text, want) => {
    expect(significantDecimals(text)).toBe(want);
  });
});

describe('multiplyDecimalToRupees', () => {
  it.each<[string, number, number | null]>([
    ['41.583378904109589041095890410958904109', 12, 49900], // 498.99999… → ₹499
    ['41.58337890410958904', 12, 49900],
    ['280', 12, 336000],
    ['0.04', 12, 0], // 0.48 → ₹0
    ['0.05', 10, 100], // exactly 0.5 → half up → ₹1
    ['0.125', 4, 100], // 0.5 → ₹1
    ['10.49', 1, 1000],
    ['10.5', 1, 1100],
    ['abc', 12, null],
  ])('multiplyDecimalToRupees(%j, %i) = %s', (text, f, want) => {
    expect(multiplyDecimalToRupees(text, f)).toBe(want);
  });
});

describe('rescaleAmount (keeps the yearly total, whole rupees, min ₹1)', () => {
  it.each<[number, 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly', 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly', number]>([
    [36000, 'yearly', 'quarterly', 9000], // ₹360 → ₹90
    [49900, 'yearly', 'monthly', 4200], // ₹41.58 → ₹42
    [49900, 'yearly', 'quarterly', 12500], // ₹124.75 → ₹125
    [4200, 'monthly', 'yearly', 50400], // ₹42 × 12
    [10000, 'weekly', 'monthly', 43500], // ₹100 × (365/7) / 12 = ₹434.52 → ₹435
    [100, 'monthly', 'daily', 100], // ₹1 × 12 / 365 → ₹0.03 → minimum ₹1
    [6000000, 'monthly', 'quarterly', 18000000],
    [300000, 'quarterly', 'monthly', 100000],
  ])('rescaleAmount(%i, %s, %s) = %i', (a, f, t, want) => {
    expect(rescaleAmount(a, f, t)).toBe(want);
  });
});

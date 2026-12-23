import { describe, expect, it } from 'vitest';
import {
  byEnd,
  comparison,
  directionWord,
  isGood,
  percent,
  projectionSentence,
  signedMoney,
  thisUnit,
  unitName,
} from './wording';

describe('Insights wording', () => {
  it('follows the period type', () => {
    expect(byEnd('D')).toBe('by end of day');
    expect(byEnd('W')).toBe('by end of week');
    expect(byEnd('2W')).toBe('by end of fortnight');
    expect(byEnd('M')).toBe('by end of month');
    expect(byEnd('3M')).toBe('by end of quarter');
    expect(byEnd('Y')).toBe('by end of year');
    expect(unitName('3M')).toBe('quarter');
    expect(thisUnit('D')).toBe('today');
    expect(thisUnit('2W')).toBe('this fortnight');
  });

  it('words the comparison and hides it with no average', () => {
    expect(comparison('up', 150_000, '₹')).toBe('Up from an average of ₹1,500.');
    expect(comparison('down', 150_000, '₹')).toBe('Down from an average of ₹1,500.');
    expect(comparison('flat', 150_000, '₹')).toBe('In line with an average of ₹1,500.');
    expect(comparison('none', null, '₹')).toBe('');
    expect(comparison('up', null, '₹')).toBe('');
  });

  it('words each summary projection', () => {
    expect(projectionSentence('spending', 'M', 2_266_500, '₹')).toBe('You are projected to spend ₹22,665 by end of month.');
    expect(projectionSentence('income', 'W', 650_000, '₹')).toBe('You are projected to earn ₹6,500 by end of week.');
    expect(projectionSentence('budget', 'M', 3_033_500, '₹')).toBe('You are projected to finish ₹30,335 under budget by end of month.');
    expect(projectionSentence('budget', 'Y', -100_000, '₹')).toBe('You are projected to finish ₹1,000 over budget by end of year.');
    expect(projectionSentence('savings', 'D', 50_000, '₹')).toBe('You are projected to save ₹500 by end of day.');
    expect(projectionSentence('savings', 'D', -50_000, '₹')).toBe('You are projected to overspend your income by ₹500 by end of day.');
  });

  it('judges whether a direction is good news', () => {
    expect(isGood('spending', 'up')).toBe(false);
    expect(isGood('spending', 'down')).toBe(true);
    expect(isGood('income', 'up')).toBe(true);
    expect(isGood('savings', 'down')).toBe(false);
    expect(isGood('budget', 'up')).toBe(true);
    expect(isGood('budget', 'flat')).toBeNull();
    expect(isGood('income', 'none')).toBeNull();
    expect(directionWord('none')).toBe('no average yet');
  });

  it('formats shares and changes', () => {
    expect(percent(0.609137)).toBe('61%');
    expect(percent(0.001)).toBe('<1%');
    expect(percent(1)).toBe('100%');
    expect(signedMoney(9_401_719, '₹')).toBe('+₹94,017');
    expect(signedMoney(-4_240_322, '₹')).toBe('\u2212₹42,403');
  });
});

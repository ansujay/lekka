import { describe, expect, it } from 'vitest';
import { snapshotText } from './snapshotText';

const at = (y: number, m: number, d: number, h: number, min: number): number => new Date(y, m - 1, d, h, min).getTime();
const now = new Date(2027, 0, 9);

describe('snapshotText', () => {
  it('a daily snapshot names its day once', () => {
    const t = snapshotText({ kind: 'daily', reason: 'daily', day: '2027-01-07', createdAt: at(2027, 1, 7, 12, 24) }, now);
    expect(t.title).toBe('Thu, 7 Jan');
    expect(t.when).toMatch(/^12:24\s?pm$/i);
    expect(t.from).toBe('before your first change on Thu, 7 Jan');
  });

  it('another one says what it was taken before, and when', () => {
    const t = snapshotText({ kind: 'op', reason: 'pre-restore', createdAt: at(2027, 1, 7, 9, 5) }, now);
    expect(t.title).toBe('Before Restore');
    expect(t.when).toMatch(/^7 Jan, 09:05\s?am$/i);
    expect(t.from).toMatch(/^7 Jan, 09:05\s?am \(Before Restore\)$/i);
  });

  it('shows the year when it is not this one', () => {
    const old = { kind: 'daily', reason: 'daily', day: '2026-12-31', createdAt: at(2026, 12, 31, 12, 24) } as const;
    expect(snapshotText(old, now).title).toMatch(/^Thu, 31 Dec,? 2026$/);
    expect(snapshotText({ kind: 'op', reason: 'pre-import', createdAt: old.createdAt }, now).when).toMatch(/^31 Dec 2026, 12:24/);
  });
});

import { describe, expect, it } from 'vitest';
import { editImportSeries, planNudgetImport, type ImportIssue, type ImportReview } from '../../core/import';
import { rescaleAmount } from '../../core/money';
import type { LocalDate } from '../../core/types';
import {
  addPicked,
  canonicalZone,
  commitCounts,
  dataLineCount,
  emojiFromInput,
  filterZones,
  firstGrapheme,
  formatOffset,
  issueAmount,
  moneyExact,
  monthEnd,
  monthLabel,
  monthRows,
  parseRupees,
  reviewWarnings,
  rupeesText,
  seriesSpanText,
  skippedIssues,
  sniffKind,
  splitByActive,
  withinTolerance,
  zoneOffsetMinutes,
  zonesWithOffset,
  type PickedFile,
} from './importView';

import expenses from '../../../tests/fixtures/nudget/expenses.csv?raw';
import incomes from '../../../tests/fixtures/nudget/incomes.csv?raw';
const TODAY = '2026-04-20' as LocalDate;

function plan(files: string[], tz = 'Asia/Kolkata'): ImportReview {
  return planNudgetImport(files, { tz, existingTags: [], today: TODAY, months: 6 });
}

const picked = (name: string, text: string, size = text.length): PickedFile => ({ name, size, text, kind: sniffKind(text) });

describe('files', () => {
  it('sniffs the kind from the header, past a BOM and blank lines', () => {
    expect(sniffKind(expenses)).toBe('expense');
    expect(sniffKind(incomes)).toBe('income');
    expect(sniffKind('\n\r\n  DATE, COST, TAG, MEMO\n')).toBe('expense');
    expect(sniffKind('\uFEFFSTART DATE, AMOUNT, TAG, MEMO\r\n2026-01-01 00:00:00 +0000,1,A,')).toBe('income');
    expect(sniffKind('{"schemaVersion":1}')).toBeNull();
    expect(sniffKind('')).toBeNull();
  });

  it('counts data lines without the header and blank lines', () => {
    expect(dataLineCount('DATE, COST, TAG, MEMO\n\na\nb\n')).toBe(2);
    expect(dataLineCount('')).toBe(0);
  });

  it('keeps one file per kind (a newer pick replaces), drops repeats, orders expenses first', () => {
    const e1 = picked('e.csv', expenses);
    const i1 = picked('i.csv', incomes);
    const other = picked('notes.txt', 'hello');
    let list = addPicked([], [i1, e1]);
    expect(list.map((f) => f.name)).toEqual(['e.csv', 'i.csv']);
    list = addPicked(list, [e1]);
    expect(list).toHaveLength(2);
    const e2 = picked('e2.csv', `${expenses}\n`);
    list = addPicked(list, [e2, other]);
    expect(list.map((f) => f.name)).toEqual(['e2.csv', 'i.csv', 'notes.txt']);
  });
});

describe('time zones', () => {
  it('formats offsets', () => {
    expect(formatOffset(0)).toBe('UTC');
    expect(formatOffset(330)).toBe('UTC+05:30');
    expect(formatOffset(-180)).toBe('UTC\u221203:00');
    expect(formatOffset(345)).toBe('UTC+05:45');
  });

  it('reads a zone offset at an instant, DST included', () => {
    expect(zoneOffsetMinutes('Asia/Kolkata', Date.UTC(2026, 0, 1))).toBe(330);
    expect(zoneOffsetMinutes('UTC', Date.UTC(2026, 0, 1))).toBe(0);
    expect(zoneOffsetMinutes('Europe/London', Date.UTC(2026, 6, 1))).toBe(60);
    expect(zoneOffsetMinutes('America/New_York', Date.UTC(2026, 0, 1))).toBe(-300);
    expect(zoneOffsetMinutes('Not/AZone', 0)).toBeNull();
  });

  it('filters by every word, treating / and _ as spaces', () => {
    const zones = ['America/New_York', 'Asia/Kolkata', 'Europe/London', 'America/Los_Angeles'];
    expect(filterZones(zones, 'kol')).toEqual(['Asia/Kolkata']);
    expect(filterZones(zones, 'new york')).toEqual(['America/New_York']);
    expect(filterZones(zones, 'america/los')).toEqual(['America/Los_Angeles']);
    expect(filterZones(zones, '  ')).toEqual(zones);
  });

  it('suggests zones with an offset, preferred first, never Etc/ ids', () => {
    const zones = ['Asia/Colombo', 'Asia/Kolkata', 'Etc/GMT-5', 'Europe/London'];
    const at = Date.UTC(2026, 0, 15);
    expect(zonesWithOffset(zones, 330, at, ['Asia/Kolkata'])).toEqual(['Asia/Kolkata', 'Asia/Colombo']);
    expect(zonesWithOffset(zones, 300, at)).toEqual([]);
    expect(zonesWithOffset(zones, 0, at)).toEqual(['Europe/London']);
    expect(zonesWithOffset([], 0, at)).toEqual(['UTC']);
  });
});

describe('money and dates', () => {
  it('parses amount fields: positive, at most two places, commas and ₹ allowed', () => {
    expect(parseRupees('499')).toBe(49900);
    expect(parseRupees('1,250.4')).toBe(125040);
    expect(parseRupees('₹ 90')).toBe(9000);
    expect(parseRupees('0.01')).toBe(1);
    expect(parseRupees('0')).toBeNull();
    expect(parseRupees('1.234')).toBeNull();
    expect(parseRupees('-5')).toBeNull();
    expect(parseRupees('')).toBeNull();
    expect(parseRupees('.')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
  });

  it('round-trips amount text', () => {
    expect(rupeesText(49900)).toBe('499');
    expect(rupeesText(4158)).toBe('41.58');
    expect(rupeesText(125005)).toBe('1250.05');
    expect(moneyExact(125005, '₹')).toBe('₹1,250.05');
    expect(moneyExact(10000000, '₹')).toBe('₹1,00,000');
  });

  it('finds the end of a month', () => {
    expect(monthEnd('2026-02-01' as LocalDate)).toBe('2026-02-28');
    expect(monthEnd('2024-02-10' as LocalDate)).toBe('2024-02-29');
    expect(monthEnd('2026-12-01' as LocalDate)).toBe('2026-12-31');
  });

  it('labels months and spans', () => {
    expect(monthLabel('2026-03-01' as LocalDate)).toBe('Mar 2026');
    expect(seriesSpanText({ startDate: '2026-01-01' as LocalDate })).toBe('Since Jan 2026');
    expect(seriesSpanText({ startDate: '2025-10-01' as LocalDate, endDate: '2026-02-28' as LocalDate })).toBe(
      'Oct 2025 – Feb 2026',
    );
  });

  it('matches within ±₹1 (decisions #9), fractions of a paisa included', () => {
    expect(withinTolerance(10_000, 10_100)).toBe(true);
    expect(withinTolerance(10_000.4, 9_900)).toBe(false);
    expect(withinTolerance(9_900.0000001, 10_000)).toBe(true);
    expect(withinTolerance(10_000, 10_101)).toBe(false);
  });
});

describe('the fixture pair', () => {
  const review = plan([expenses, incomes]);

  it('monthly rows are newest first and every one matches the file', () => {
    const rows = monthRows(review);
    expect(rows.map((r) => r.month)).toEqual([
      '2026-04-01', '2026-03-01', '2026-02-01', '2026-01-01', '2025-12-01', '2025-11-01',
    ]);
    for (const r of rows) {
      expect(r.incomeOk).toBe(true);
      expect(r.spendingOk).toBe(true);
    }
  });

  it('a yearly spread item rescales to quarterly and back, and monthly totals still match', () => {
    const spread = review.series.find((s) => s.spread && s.memo === 'Streaming');
    if (!spread) throw new Error('no spread series');
    expect(spread.frequency).toBe('yearly');
    expect(spread.amountMinor).toBe(49900);
    const r = editImportSeries(review, spread.id, { frequency: 'quarterly' });
    if (!r.ok) throw new Error('edit failed');
    const q = r.value.series.find((s) => s.id === spread.id);
    expect(q?.amountMinor).toBe(rescaleAmount(spread.monthlyAmountMinor, 'monthly', 'quarterly'));
    expect(monthRows(r.value).every((m) => m.spendingOk && m.incomeOk)).toBe(true);
  });

  it('active series come first; counts for the confirm button', () => {
    const { active, ended } = splitByActive(review.series);
    expect(active.length).toBe(review.counts.activeSeries);
    expect(active.length + ended.length).toBe(review.series.length);
    expect(review.series.slice(0, active.length).every((s) => s.active)).toBe(true);
    const c = commitCounts(review);
    expect(c.entries).toBe(review.counts.entries);
    expect(c.newTags).toBe(review.tags.length);
  });

  it('warns about nothing serious in the right zone, but flags entries to check', () => {
    const ids = reviewWarnings(review).map((w) => w.id);
    expect(ids).not.toContain('timezone');
    expect(ids).not.toContain('skipped');
    expect(ids).toContain('flagged');
  });

  it('in the wrong zone, the zone warning comes first and names the offset', () => {
    const w = reviewWarnings(plan([expenses, incomes], 'America/New_York'));
    expect(w[0]).toMatchObject({ id: 'timezone', offsetMinutes: 330 });
  });

  it('every series ended: warned when the newest repeating rows are older than the files', () => {
    const late = `${expenses.trimEnd()}\n2026-05-03 10:00:00 +0000,50,Food ,Late snack\n`;
    const r = planNudgetImport([late], { tz: 'Asia/Kolkata', existingTags: [], today: '2026-05-20' as LocalDate });
    expect(reviewWarnings(r).find((w) => w.id === 'ended')).toMatchObject({
      newestSeriesMonth: '2026-04-01',
      referenceMonth: '2026-05-01',
    });
  });
});

describe('skipped lines', () => {
  const withBad = `${expenses.trimEnd()}\n2026-03-05 10:00:00 +0000,-120.50,Fun ,Refund\n2026-03-06 10:00:00 +0000,abc,Fun ,x\nnot a row at all\n`;
  const review = plan([withBad, incomes]);

  it('are warned about, with negative amounts counted and listed first', () => {
    const w = reviewWarnings(review).find((x) => x.id === 'skipped');
    expect(w).toMatchObject({ id: 'skipped', count: 2, negative: 1 });
    const list = skippedIssues(review.issues);
    expect(list[0]?.code).toBe('negativeAmount');
    expect(issueAmount(list[0] as ImportIssue)).toBe('-120.50');
  });

  it('a file that is not an export is reported as ignored', () => {
    const r = plan([expenses, 'hello, world']);
    expect(reviewWarnings(r).find((x) => x.id === 'ignored')).toEqual({ id: 'ignored', files: [1] });
  });

  it('no rows at all is the first warning', () => {
    expect(reviewWarnings(plan(['hello']))[0]).toEqual({ id: 'nothing' });
  });
});

describe('emoji field', () => {
  it('keeps one grapheme, joined emoji and flags whole', () => {
    expect(firstGrapheme('🍕x')).toBe('🍕');
    expect(firstGrapheme('👨‍👩‍👧 family')).toBe('👨‍👩‍👧');
    expect(firstGrapheme('🇮🇳')).toBe('🇮🇳');
    expect(firstGrapheme('  ')).toBe('');
  });

  it('typing after the current emoji replaces it', () => {
    expect(emojiFromInput('🍔🍕', '🍔')).toBe('🍕');
    expect(emojiFromInput('🍕', '🍔')).toBe('🍕');
    expect(emojiFromInput('', '🍔')).toBe('');
  });
});

describe('zone names', () => {
  it('maps a legacy alias to the name the list uses', () => {
    const list = ['Asia/Kolkata', 'Europe/London'];
    expect(canonicalZone('Asia/Calcutta', list)).toBe('Asia/Kolkata');
    expect(canonicalZone('Europe/London', list)).toBe('Europe/London');
    expect(canonicalZone('Nowhere/Else', list)).toBe('Nowhere/Else');
    expect(canonicalZone('Asia/Calcutta', [])).toBe('Asia/Calcutta');
  });
});

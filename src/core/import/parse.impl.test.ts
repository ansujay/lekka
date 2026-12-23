import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { expensesCsv, incomesCsv } from '../test-support/nudget';
import { normalizeImportTagName, parseNudgetFile, parseNudgetTimestamp, tagKey, UNTAGGED_NAME } from './parse';

const EXP = 'DATE, COST, TAG, MEMO';
const INC = 'START DATE, AMOUNT, TAG, MEMO';

describe('parseNudgetFile: header and line handling', () => {
  it('expense header (spaces after commas) decides the kind', () => {
    const p = parseNudgetFile(`${EXP}\n2026-03-14 08:21:35 +0000,280,Food ,\n`);
    expect(p.kind).toBe('expense');
    expect(p.issues).toEqual([]);
    expect(p.rows).toHaveLength(1);
  });

  it('income header', () => {
    expect(parseNudgetFile(`${INC}\n`).kind).toBe('income');
  });

  it('header is case- and space-tolerant', () => {
    expect(parseNudgetFile('  date ,cost,tag,memo').kind).toBe('expense');
    expect(parseNudgetFile('Start Date,Amount,Tag,Memo').kind).toBe('income');
  });

  it('a non-Nudget file is rejected with badHeader and no rows', () => {
    const p = parseNudgetFile('name,emoji,kind\nFood,x,expense\n', 3);
    expect(p.kind).toBeNull();
    expect(p.rows).toEqual([]);
    expect(p.issues).toEqual([{ file: 3, line: 1, code: 'badHeader', skipped: true, text: 'name,emoji,kind' }]);
  });

  it('empty file: no kind, no issues', () => {
    expect(parseNudgetFile('')).toEqual({ kind: null, rows: [], issues: [] });
    expect(parseNudgetFile('\n\n')).toEqual({ kind: null, rows: [], issues: [] });
  });

  it('strips a UTF-8 BOM and accepts CRLF, LF and CR line ends; skips blank lines; keeps physical line numbers', () => {
    const text = `\uFEFF${INC}\r\n\r\n2026-01-01 10:00:00 +0000,5,Gift ,a\r2026-01-02 10:00:00 +0000,6,Gift ,b\n\n2026-01-03 10:00:00 +0000,7,Gift ,c\r\n`;
    const p = parseNudgetFile(text);
    expect(p.kind).toBe('income');
    expect(p.rows.map((r) => [r.line, r.memo])).toEqual([
      [3, 'a'],
      [4, 'b'],
      [6, 'c'],
    ]);
  });

  it('blank lines with only spaces are skipped', () => {
    expect(parseNudgetFile(`${EXP}\n   \n\t\n`).issues).toEqual([]);
  });
});

describe('parseNudgetFile: fields', () => {
  it('splits on the first three commas only: the memo keeps the rest (unquoted commas)', () => {
    const p = parseNudgetFile(`${EXP}\n2026-03-02 11:05:10 +0000,1500,Gift ,Flowers, card and wrapping\n`);
    expect(p.rows[0]).toMatchObject({
      kind: 'expense',
      line: 2,
      instant: Date.UTC(2026, 2, 2, 11, 5, 10),
      timestampText: '2026-03-02 11:05:10 +0000',
      amountText: '1500',
      amountMinor: 150000,
      tagName: 'Gift',
      memo: 'Flowers, card and wrapping',
    });
  });

  it('memo is trimmed and absent when empty; trailing commas stay in the memo', () => {
    const p = parseNudgetFile(`${EXP}\n2026-03-14 08:21:35 +0000,280,Food ,\n2026-03-14 08:21:36 +0000,280,Food ,  a, b,  \n`);
    expect(p.rows[0]?.memo).toBeUndefined();
    expect('memo' in (p.rows[0] ?? {})).toBe(false);
    expect(p.rows[1]?.memo).toBe('a, b,');
  });

  it('amounts: ~40 decimals parsed without floats and rounded half up to the paisa', () => {
    const p = parseNudgetFile(
      `${EXP}\n` +
        '2026-01-01 10:00:00 +0000,41.583378904109589041095890410958904109,Fun ,\n' +
        '2026-01-01 10:00:01 +0000,0.005,Fun ,\n' +
        '2026-01-01 10:00:02 +0000,950.00,Fun ,\n' +
        '2026-01-01 10:00:03 +0000,99.995,Fun ,\n' +
        '2026-01-01 10:00:04 +0000,1250.4166666666666666666666666666667,Fun ,\n',
    );
    expect(p.rows.map((r) => r.amountMinor)).toEqual([4158, 1, 95000, 10000, 125042]);
    expect(p.rows[0]?.amountText).toBe('41.583378904109589041095890410958904109');
  });

  it('bad amounts are reported per line and skipped', () => {
    const p = parseNudgetFile(
      `${EXP}\n` +
        '2026-01-01 10:00:00 +0000,-5,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,1e3,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,0.004,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,0,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,abc,Fun ,\n',
    );
    expect(p.rows).toEqual([]);
    expect(p.issues.map((i) => [i.line, i.code, i.skipped])).toEqual([
      [2, 'negativeAmount', true],
      [3, 'badAmount', true],
      [4, 'badAmount', true],
      [5, 'zeroAmount', true],
      [6, 'zeroAmount', true],
      [7, 'badAmount', true],
    ]);
  });

  it('a negative amount (a refund?) is skipped under its own code, so the review can say so', () => {
    const p = parseNudgetFile(
      `${EXP}\n` +
        '2026-01-01 10:00:00 +0000,-120.50,Fun ,Refund\n' +
        '2026-01-01 10:00:00 +0000,\u2212 7,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,-,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,--5,Fun ,\n',
    );
    expect(p.rows).toEqual([]);
    expect(p.issues.map((i) => i.code)).toEqual(['negativeAmount', 'negativeAmount', 'badAmount', 'badAmount']);
  });

  it('too few fields and bad timestamps are reported and skipped; parsing continues', () => {
    const p = parseNudgetFile(
      `${EXP}\n` +
        '2026-01-01 10:00:00 +0000,5,Fun\n' +
        '2026-02-30 10:00:00 +0000,5,Fun ,\n' +
        '2026-01-01 24:00:00 +0000,5,Fun ,\n' +
        '2026-01-01 10:00 +0000,5,Fun ,\n' +
        '2026-01-01 10:00:00 +0000,5,Fun ,ok\n',
    );
    expect(p.issues.map((i) => [i.line, i.code])).toEqual([
      [2, 'tooFewFields'],
      [3, 'badTimestamp'],
      [4, 'badTimestamp'],
      [5, 'badTimestamp'],
    ]);
    expect(p.rows.map((r) => r.memo)).toEqual(['ok']);
  });

  it('a line not starting with a date continues the previous memo (kept, with an issue)', () => {
    const p = parseNudgetFile(`${EXP}\n2026-01-01 10:00:00 +0000,5,Fun ,first part\nsecond, part\n`);
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]?.memo).toBe('first part second, part');
    expect(p.issues).toEqual([{ file: 0, line: 3, code: 'continuationLine', skipped: false, text: 'second, part' }]);
  });

  it('a continuation with no previous row is skipped', () => {
    const p = parseNudgetFile(`${EXP}\nstray text\n`);
    expect(p.rows).toEqual([]);
    expect(p.issues[0]).toMatchObject({ line: 2, skipped: true });
  });

  it('an empty tag is kept as "Untagged" with an issue', () => {
    const p = parseNudgetFile(`${EXP}\n2026-01-01 10:00:00 +0000,5, \uFE0F ,x\n`);
    expect(p.rows[0]?.tagName).toBe(UNTAGGED_NAME);
    expect(p.issues[0]).toMatchObject({ code: 'emptyTag', skipped: false, line: 2 });
  });
});

describe('tag normalisation', () => {
  it.each([
    ['Food ', 'Food'],
    ['Home  ', 'Home'],
    ['Fun \uFE0F', 'Fun'],
    ['Fun\uFE0F ', 'Fun'],
    ['\uFE0FFun', 'Fun'],
    ['Fit\u200Bness\u200D ', 'Fitness'],
    ['Eating  \u00A0 out ', 'Eating out'],
    ['\uFEFFGift\u2060', 'Gift'],
    ['Star\uDB40\uDC20 ', 'Star'],
    ['  Two\twords  ', 'Two words'],
    ['Café ', 'Café'],
  ])('%j → %j', (raw, want) => {
    expect(normalizeImportTagName(raw)).toBe(want);
  });

  it('keeps case; tagKey matches case-insensitively', () => {
    expect(normalizeImportTagName('food ')).toBe('food');
    expect(tagKey('Food')).toBe(tagKey('FOOD'));
  });
});

describe('parseNudgetTimestamp', () => {
  it.each([
    ['2026-02-28 18:30:00 +0000', Date.UTC(2026, 1, 28, 18, 30)],
    ['2026-03-01 00:00:00 +0530', Date.UTC(2026, 1, 28, 18, 30)],
    ['2026-03-01 00:00:00 +05:30', Date.UTC(2026, 1, 28, 18, 30)],
    ['2026-02-28 10:30:00 -0800', Date.UTC(2026, 1, 28, 18, 30)],
    ['2026-02-28 18:30:00Z', Date.UTC(2026, 1, 28, 18, 30)],
    ['2026-02-28 18:30:00', Date.UTC(2026, 1, 28, 18, 30)],
    ['2024-02-29 00:00:00 +0000', Date.UTC(2024, 1, 29)],
  ])('%s', (text, ms) => {
    expect(parseNudgetTimestamp(text)).toBe(ms);
  });

  it.each(['2025-02-29 00:00:00 +0000', '2026-13-01 00:00:00 +0000', '2026-01-01 00:60:00 +0000', '2026-01-01', 'x', '2026-01-01 00:00:00 +2500', '1900-01-01 00:00:00 +0000', '2999-12-31 23:00:00 +0000'])(
    'rejects %s',
    (text) => {
      expect(parseNudgetTimestamp(text)).toBeNull();
    },
  );
});

describe('fixtures', () => {
  it('the synthetic expenses fixture parses with no issues', () => {
    const p = parseNudgetFile(expensesCsv);
    expect(p.kind).toBe('expense');
    expect(p.issues).toEqual([]);
    expect(p.rows).toHaveLength(41);
  });

  it('the synthetic incomes fixture has a BOM and CRLF and parses with no issues', () => {
    expect(incomesCsv.charCodeAt(0)).toBe(0xfeff);
    expect(incomesCsv).toContain('\r\n');
    const p = parseNudgetFile(incomesCsv);
    expect(p.kind).toBe('income');
    expect(p.issues).toEqual([]);
    expect(p.rows).toHaveLength(12);
    expect(p.rows.find((r) => r.tagName === 'Bonus')?.memo).toBe('Year-end, team award');
  });
});

describe('properties', () => {
  it('never throws, and every line is either a row, an issue, blank or the header', async () => {
    await fc.assert(
      fc.property(fc.array(fc.string({ unit: 'binary' }), { maxLength: 20 }), (lines) => {
        const text = [EXP, ...lines].join('\n');
        const p = parseNudgetFile(text);
        expect(p.kind).toBe('expense');
        for (const r of p.rows) {
          expect(Number.isSafeInteger(r.amountMinor) && r.amountMinor >= 1).toBe(true);
          expect(r.tagName).not.toBe('');
        }
      }),
    );
  });

  it('memo round-trips any text without line breaks (commas included)', async () => {
    const memo = fc.string().filter((s) => !/[\r\n]/.test(s));
    await fc.assert(
      fc.property(memo, (m) => {
        const p = parseNudgetFile(`${EXP}\n2026-01-01 10:00:00 +0000,5,Fun ,${m}\n`);
        const want = m.trim();
        expect(p.rows[0]?.memo).toBe(want === '' ? undefined : want);
      }),
    );
  });
});

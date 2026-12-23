// Independent spec tests for csv.ts (docs/core-api.md §13.4, §16.7; BRIEF §10).
import { describe, expect, it } from 'vitest';
import { csvField, csvFileNames, tagsCsv, transactionsCsv } from './csv';
import { buildIndex } from './index-data';
import { d, fixtureA, mkDataset, mkEntry, mkSeries, mkTag } from './__spec__/fixtures';

const lines = (...xs: string[]): string => xs.map((x) => `${x}\r\n`).join('');

describe('csvField quoting (RFC 4180)', () => {
  it.each([
    ['Lunch', 'Lunch'],
    ['Flowers, card', '"Flowers, card"'],
    ['He said "hi"', '"He said ""hi"""'],
    ['two\nlines', '"two\nlines"'],
    ['cr\rhere', '"cr\rhere"'],
    ['crlf\r\nhere', '"crlf\r\nhere"'],
    [' leading space', '" leading space"'],
    ['trailing space ', '"trailing space "'],
    ['inner space', 'inner space'],
    ['', ''],
    ['\u{1F354}', '\u{1F354}'],
    ['\u2708\uFE0F Travel', '\u2708\uFE0F Travel'],
    ['a"b', '"a""b"'],
    ['"', '""""'],
    ['280.00', '280.00'],
  ])('csvField(%j) = %j', (v, want) => {
    expect(csvField(v)).toBe(want);
  });
});

describe('transactionsCsv', () => {
  it('Fixture A at 2026-12-23: header + 17 rows, exact text (§16.7)', () => {
    const text = transactionsCsv(buildIndex(fixtureA()), d('2026-12-23'));
    expect(text).toBe(lines(
      'date,kind,amount,tag,memo,repeating,frequency',
      '2026-10-01,income,60000.00,Salary,,true,monthly',
      '2026-10-05,expense,20000.00,Home,Rent,true,monthly',
      '2026-10-12,expense,280.00,Food,,false,',
      '2026-11-01,income,60000.00,Salary,,true,monthly',
      '2026-11-03,expense,1500.00,Food,,false,',
      '2026-11-05,expense,20000.00,Home,Rent,true,monthly',
      '2026-11-15,expense,499.00,Fun,Streaming,true,yearly',
      '2026-11-20,expense,800.00,Fun,,false,',
      '2026-12-01,income,60000.00,Salary,,true,monthly',
      '2026-12-02,expense,450.00,Food,Lunch,false,',
      '2026-12-05,expense,20000.00,Home,Rent,true,monthly',
      '2026-12-07,expense,100.00,Food,,true,weekly',
      '2026-12-10,income,5000.00,Salary,Bonus,false,',
      '2026-12-14,expense,100.00,Food,,true,weekly',
      '2026-12-21,expense,100.00,Food,,true,weekly',
      '2026-12-23,expense,320.00,Food,,false,',
      '2026-12-30,expense,1200.00,Fun,,false,', // future-dated one-off: included
    ));
    expect(text.startsWith('\uFEFF')).toBe(false);
  });

  it('occurrences after today are left out; one-offs at any date are kept', () => {
    const text = transactionsCsv(buildIndex(fixtureA()), d('2026-11-30'));
    expect(text).not.toContain('2026-12-01,income');
    expect(text).not.toContain('2026-12-05,expense,20000.00');
    expect(text).toContain('2026-12-30,expense,1200.00,Fun,,false,');
    expect(text).toContain('2026-11-15,expense,499.00,Fun,Streaming,true,yearly');
    // 7 one-offs + S1 ×2 + S2 ×2 + S3 ×1
    expect(text.split('\r\n').filter((l) => l !== '')).toHaveLength(1 + 12);
  });

  it('within a date: one-offs by createdAt then id, then occurrences by series id', () => {
    const t = mkTag('t', 'T', 'expense', 0);
    const ix = buildIndex(mkDataset([t], [
      mkEntry('e2', 'expense', 't', 200, '2026-12-01', { createdAt: 5 }),
      mkEntry('e0', 'expense', 't', 300, '2026-12-01', { createdAt: 9 }),
      mkEntry('e1', 'expense', 't', 100, '2026-12-01', { createdAt: 5 }),
    ], [
      mkSeries('sB', 'expense', 't', 400, 'monthly', '2026-12-01'),
      mkSeries('sA', 'expense', 't', 500, 'monthly', '2026-12-01'),
    ]));
    expect(transactionsCsv(ix, d('2026-12-01'))).toBe(lines(
      'date,kind,amount,tag,memo,repeating,frequency',
      '2026-12-01,expense,1.00,T,,false,',
      '2026-12-01,expense,2.00,T,,false,',
      '2026-12-01,expense,3.00,T,,false,',
      '2026-12-01,expense,5.00,T,,true,monthly',
      '2026-12-01,expense,4.00,T,,true,monthly',
    ));
  });

  it('amount formatting: two decimals, no grouping, no symbol', () => {
    const t = mkTag('t', 'T', 'expense', 0);
    const amounts = [1, 5, 10, 99, 100, 123456789, 100000000];
    const ix = buildIndex(mkDataset([t], amounts.map((a, i) =>
      mkEntry(`e${i}`, 'expense', 't', a, `2026-12-0${i + 1}`))));
    const col = transactionsCsv(ix, d('2026-12-31')).split('\r\n').slice(1, -1).map((l) => l.split(',')[2]);
    expect(col).toEqual(['0.01', '0.05', '0.10', '0.99', '1.00', '1234567.89', '1000000.00']);
  });

  it('quotes memos and tag names, keeps newlines, and defuses formulas', () => {
    const ix = buildIndex(mkDataset([
      mkTag('a', 'Eating, out', 'expense', 0),
      mkTag('b', '=Evil', 'expense', 1),
      mkTag('c', 'Plain', 'expense', 2),
    ], [
      mkEntry('e1', 'expense', 'a', 100, '2026-12-01', { memo: 'Flowers, card', createdAt: 1 }),
      mkEntry('e2', 'expense', 'b', 100, '2026-12-02', { memo: 'He said "hi"', createdAt: 1 }),
      mkEntry('e3', 'expense', 'c', 100, '2026-12-03', { memo: 'line one\nline two', createdAt: 1 }),
      mkEntry('e4', 'expense', 'c', 100, '2026-12-04', { memo: '=SUM(A1)', createdAt: 1 }),
      mkEntry('e5', 'expense', 'c', 100, '2026-12-05', { memo: '+91 phone', createdAt: 1 }),
      mkEntry('e6', 'expense', 'c', 100, '2026-12-06', { memo: '-5 refund', createdAt: 1 }),
      mkEntry('e7', 'expense', 'c', 100, '2026-12-07', { memo: '@home', createdAt: 1 }),
      mkEntry('e8', 'expense', 'c', 100, '2026-12-08', { memo: '=A1,B1', createdAt: 1 }),
      mkEntry('e9', 'expense', 'c', 100, '2026-12-09', { memo: 'a = b', createdAt: 1 }),
    ]));
    expect(transactionsCsv(ix, d('2026-12-31'))).toBe(lines(
      'date,kind,amount,tag,memo,repeating,frequency',
      '2026-12-01,expense,1.00,"Eating, out","Flowers, card",false,',
      '2026-12-02,expense,1.00,\'=Evil,"He said ""hi""",false,',
      '2026-12-03,expense,1.00,Plain,"line one\nline two",false,',
      '2026-12-04,expense,1.00,Plain,\'=SUM(A1),false,',
      '2026-12-05,expense,1.00,Plain,\'+91 phone,false,',
      '2026-12-06,expense,1.00,Plain,\'-5 refund,false,',
      '2026-12-07,expense,1.00,Plain,\'@home,false,',
      '2026-12-08,expense,1.00,Plain,"\'=A1,B1",false,',
      '2026-12-09,expense,1.00,Plain,a = b,false,',
    ));
  });

  it('what counts: deleted records out; archived and soft-deleted tags keep their names', () => {
    const ix = buildIndex(mkDataset([
      mkTag('arch', 'Archived', 'expense', 0, { archivedAt: 1 }),
      mkTag('dead', 'Dead', 'expense', 1, { deletedAt: 1 }),
    ], [
      mkEntry('e1', 'expense', 'arch', 100, '2026-12-01'),
      mkEntry('e2', 'expense', 'dead', 200, '2026-12-02'),
      mkEntry('e3', 'expense', 'arch', 300, '2026-12-03', { deletedAt: 9, updatedAt: 9 }),
    ], [
      mkSeries('s1', 'expense', 'arch', 400, 'monthly', '2026-12-04', { deletedAt: 9, updatedAt: 9 }),
      mkSeries('s2', 'expense', 'arch', 500, 'monthly', '2026-12-05', { endDate: '2026-12-01' }),
    ]));
    expect(transactionsCsv(ix, d('2026-12-31'))).toBe(lines(
      'date,kind,amount,tag,memo,repeating,frequency',
      '2026-12-01,expense,1.00,Archived,,false,',
      '2026-12-02,expense,2.00,Dead,,false,',
    ));
  });

  it('empty dataset: header only', () => {
    expect(transactionsCsv(buildIndex(mkDataset([])), d('2026-12-23'))).toBe('date,kind,amount,tag,memo,repeating,frequency\r\n');
  });
});

describe('tagsCsv', () => {
  it('live tags: expense first then income, each in tag order; deleted excluded', () => {
    const a = fixtureA();
    const ix = buildIndex(mkDataset([
      ...a.tags,
      mkTag('arch', 'Old', 'expense', 1, { archivedAt: 3 }), // order 1 ties with home; id 'arch' < 'home'
      mkTag('dead', 'Gone', 'expense', 9, { deletedAt: 3 }),
      mkTag('bonus', '=Bonus, big', 'income', 1),
    ], a.entries, a.series));
    expect(tagsCsv(ix)).toBe(lines(
      'name,emoji,kind,order,archived',
      'Food,\u{1F354},expense,0,false',
      'Old,,expense,1,true',
      'Home,\u{1F3E0},expense,1,false',
      'Fun,\u{1F3AC},expense,2,false',
      'Salary,\u{1F4BC},income,0,false',
      '"\'=Bonus, big",,income,1,false',
    ));
  });
  it('negative order is written as stored', () => {
    const ix = buildIndex(mkDataset([mkTag('x', 'X', 'expense', -2, { emoji: '\u2708\uFE0F' })]));
    expect(tagsCsv(ix)).toBe(lines('name,emoji,kind,order,archived', 'X,\u2708\uFE0F,expense,-2,false'));
  });
});

describe('csvFileNames', () => {
  it('uses the local date', () => {
    expect(csvFileNames(d('2026-12-23'))).toEqual({
      transactions: 'lekka-transactions-2026-12-23.csv',
      tags: 'lekka-tags-2026-12-23.csv',
    });
  });
});

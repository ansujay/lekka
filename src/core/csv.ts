// CSV export (docs/core-api.md §13.4).
import { tagOf } from './index-data';
import type { DatasetIndex } from './index-data';
import { occurrencesBetween } from './recurrence';
import { compareTags } from './tags';
import type { EpochMs, Frequency, Kind, LocalDate, Paise } from './types';

const EOL = '\r\n';
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]|^ | $/;

/**
 * RFC 4180 field. Text that a spreadsheet would run as a formula (starting
 * with = + - @ tab or CR) is prefixed with `'` first; then the field is quoted
 * when it contains , " CR or LF, or starts or ends with a space. Numeric
 * columns are written without this function.
 */
export function csvField(value: string): string {
  const v = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function rupees(p: Paise): string {
  const whole = Math.floor(p / 100);
  const rem = p - whole * 100;
  return `${whole}.${rem < 10 ? '0' : ''}${rem}`;
}

interface CsvRow {
  readonly date: LocalDate;
  readonly group: 0 | 1; // 0 one-off, 1 occurrence
  readonly createdAt: EpochMs;
  readonly id: string;
  readonly kind: Kind;
  readonly amount: Paise;
  readonly tagId: string;
  readonly memo: string | undefined;
  readonly frequency: Frequency | undefined;
}

function compareRows(a: CsvRow, b: CsvRow): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.group !== b.group) return a.group - b.group;
  if (a.group === 0 && a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** transactions.csv as text (no BOM). */
export function transactionsCsv(ix: DatasetIndex, today: LocalDate): string {
  const rows: CsvRow[] = [];
  for (const e of ix.entries) {
    rows.push({
      date: e.date,
      group: 0,
      createdAt: e.createdAt,
      id: e.id,
      kind: e.kind,
      amount: e.amountMinor,
      tagId: e.tagId,
      memo: e.memo,
      frequency: undefined,
    });
  }
  for (const s of ix.series) {
    if (s.startDate > today) continue;
    for (const date of occurrencesBetween(s, s.startDate, today)) {
      rows.push({
        date,
        group: 1,
        createdAt: 0,
        id: s.id,
        kind: s.kind,
        amount: s.amountMinor,
        tagId: s.tagId,
        memo: s.memo,
        frequency: s.frequency,
      });
    }
  }
  rows.sort(compareRows);
  let out = `date,kind,amount,tag,memo,repeating,frequency${EOL}`;
  for (const r of rows) {
    out +=
      [
        r.date,
        r.kind,
        rupees(r.amount),
        csvField(tagOf(ix, r.tagId, r.kind).name),
        csvField(r.memo ?? ''),
        r.group === 1 ? 'true' : 'false',
        r.frequency ?? '',
      ].join(',') + EOL;
  }
  return out;
}

/** tags.csv as text (no BOM). */
export function tagsCsv(ix: DatasetIndex): string {
  const live = ix.dataset.tags.filter((t) => t.deletedAt === undefined);
  const ordered = [
    ...live.filter((t) => t.kind === 'expense').sort(compareTags),
    ...live.filter((t) => t.kind === 'income').sort(compareTags),
  ];
  let out = `name,emoji,kind,order,archived${EOL}`;
  for (const t of ordered) {
    out +=
      [csvField(t.name), csvField(t.emoji ?? ''), t.kind, String(t.order), t.archivedAt !== undefined ? 'true' : 'false'].join(
        ',',
      ) + EOL;
  }
  return out;
}

export function csvFileNames(today: LocalDate): { transactions: string; tags: string } {
  return { transactions: `lekka-transactions-${today}.csv`, tags: `lekka-tags-${today}.csv` };
}

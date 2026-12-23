// Parser for the two files Nudget exports (BRIEF §9.1, docs/core-api.md §14.1).
// Never throws on bad data: every problem becomes an ImportIssue.
import { daysInMonth } from '../dates';
import { parseDecimalToPaise } from '../money';
import { normalizeTagName } from '../tags';
import type { EpochMs, Kind, Paise } from '../types';

export type ImportIssueCode =
  | 'badHeader' //        first non-blank line is not a Nudget header; the file is ignored
  | 'duplicateFile' //    a second file of a kind already given; the file is ignored
  | 'tooFewFields' //     a row with fewer than four fields; skipped
  | 'badTimestamp' //     not `YYYY-MM-DD HH:MM:SS ±HHMM`, or not a real date/time; skipped
  | 'badAmount' //        not a decimal; skipped
  | 'negativeAmount' //   a negative decimal (a refund?); skipped: Lekka amounts are positive
  | 'zeroAmount' //       rounds to 0 paise; skipped
  | 'emptyTag' //         tag is empty after normalisation; KEPT under the tag "Untagged"
  | 'continuationLine'; // a line that does not start with a date; KEPT, appended to the previous memo

export interface ImportIssue {
  /** Index of the file in the list given to planNudgetImport (0 for parseNudgetFile). */
  readonly file: number;
  /** 1-based physical line number in that file. */
  readonly line: number;
  readonly code: ImportIssueCode;
  /** True when the line's data was not imported. */
  readonly skipped: boolean;
  /** The offending line (or a description), for display. */
  readonly text: string;
}

export interface NudgetRow {
  readonly file: number;
  /** 1-based physical line number. */
  readonly line: number;
  /** From the file header. */
  readonly kind: Kind;
  /** The timestamp as an instant (offset honoured). */
  readonly instant: EpochMs;
  readonly timestampText: string;
  /** The amount exactly as exported, trimmed. */
  readonly amountText: string;
  /** amountText rounded half up to the paisa; always >= 1. */
  readonly amountMinor: Paise;
  /** Normalised tag name (normalizeImportTagName), first-seen casing NOT yet applied. */
  readonly tagName: string;
  /** Trimmed; absent when empty. */
  readonly memo?: string;
}

export interface ParsedNudgetFile {
  readonly kind: Kind | null;
  readonly rows: readonly NudgetRow[];
  readonly issues: readonly ImportIssue[];
}

/** Name used for rows whose tag is empty after normalisation. */
export const UNTAGGED_NAME = 'Untagged';

// Invisible characters left behind when Nudget stripped the emoji:
// U+00AD soft hyphen, U+034F combining grapheme joiner, U+180E, U+200B–U+200F
// (zero-width space/joiners, LRM/RLM), U+202A–U+202E and U+2066–U+2069
// (bidi controls), U+2060–U+2064 (word joiner, invisible operators),
// U+FE00–U+FE0F (variation selectors, incl. U+FE0F), U+FEFF (BOM / ZWNBSP),
// U+E0100–U+E01EF (variation selectors supplement) and U+E0000–U+E007F (tags).
// The class deliberately lists combining marks (U+034F, U+FE00–U+FE0F) as escapes, to remove them.
// eslint-disable-next-line no-misleading-character-class
const INVISIBLE_RE = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFE00-\uFE0F\uFEFF]|\uDB40[\uDC00-\uDDEF]/g;

/**
 * Normalises an exported tag: removes invisible characters (above), then
 * trims and collapses whitespace runs (normalizeTagName). Case is kept;
 * tags are matched case-insensitively (tagKey).
 */
export function normalizeImportTagName(raw: string): string {
  return normalizeTagName(raw.replace(INVISIBLE_RE, ''));
}

/** The case-insensitive identity of a normalised tag name within a kind. */
export function tagKey(name: string): string {
  return normalizeTagName(name).toLowerCase();
}

const TS_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/;

/**
 * Parses `YYYY-MM-DD HH:MM:SS ±HHMM` (also `±HH:MM` or `Z`; no offset means
 * UTC) to an instant. Returns null for anything else or an impossible
 * date/time. Years 1901–2998 only, so the local date in any zone stays in
 * core's supported range. Uses only Date.UTC (no clock, no local time).
 */
export function parseNudgetTimestamp(text: string): EpochMs | null {
  const m = TS_RE.exec(text.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6]);
  if (y < 1901 || y > 2998 || mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return null;
  if (d > daysInMonth(y, mo)) return null;
  let offsetMin = 0;
  const off = m[7];
  if (off !== undefined && off !== 'Z') {
    const digits = off.slice(1).replace(':', '');
    const oh = Number(digits.slice(0, 2));
    const om = Number(digits.slice(2, 4));
    if (oh > 14 || om > 59) return null;
    offsetMin = (off[0] === '-' ? -1 : 1) * (oh * 60 + om);
  }
  return Date.UTC(y, mo - 1, d, h, mi, s) - offsetMin * 60_000;
}

const ROW_START_RE = /^\s*\d{4}-\d{2}-\d{2}/;

function headerKind(line: string): Kind | null {
  const first = (line.split(',')[0] ?? '').trim().toUpperCase();
  if (first === 'DATE') return 'expense';
  if (first === 'START DATE') return 'income';
  return null;
}

type MutableRow = { -readonly [K in keyof NudgetRow]: NudgetRow[K] };

/**
 * Parses one export file. Never throws.
 * - Strips a leading BOM; accepts \n, \r\n and \r; skips blank lines.
 * - The first non-blank line is the header; its first field decides the kind.
 * - Each data line is split on its first three commas only; the rest is the memo.
 */
export function parseNudgetFile(text: string, file = 0): ParsedNudgetFile {
  const issues: ImportIssue[] = [];
  const rows: MutableRow[] = [];
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = src.split(/\r\n|\n|\r/);
  let kind: Kind | null = null;
  let sawHeader = false;
  const issue = (line: number, code: ImportIssueCode, skipped: boolean, t: string): void => {
    issues.push({ file, line, code, skipped, text: t });
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] as string;
    const lineNo = i + 1;
    if (raw.trim() === '') continue;
    if (!sawHeader) {
      sawHeader = true;
      kind = headerKind(raw.replace(/^\uFEFF/, ''));
      if (kind === null) {
        issue(lineNo, 'badHeader', true, raw);
        return { kind: null, rows: [], issues };
      }
      continue;
    }
    const k = kind as Kind;

    if (!ROW_START_RE.test(raw)) {
      const prev = rows[rows.length - 1];
      if (prev) {
        const extra = raw.trim();
        prev.memo = prev.memo === undefined ? extra : `${prev.memo} ${extra}`;
        issue(lineNo, 'continuationLine', false, raw);
      } else {
        issue(lineNo, 'badTimestamp', true, raw);
      }
      continue;
    }

    const c1 = raw.indexOf(',');
    const c2 = c1 < 0 ? -1 : raw.indexOf(',', c1 + 1);
    const c3 = c2 < 0 ? -1 : raw.indexOf(',', c2 + 1);
    if (c3 < 0) {
      issue(lineNo, 'tooFewFields', true, raw);
      continue;
    }
    const timestampText = raw.slice(0, c1).trim();
    const amountText = raw.slice(c1 + 1, c2).trim();
    const rawTag = raw.slice(c2 + 1, c3);
    const memo = raw.slice(c3 + 1).trim();

    const instant = parseNudgetTimestamp(timestampText);
    if (instant === null) {
      issue(lineNo, 'badTimestamp', true, raw);
      continue;
    }
    const amountMinor = parseDecimalToPaise(amountText);
    if (amountMinor === null) {
      const negative = /^[-\u2212]/.test(amountText) && parseDecimalToPaise(amountText.slice(1).trim()) !== null;
      issue(lineNo, negative ? 'negativeAmount' : 'badAmount', true, raw);
      continue;
    }
    if (amountMinor === 0) {
      issue(lineNo, 'zeroAmount', true, raw);
      continue;
    }
    let tagName = normalizeImportTagName(rawTag);
    if (tagName === '') {
      tagName = UNTAGGED_NAME;
      issue(lineNo, 'emptyTag', false, raw);
    }
    const row: MutableRow = { file, line: lineNo, kind: k, instant, timestampText, amountText, amountMinor, tagName };
    if (memo !== '') row.memo = memo;
    rows.push(row);
  }
  return { kind, rows, issues };
}

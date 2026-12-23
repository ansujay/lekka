// Pure helpers for the Tags sheet.

const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3/u;

export function graphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  }
  return Array.from(text);
}

export type EmojiInput = { kind: 'emoji'; value: string } | { kind: 'clear' } | { kind: 'invalid' };

/**
 * What a typed or pasted value means for the emoji field. Empty clears.
 * Exactly one emoji grapheme is kept: when several are present (a new one was
 * typed after the old one) the last emoji wins. Anything without an emoji is invalid.
 */
export function pickEmoji(raw: string): EmojiInput {
  const text = raw.trim();
  if (text === '') return { kind: 'clear' };
  const found = graphemes(text).filter((g) => EMOJI_RE.test(g));
  const last = found[found.length - 1];
  return last === undefined ? { kind: 'invalid' } : { kind: 'emoji', value: last };
}

/** A copy of `list` with the item at `from` moved to `to` (both clamped). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, item as T);
  return out;
}

/** The index a row dragged `dy` pixels from `from` would drop at. */
export function dropIndex(from: number, dy: number, rowH: number, count: number): number {
  if (rowH <= 0) return from;
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowH)));
}

/** How far (in rows) row `i` shifts while row `from` is dragged over `over`. */
export function shiftFor(i: number, from: number, over: number): -1 | 0 | 1 {
  if (i === from) return 0;
  if (from < over && i > from && i <= over) return -1;
  if (from > over && i < from && i >= over) return 1;
  return 0;
}

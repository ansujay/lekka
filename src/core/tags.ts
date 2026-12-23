// Seed tags, emoji table, tag ordering and lookups (docs/core-api.md §12.1–12.2).
import type { Dataset, Kind, Tag } from './types';

const VS16 = '\uFE0F';

const SEED_EXPENSE: readonly (readonly [string, string])[] = [
  ['Food', '🍔'],
  ['Groceries', '🛒'],
  ['Home', '🏠'],
  ['Travel', `\u2708${VS16}`],
  ['Transport', '🚕'],
  ['Gift', '🎁'],
  ['Education', '🎓'],
  ['Family', '👪'],
  ['Clothes', '👕'],
  ['Entertainment', '🎬'],
  ['Utilities', '💡'],
  ['Tax', '🧾'],
  ['Insurance', `\u{1F6E1}${VS16}`],
  ['Investment', '📈'],
  ['Health', '🩺'],
  ['EMI', '🏦'],
  ['Miscellaneous', '📦'],
];

const SEED_INCOME: readonly (readonly [string, string])[] = [
  ['Salary', '💼'],
  ['Bonus', '🎉'],
  ['Gift', '🎁'],
];

const COMMON: readonly (readonly [readonly string[], string])[] = [
  [['fun', 'movies', 'movie', 'cinema'], '🎬'],
  [['rent', 'house', 'housing'], '🏠'],
  [['grocery', 'supermarket'], '🛒'],
  [['eating out', 'restaurant', 'restaurants', 'dining', 'lunch', 'dinner', 'snacks'], '🍔'],
  [['coffee', 'cafe'], '☕'],
  [['fuel', 'petrol', 'gas', 'diesel'], '⛽'],
  [['car', 'cab', 'taxi', 'commute', 'transportation'], '🚕'],
  [['shopping'], `\u{1F6CD}${VS16}`],
  [['clothing'], '👕'],
  [['medical', 'medicine', 'doctor', 'healthcare'], '🩺'],
  [['bills', 'electricity', 'utility'], '💡'],
  [['phone', 'mobile', 'internet'], '📱'],
  [['subscriptions', 'subscription'], '🔁'],
  [['kids', 'children'], '🧒'],
  [['pets', 'pet'], '🐾'],
  [['fitness', 'gym', 'sports'], `\u{1F3CB}${VS16}`],
  [['books'], '📚'],
  [['charity', 'donation', 'donations'], '🤝'],
  [['loan', 'loans'], '🏦'],
  [['interest', 'dividend', 'dividends', 'investments'], '📈'],
  [['freelance', 'business'], '💼'],
  [['refund', 'refunds'], `\u21A9${VS16}`],
  [['misc', 'other', 'others'], '📦'],
  [['gifts'], '🎁'],
  [['taxes'], '🧾'],
  [['vacation', 'holiday', 'trip', 'flights'], `\u2708${VS16}`],
];

const EMOJI_BY_NAME: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  for (const [names, emoji] of COMMON) for (const n of names) m.set(n, emoji);
  for (const [name, emoji] of [...SEED_EXPENSE, ...SEED_INCOME]) m.set(name.toLowerCase(), emoji);
  return m;
})();

/** Trim, and collapse internal whitespace runs to one space. */
export function normalizeTagName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Emoji for a common category name, case-insensitive on the trimmed name; undefined if unknown. */
export function emojiForName(name: string): string | undefined {
  return EMOJI_BY_NAME.get(normalizeTagName(name).toLowerCase());
}

/** The tags "Start fresh" creates (decisions #11), in order. */
export function seedTags(): Tag[] {
  const make = (kind: Kind, list: readonly (readonly [string, string])[]): Tag[] =>
    list.map(([name, emoji], order) => ({
      id: `seed-${kind}-${name.toLowerCase()}`,
      name,
      emoji,
      kind,
      order,
      updatedAt: 0,
    }));
  return [...make('expense', SEED_EXPENSE), ...make('income', SEED_INCOME)];
}

/** Tag order: by `order` ascending, then `id` ascending. */
export function compareTags(a: Tag, b: Tag): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Chips for the entry screen: live, not archived, of this kind, in tag order. */
export function chipTags(tags: readonly Tag[], kind: Kind): Tag[] {
  return tags
    .filter((t) => t.kind === kind && t.deletedAt === undefined && t.archivedAt === undefined)
    .sort(compareTags);
}

/** Archived (live) tags of this kind, in tag order. */
export function archivedTags(tags: readonly Tag[], kind: Kind): Tag[] {
  return tags
    .filter((t) => t.kind === kind && t.deletedAt === undefined && t.archivedAt !== undefined)
    .sort(compareTags);
}

/** A live tag of this kind whose normalised name matches case-insensitively, if any. */
export function findTagByName(tags: readonly Tag[], kind: Kind, name: string): Tag | undefined {
  const want = normalizeTagName(name).toLowerCase();
  let best: Tag | undefined;
  for (const t of tags) {
    if (t.kind !== kind || t.deletedAt !== undefined) continue;
    if (normalizeTagName(t.name).toLowerCase() !== want) continue;
    if (!best || compareTags(t, best) < 0) best = t;
  }
  return best;
}

/** True when no LIVE entry or series points to the tag. */
export function canDeleteTag(ds: Dataset, tagId: string): boolean {
  for (const e of ds.entries) if (e.tagId === tagId && e.deletedAt === undefined) return false;
  for (const s of ds.series) if (s.tagId === tagId && s.deletedAt === undefined) return false;
  return true;
}

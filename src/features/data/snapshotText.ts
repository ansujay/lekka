import type { SnapshotReason } from '../../storage/schema';
import type { SnapshotSummary } from '../../storage/snapshots';

const REASON: Record<SnapshotReason, string> = {
  daily: 'Daily',
  'pre-import': 'Before Import',
  'pre-restore': 'Before Restore',
  'pre-migration': 'Before App Update',
  'pre-delete-all': 'Before Delete All',
  'pre-remove-locations': 'Before Removing Locations',
};

const time = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' });
const weekday = { weekday: 'short', day: 'numeric', month: 'short' } as const;
const date = { day: 'numeric', month: 'short' } as const;

/** The year is shown only when it is not the current one. */
function short(d: Date, now: Date, parts: Intl.DateTimeFormatOptions): string {
  const year = d.getFullYear() === now.getFullYear() ? undefined : ('numeric' as const);
  return new Intl.DateTimeFormat('en-IN', { ...parts, year }).format(d);
}

export type SnapshotText = {
  /** The row's first line: the day, or what the snapshot was taken before. */
  readonly title: string;
  /** When it was taken, without repeating the title's day. */
  readonly when: string;
  /** Which data it holds, for "the data from …". */
  readonly from: string;
};

export function snapshotText(s: Pick<SnapshotSummary, 'kind' | 'day' | 'reason' | 'createdAt'>, now: Date): SnapshotText {
  const taken = new Date(s.createdAt);
  if (s.kind === 'daily' && s.day) {
    const [y, m, d] = s.day.split('-').map(Number);
    const title = short(new Date(y ?? 2000, (m ?? 1) - 1, d ?? 1), now, weekday);
    return { title, when: time.format(taken), from: `before your first change on ${title}` };
  }
  const title = REASON[s.reason];
  const when = `${short(taken, now, date)}, ${time.format(taken)}`;
  return { title, when, from: `${when} (${title})` };
}

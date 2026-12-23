// The period selector, D W 2W M 3M Y (docs/design.md §8.11), shared by
// History and Insights: a radio group with the full names as labels. Arrow
// keys move and select, Home and End jump to the ends, and only the selected
// segment is in the Tab order.
//
// Styling: `.segmented` / `.segmented__item` (shell.css) always. With `thumb`
// the selected segment is marked `is-on` and a `.period-seg__thumb` slides
// under it (the CSS for that lives with the caller, History today); without
// it the selected segment is marked `is-selected`, the static look.
import { useRef, type KeyboardEvent } from 'react';
import { PERIOD_TYPES, type PeriodType } from '../core/types';

export const PERIOD_SHORT: Readonly<Record<PeriodType, string>> = { D: 'D', W: 'W', '2W': '2W', M: 'M', '3M': '3M', Y: 'Y' };
export const PERIOD_LONG: Readonly<Record<PeriodType, string>> = {
  D: 'Day',
  W: 'Week',
  '2W': 'Fortnight',
  M: 'Month',
  '3M': 'Quarter',
  Y: 'Year',
};

/** The segment to move to for a key, or -1 if the key is not a navigation key. */
export function nextSegment(key: string, index: number, count: number): number {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return -1;
  }
}

export function PeriodSelector({
  value,
  onChange,
  label = 'Period',
  className = '',
  thumb = false,
}: {
  readonly value: PeriodType;
  readonly onChange: (t: PeriodType) => void;
  readonly label?: string;
  /** Extra classes for the group (layout belongs to the screen). */
  readonly className?: string;
  /** Sliding thumb (needs the `.period-seg` styles to be loaded). */
  readonly thumb?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const index = PERIOD_TYPES.indexOf(value);

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const next = nextSegment(e.key, index, PERIOD_TYPES.length);
    const t = next < 0 ? undefined : PERIOD_TYPES[next];
    if (!t) return;
    e.preventDefault();
    onChange(t);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  const group = ['segmented', thumb ? 'period-seg' : '', className].filter((c) => c !== '').join(' ');
  const selected = thumb ? ' is-on' : ' is-selected';
  return (
    <div
      ref={ref}
      className={group}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      style={thumb ? { ['--seg-i' as string]: index, ['--seg-n' as string]: PERIOD_TYPES.length } : undefined}
    >
      {thumb && <span className="period-seg__thumb" aria-hidden="true" />}
      {PERIOD_TYPES.map((t) => {
        const on = t === value;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={PERIOD_LONG[t]}
            tabIndex={on ? 0 : -1}
            className={`segmented__item${thumb ? ' period-seg__item' : ''}${on ? selected : ''}`}
            onClick={() => onChange(t)}
          >
            {PERIOD_SHORT[t]}
          </button>
        );
      })}
    </div>
  );
}

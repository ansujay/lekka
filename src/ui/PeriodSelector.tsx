// The period selector, D W 2W M 3M Y (docs/design.md §8.11), shared by
// History and Insights: a radio group with the full names as labels. Arrow
// keys move and select, Home and End jump to the ends, and only the selected
// segment is in the Tab order.
//
// Styling: `.segmented` / `.segmented__item` (shell.css) always. With `thumb`
// the selected segment is marked `is-on` and a `.period-seg__thumb` slides
// under it (the CSS for that lives with the caller, History today); without
// it the selected segment is marked `is-selected`, the static look.
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { PERIOD_TYPES, type PeriodType } from '../core/types';
import { reducedMotion } from './motion';
import { SNAPPY, springTo } from './spring';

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
  const drag = useRef<{ id: number; x0: number; from: number; x: number; t: number; v: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  /** When the last thumb drag was released (event time). */
  const draggedAt = useRef<number | null>(null);
  useEffect(() => () => stop.current?.(), []);

  // I1: the thumb can be dragged along the track; on release it springs to the
  // nearest segment, carrying the drag's speed, and that segment is chosen.
  const thumbOf = (): HTMLElement | null => ref.current?.querySelector<HTMLElement>('.period-seg__thumb') ?? null;
  const segWidth = (): number => (thumbOf()?.offsetWidth ?? 0);
  const onDown = (e: PointerEvent<HTMLButtonElement>, on: boolean): void => {
    if (!thumb || !on || (e.pointerType === 'mouse' && e.button !== 0)) return;
    stop.current?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = index * segWidth();
    drag.current = { id: e.pointerId, x0: e.clientX, from, x: from, t: e.timeStamp, v: 0 };
  };
  const onMove = (e: PointerEvent<HTMLButtonElement>): void => {
    const d = drag.current;
    const th = thumbOf();
    if (!d || d.id !== e.pointerId || !th) return;
    const max = (PERIOD_TYPES.length - 1) * segWidth();
    const x = Math.max(0, Math.min(max, d.from + e.clientX - d.x0));
    // The attribute is present with an empty value: test for its presence.
    if (ref.current?.dataset['drag'] === undefined && Math.abs(x - d.from) < 4) return;
    const dt = (e.timeStamp - d.t) / 1000;
    if (dt > 0) d.v = (x - d.x) / dt;
    d.x = x;
    d.t = e.timeStamp;
    if (ref.current) ref.current.dataset['drag'] = '';
    th.style.transform = `translateX(${x}px)`;
  };
  const onUp = (e: PointerEvent<HTMLButtonElement>): void => {
    const d = drag.current;
    drag.current = null;
    const group = ref.current;
    const th = thumbOf();
    if (!d || d.id !== e.pointerId || group?.dataset['drag'] === undefined || !th) return;
    delete group.dataset['drag'];
    // The click that ends this press goes to the segment the drag started on
    // (it holds the pointer): it must not choose that segment again.
    draggedAt.current = e.timeStamp;
    const w = segWidth();
    // Held still before letting go: the speed of the last move no longer counts.
    if (e.timeStamp - d.t > 80) d.v = 0;
    const next = w > 0 ? Math.max(0, Math.min(PERIOD_TYPES.length - 1, Math.round((d.x + d.v * 0.08) / w))) : index;
    const t = PERIOD_TYPES[next];
    if (reducedMotion()) th.style.transform = '';
    else {
      th.style.transition = 'none';
      stop.current = springTo(d.x, next * w, d.v, {
        ...SNAPPY,
        onUpdate: (x) => {
          th.style.transform = `translateX(${x}px)`;
        },
        onDone: () => {
          th.style.transform = '';
          th.style.transition = '';
        },
      });
    }
    if (t && t !== value) onChange(t);
  };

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
            onClick={(e) => {
              const at = draggedAt.current;
              draggedAt.current = null;
              if (at !== null && e.timeStamp - at >= 0 && e.timeStamp - at < 400) return;
              onChange(t);
            }}
            onPointerDown={(e) => onDown(e, on)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            {PERIOD_SHORT[t]}
          </button>
        );
      })}
    </div>
  );
}

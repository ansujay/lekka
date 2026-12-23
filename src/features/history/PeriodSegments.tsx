// Segmented period selector, D W 2W M 3M Y (docs/design.md §8.11): a radio
// group with full names as labels; arrow keys move and select.
import { useRef, type KeyboardEvent } from 'react';
import { PERIOD_TYPES, type PeriodType } from '../../core/types';

const SHORT: Readonly<Record<PeriodType, string>> = { D: 'D', W: 'W', '2W': '2W', M: 'M', '3M': '3M', Y: 'Y' };
const LONG: Readonly<Record<PeriodType, string>> = {
  D: 'Day',
  W: 'Week',
  '2W': 'Fortnight',
  M: 'Month',
  '3M': 'Quarter',
  Y: 'Year',
};

export function PeriodSegments({
  value,
  onChange,
  label = 'Period',
}: {
  readonly value: PeriodType;
  readonly onChange: (t: PeriodType) => void;
  readonly label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const index = PERIOD_TYPES.indexOf(value);

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % PERIOD_TYPES.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index - 1 + PERIOD_TYPES.length) % PERIOD_TYPES.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = PERIOD_TYPES.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const t = PERIOD_TYPES[next];
    if (!t) return;
    onChange(t);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      ref={ref}
      className="segmented period-seg"
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      style={{ ['--seg-i' as string]: index, ['--seg-n' as string]: PERIOD_TYPES.length }}
    >
      <span className="period-seg__thumb" aria-hidden="true" />
      {PERIOD_TYPES.map((t) => {
        const on = t === value;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={LONG[t]}
            tabIndex={on ? 0 : -1}
            className={`segmented__item period-seg__item${on ? ' is-on' : ''}`}
            onClick={() => onChange(t)}
          >
            {SHORT[t]}
          </button>
        );
      })}
    </div>
  );
}

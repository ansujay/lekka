// Small shared pieces of the Insights cards.
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Direction } from '../../core/projections';
import type { ChartPoint } from '../../core/insights';
import type { PeriodType } from '../../core/types';
import { formatMoney } from '../../core/money';
import { BarChart, type ChartBar } from './BarChart';
import { Chevron } from '../../ui/icons';

/** One up arrow, turned to show the direction (I2): down is 180°, flat is 90°. It turns on a spring. No comparison yet: a dash. */
export function Arrow({ dir }: { readonly dir: Direction }) {
  return (
    <svg className={`icard__arrow icard__arrow--${dir}`} width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={dir === 'none' ? 'M6 12h12' : 'M12 19V5M6 11l6-6 6 6'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CardChevron() {
  return <Chevron className="icard__chevron" size={14} />;
}

// Cards left open stay open when you come back to Insights from another tab
// (for the session only, like the period type).
const openCards = new Set<string>();

/** A card's open state, kept for the session under `key`. */
export function useSessionOpen(key: string): readonly [boolean, (open: boolean) => void, boolean] {
  const [open, setOpenState] = useState(() => openCards.has(key));
  // Open from the start: shown as it was left, without the opening motion.
  const [restored] = useState(open);
  const setOpen = (o: boolean): void => {
    if (o) openCards.add(key);
    else openCards.delete(key);
    setOpenState(o);
  };
  return [open, setOpen, restored];
}

// Cards left open stay open when you come back to Insights from another tab
// (for the session only, like the period type).
const openCards = new Set<string>();

/** A card's open state, kept for the session under `key`. */
export function useSessionOpen(key: string): readonly [boolean, (open: boolean) => void, boolean] {
  const [open, setOpenState] = useState(() => openCards.has(key));
  // Open from the start: shown as it was left, without the opening motion.
  const [restored] = useState(open);
  const setOpen = (o: boolean): void => {
    if (o) openCards.add(key);
    else openCards.delete(key);
    setOpenState(o);
  };
  return [open, setOpen, restored];
}

/**
 * In-place expansion: grid rows 0fr to 1fr (docs/design.md §8.8). Content is
 * built on first open and kept, and is inert while collapsed so it cannot be
 * focused or read.
 */
export function Collapse({ id, open, children }: { readonly id: string; readonly open: boolean; readonly children: ReactNode }) {
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  return (
    <div id={id} className="collapse" data-open={open}>
      <div className="collapse__inner" inert={!open}>
        {seen && children}
      </div>
    </div>
  );
}

export interface PickedValue {
  readonly actual: number;
  readonly tip: number;
}

/** A chart for one measure: points from core are turned into bars, nothing recomputed. */
export function MeasureChart({
  open,
  still,
  type,
  points,
  pick,
  average,
  tone,
  signed,
  title,
  symbol,
}: {
  /** The card is open: its bars grow when it opens and morph when the data changes. */
  readonly open: boolean;
  /** The card was already open when it was shown: no growing (BarChart `still`). */
  readonly still?: boolean;
  readonly type: PeriodType;
  readonly points: () => readonly ChartPoint[];
  readonly pick: (p: ChartPoint) => PickedValue;
  readonly average: number | null;
  readonly tone: 'budget' | 'plain';
  readonly signed: boolean;
  readonly title: string;
  readonly symbol: string;
}) {
  const all = points();
  const bars: ChartBar[] = all.map((p) => {
    const v = pick(p);
    return { period: p.period, actual: v.actual, tip: p.projection ? v.tip : 0, current: p.projection !== undefined };
  });
  return (
    <BarChart
      open={open}
      still={still === true}
      type={type}
      bars={bars}
      average={average}
      tone={tone}
      signed={signed}
      title={title}
      format={(n) => formatMoney(n, symbol)}
    />
  );
}

import { useId } from 'react';
import type { TabId } from '../state/tabs';

interface IconProps {
  readonly active: boolean;
  readonly size: number;
}

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Svg({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

function TransactionsIcon({ active, size }: IconProps) {
  const id = useId();
  return (
    <Svg size={size}>
      {active ? (
        <>
          <mask id={id}>
            <rect width="24" height="24" fill="#fff" />
            <path d="M12 8v8M8 12h8" stroke="#000" strokeWidth="1.75" strokeLinecap="round" />
          </mask>
          <circle cx="12" cy="12" r="9" fill="currentColor" mask={`url(#${id})`} />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9" {...stroke} />
          <path d="M12 8v8M8 12h8" {...stroke} />
        </>
      )}
    </Svg>
  );
}

function InsightsIcon({ active, size }: IconProps) {
  const bars = [
    { x: 6, h: 6 },
    { x: 12, h: 11 },
    { x: 18, h: 16 },
  ];
  return (
    <Svg size={size}>
      {bars.map((b) => (
        <rect
          key={b.x}
          x={b.x - 1.75}
          y={20 - b.h}
          width="3.5"
          height={b.h}
          rx="1.75"
          {...stroke}
          fill={active ? 'currentColor' : 'none'}
        />
      ))}
    </Svg>
  );
}

function HistoryIcon({ active, size }: IconProps) {
  const id = useId();
  // Clock face r=9 drawn counter-clockwise from 9 o'clock round to 10:30, so
  // the break sits at 9-10:30 and the stroke ends exactly at the arrow's tip.
  // The arrowhead is a right-angle chevron whose bisector is the arc's
  // tangent at that point (pointing down-left, i.e. "back in time").
  const face = 'M3 12a9 9 0 1 0 2.64-6.36';
  const arrow = 'M5.64 2.14v3.5h3.5';
  const hands = 'M12 7.5V12l3 1.75';
  // Active keeps the arc and arrow intact and adds a solid face inside them
  // (r=6.25, ~1.9px clear of the ring) with the hands knocked out; filling
  // the whole ring would swallow the arrowhead.
  return (
    <Svg size={size}>
      <path d={face} {...stroke} />
      <path d={arrow} {...stroke} />
      {active ? (
        <>
          <mask id={id}>
            <rect width="24" height="24" fill="#fff" />
            <path d={hands} stroke="#000" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </mask>
          <circle cx="12" cy="12" r="6.25" fill="currentColor" mask={`url(#${id})`} />
        </>
      ) : (
        <path d={hands} {...stroke} />
      )}
    </Svg>
  );
}

function SettingsIcon({ active, size }: IconProps) {
  const rows = [
    { y: 6, x: 8 },
    { y: 12, x: 16 },
    { y: 18, x: 11 },
  ];
  return (
    <Svg size={size}>
      {rows.map((r) => (
        <g key={r.y}>
          <path d={`M4 ${r.y}h${r.x - 4 - 2.5}M${r.x + 2.5} ${r.y}H20`} {...stroke} />
          <circle
            cx={r.x}
            cy={r.y}
            r="2.5"
            {...stroke}
            fill={active ? 'currentColor' : 'none'}
          />
        </g>
      ))}
    </Svg>
  );
}

export function TabIcon({ id, active, size = 24 }: { id: TabId; active: boolean; size?: number }) {
  switch (id) {
    case 'transactions':
      return <TransactionsIcon active={active} size={size} />;
    case 'insights':
      return <InsightsIcon active={active} size={size} />;
    case 'history':
      return <HistoryIcon active={active} size={size} />;
    case 'settings':
      return <SettingsIcon active={active} size={size} />;
  }
}

/** Trailing disclosure chevron (rows that open another view or sheet). */
export function Chevron({ className, size = 24 }: { className?: string; size?: number }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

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
  const hands = 'M12 7v5l3.5 2';
  return (
    <Svg size={size}>
      {active ? (
        <>
          <mask id={id}>
            <rect width="24" height="24" fill="#fff" />
            <path d={hands} stroke="#000" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </mask>
          <circle cx="12" cy="12" r="9" fill="currentColor" mask={`url(#${id})`} />
        </>
      ) : (
        <>
          <path d="M3.35 9.5A9 9 0 1 1 3.35 14.5" {...stroke} />
          <path d={hands} {...stroke} />
        </>
      )}
      <path d="M3.3 5.6v4.1h4.1" {...stroke} />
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

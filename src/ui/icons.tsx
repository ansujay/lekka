// Every glyph in the app: one family on a 24 grid, currentColor, round caps
// and joins. Line weight follows the size (docs/design.md, Icons):
// 22px and up 1.75; 18–21px 2; 14–17px 2.25; under 14px 2.5; checks a step
// heavier. All decorative: the control around a glyph carries its name.
import type { CSSProperties, ReactNode } from 'react';
import type { TabId } from '../state/tabs';

export interface GlyphProps {
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
}

/** The stroke rule: on-screen line weight stays about 1.25–1.75px. */
export function strokeFor(size: number): number {
  if (size >= 22) return 1.75;
  if (size >= 18) return 2;
  if (size >= 14) return 2.25;
  return 2.5;
}

function Svg({
  size,
  className,
  style,
  children,
}: {
  readonly size: number | undefined;
  readonly className?: string | undefined;
  readonly style?: CSSProperties | undefined;
  readonly children: ReactNode;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

function line(width: number) {
  return {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: width,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
}

/** A stroked glyph drawn from one or more paths. */
function stroked(paths: string, defaultSize: number, extra?: (w: number) => ReactNode) {
  return function StrokedGlyph({ size = defaultSize, strokeWidth, className, style }: GlyphProps) {
    const w = strokeWidth ?? strokeFor(size);
    return (
      <Svg size={size} className={className} style={style}>
        <path d={paths} {...line(w)} />
        {extra?.(w)}
      </Svg>
    );
  };
}

/** Right chevron: disclosure rows and cards (rotate it in CSS to open). */
export function Chevron({ className, size = 14 }: { readonly className?: string; readonly size?: number }) {
  return (
    <Svg size={size} className={className}>
      <path d="M9 5l7 7-7 7" {...line(strokeFor(size))} />
    </Svg>
  );
}

/**
 * Back chevron for a pushed page's "‹ Settings" button: taller than the
 * disclosure chevron and a step heavier (2 at 24px), so it sits with the
 * 17px label beside it as iOS's does.
 */
export function ChevronBack({ className, size = 24 }: { readonly className?: string; readonly size?: number }) {
  return (
    <Svg size={size} className={className}>
      <path d="M15 4.5L7.5 12l7.5 7.5" {...line(2)} />
    </Svg>
  );
}

/** Check: a step heavier than the rule (2.25 at 22px and up, else 2.5). */
export function Check({ size = 16, strokeWidth, className, style }: GlyphProps) {
  return (
    <Svg size={size} className={className} style={style}>
      <path d="M5 12.5l4.5 4.5L19 7.5" {...line(strokeWidth ?? (size >= 22 ? 2.25 : 2.5))} />
    </Svg>
  );
}

export const CrossGlyph = stroked('M6.5 6.5l11 11M17.5 6.5l-11 11', 10);
export const PlusGlyph = stroked('M12 5.5v13M5.5 12h13', 20);
export const MinusGlyph = stroked('M5.5 12h13', 20);
export const FilterGlyph = stroked('M4 7h16M7 12h10M10 17h4', 20);
/** Backspace: a solid key shape with the × cut out (one evenodd path), to match the ✓ key's solid circle. */
export function BackspaceGlyph({ size = 34, className }: GlyphProps) {
  return (
    <Svg size={size} className={className}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M9.6 4H19a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H9.6a2.6 2.6 0 0 1-2-.93l-5.1-5.97a1.7 1.7 0 0 1 0-2.2l5.1-5.97A2.6 2.6 0 0 1 9.6 4zM15.81 12.00L17.76 13.94A1 1 0 0 1 16.34 15.36L14.40 13.41L12.46 15.36A1 1 0 0 1 11.04 13.94L12.99 12.00L11.04 10.06A1 1 0 0 1 12.46 8.64L14.40 10.59L16.34 8.64A1 1 0 0 1 17.76 10.06z"
      />
    </Svg>
  );
}
/** Two opposed arrows: the tile flips between expense and income. */
export const SwapGlyph = stroked('M7.5 19.5v-15M4 8l3.5-3.5L11 8M16.5 4.5v15M13 16l3.5 3.5L20 16', 16);
export const PencilGlyph = stroked('M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5zM13.5 7l3 3', 15);
/** Up/down chevrons: a menu picker (a value pill). */
export const UpDownGlyph = stroked('M7.5 9.5L12 5l4.5 4.5M7.5 14.5L12 19l4.5-4.5', 14);
export const SearchGlyph = stroked('M15.75 15.75L20.25 20.25', 16, (w) => (
  <circle cx="10.75" cy="10.75" r="6.75" {...line(w)} />
));
export const InfoGlyph = stroked('M12 11.25v5.25', 18, (w) => (
  <>
    <circle cx="12" cy="12" r="9" {...line(w)} />
    <circle cx="12" cy="7.75" r="1.15" fill="currentColor" />
  </>
));
export const WarningGlyph = stroked(
  'M10.6 4.6a1.6 1.6 0 0 1 2.8 0l7.7 13.5a1.6 1.6 0 0 1-1.4 2.4H4.3a1.6 1.6 0 0 1-1.4-2.4zM12 9.75v4.5',
  18,
  () => <circle cx="12" cy="17.4" r="1.15" fill="currentColor" />,
);
/** A tag outline: the stand-in for a tag that has no emoji. */
export const TagGlyph = stroked(
  'M3.5 12.2V5.5a2 2 0 0 1 2-2h6.7a2 2 0 0 1 1.4.6l6.6 6.6a2 2 0 0 1 0 2.8l-6.7 6.7a2 2 0 0 1-2.8 0L4.1 13.6a2 2 0 0 1-.6-1.4z',
  18,
  () => <circle cx="8.25" cy="8.25" r="1.3" fill="currentColor" />,
);

const REPEAT = 'M4 11.5V10a4 4 0 0 1 4-4h11.5M16.5 3l3 3-3 3M20 12.5V14a4 4 0 0 1-4 4H4.5M7.5 15l-3 3 3 3';

/** Repeats: a loop with two arrowheads. Give `size` for a fixed box. */
export function RepeatGlyph({ size, strokeWidth, className, style }: GlyphProps) {
  return (
    <Svg size={size} className={className} style={style}>
      <path d={REPEAT} {...line(strokeWidth ?? strokeFor(size ?? 14))} />
    </Svg>
  );
}

/** The repeat mark after a row name: sized in em so it follows the text. */
export function InlineRepeat() {
  return <RepeatGlyph className="glyph-inline" strokeWidth={2.25} />;
}

/** Leaves the app: opens in another one. */
export function ExternalGlyph({ size = 16, className }: GlyphProps) {
  return (
    <Svg size={size} className={className}>
      <path
        d="M6.5 17.5 18 6M8.5 6H18v9.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeFor(size)}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function MoreGlyph({ size = 20, className }: GlyphProps) {
  return (
    <Svg size={size} className={className}>
      <g fill="currentColor">
        <circle cx="5.25" cy="12" r="1.75" />
        <circle cx="12" cy="12" r="1.75" />
        <circle cx="18.75" cy="12" r="1.75" />
      </g>
    </Svg>
  );
}

// Tab icons. Selected = the same outer edge, solid, with the detail knocked
// out (evenodd paths, no masks), so nothing shrinks or jumps on selection.

interface TabGlyphProps {
  readonly active: boolean;
  readonly size: number;
}

const tab = line(1.75);

function TransactionsIcon({ active, size }: TabGlyphProps) {
  return (
    <Svg size={size}>
      {active ? (
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M12 2.1a9.9 9.9 0 1 0 0 19.8 9.9 9.9 0 0 0 0-19.8zM11 8.25a1 1 0 0 1 2 0V11h2.75a1 1 0 0 1 0 2H13v2.75a1 1 0 0 1-2 0V13H8.25a1 1 0 0 1 0-2H11z"
        />
      ) : (
        <>
          <circle cx="12" cy="12" r="9" {...tab} />
          <path d="M12 8.25v7.5M8.25 12h7.5" {...tab} />
        </>
      )}
    </Svg>
  );
}

function InsightsIcon({ active, size }: TabGlyphProps) {
  return (
    <Svg size={size}>
      {active ? (
        <g fill="currentColor">
          <rect x="1.75" y="13.5" width="6" height="8" rx="2.2" />
          <rect x="9" y="3.5" width="6" height="18" rx="2.2" />
          <rect x="16.25" y="8.5" width="6" height="13" rx="2.2" />
        </g>
      ) : (
        <>
          <rect x="2.625" y="14.375" width="4.25" height="6.25" rx="1.4" {...tab} />
          <rect x="9.875" y="4.375" width="4.25" height="16.25" rx="1.4" {...tab} />
          <rect x="17.125" y="9.375" width="4.25" height="11.25" rx="1.4" {...tab} />
        </>
      )}
    </Svg>
  );
}

function HistoryIcon({ active, size }: TabGlyphProps) {
  // Clock face r=9 drawn counter-clockwise from 9 o'clock round to 10:30; the
  // arrowhead's bisector is the arc's tangent there ("back in time"). Selected
  // keeps the arc and arrow and adds a solid face (r=6.9) with the hands cut out.
  const ring = 'M3 12a9 9 0 1 0 2.64-6.36M5.64 2.14v3.5h3.5';
  return (
    <Svg size={size}>
      {active ? (
        <>
          <path d={ring} {...tab} />
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M5.1 12a6.9 6.9 0 1 0 13.8 0a6.9 6.9 0 1 0 -13.8 0zM12.95,7.9L12.95,11.46L15.28,12.83A0.95 0.95 0 0 1 14.32,14.47L11.52,12.82A0.95 0.95 0 0 1 11.05,12L11.05,7.9A0.95 0.95 0 0 1 12.95,7.9z"
          />
        </>
      ) : (
        <path d={`${ring}M12 7.5V12l3 1.75`} {...tab} />
      )}
    </Svg>
  );
}

// Six-tooth gear: tip r=9, root r=6.6, first tooth at 12 o'clock.
const GEAR =
  'M10.07,5.69L10.28,3.17A9 9 0 0 1 13.72,3.17L13.93,5.69A6.6 6.6 0 0 1 16.5,7.17L18.79,6.1A9 9 0 0 1 20.51,9.07L18.43,10.52A6.6 6.6 0 0 1 18.43,13.48L20.51,14.93A9 9 0 0 1 18.79,17.9L16.5,16.83A6.6 6.6 0 0 1 13.93,18.31L13.72,20.83A9 9 0 0 1 10.28,20.83L10.07,18.31A6.6 6.6 0 0 1 7.5,16.83L5.21,17.9A9 9 0 0 1 3.49,14.93L5.57,13.48A6.6 6.6 0 0 1 5.57,10.52L3.49,9.07A9 9 0 0 1 5.21,6.1L7.5,7.17A6.6 6.6 0 0 1 10.07,5.69z';

function SettingsIcon({ active, size }: TabGlyphProps) {
  return (
    <Svg size={size}>
      {active ? (
        <path
          fill="currentColor"
          fillRule="evenodd"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
          d={`${GEAR}M8.4 12a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0z`}
        />
      ) : (
        <>
          <path d={GEAR} {...tab} />
          <circle cx="12" cy="12" r="2.75" {...tab} />
        </>
      )}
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

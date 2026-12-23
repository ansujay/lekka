// Small inline glyphs for the entry screen (24×24 viewBox, currentColor).
const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Svg({ size, children }: { readonly size: number; readonly children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export function MoreGlyph({ size = 20 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <circle cx="5.5" cy="12" r="1.8" fill="currentColor" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
      <circle cx="18.5" cy="12" r="1.8" fill="currentColor" />
    </Svg>
  );
}

export function BackspaceGlyph({ size = 26 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <path d="M9 5h10.5A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H9l-6-7z" {...stroke} />
      <path d="M12 9.5l5 5M17 9.5l-5 5" {...stroke} />
    </Svg>
  );
}

export function CheckGlyph({ size = 26 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <path d="M5 12.5l4.5 4.5L19 7.5" {...stroke} strokeWidth={2.4} />
    </Svg>
  );
}

/** Two opposed arrows: the tile flips between expense and income. */
export function SwapGlyph({ size = 16 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <path d="M7 4v15M7 4L3.5 7.5M7 4l3.5 3.5M17 20V5M17 20l-3.5-3.5M17 20l3.5-3.5" {...stroke} />
    </Svg>
  );
}

export function PencilGlyph({ size = 15 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5z" {...stroke} />
    </Svg>
  );
}

/** Up/down chevrons: a menu picker (the Repeat value pill). */
export function UpDownGlyph({ size = 14 }: { readonly size?: number }) {
  return (
    <Svg size={size}>
      <path d="M7.5 9.5L12 5l4.5 4.5M7.5 14.5L12 19l4.5-4.5" {...stroke} strokeWidth={2.2} />
    </Svg>
  );
}

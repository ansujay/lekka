// Pure geometry for the bottom sheet (docs/design.md 8.4). The panel is laid
// out once at full height; a detent is a downward translateY "offset".
/** `fit` is the height of the sheet's own content (header and body), capped at full. */
export type Detent = 'fit' | 'half' | 'full';

export const DISMISS_VELOCITY = 800; // px/s, downward
export const DISMISS_FRACTION = 0.4; // of the lowest detent's visible height
export const RUBBER = 0.3;
const MIN_HALF = 360;

/** Visible height of the half detent: 50% of the viewport, min 360, never above the full height. */
export function halfHeight(viewportH: number, fullH: number): number {
  return Math.min(fullH, Math.max(MIN_HALF, viewportH * 0.5));
}

/**
 * translateY of each allowed detent for a panel of height `fullH`. Full is 0;
 * `fitH` is the content's height, for the `fit` detent (full when unknown).
 */
export function detentOffsets(
  detents: readonly Detent[],
  viewportH: number,
  fullH: number,
  fitH: number = fullH,
): { detent: Detent; offset: number }[] {
  const list = detents.length ? detents : (['full'] as const);
  const visible = (d: Detent): number =>
    d === 'full' ? fullH : d === 'half' ? halfHeight(viewportH, fullH) : Math.min(fullH, Math.max(0, fitH));
  return [...new Set(list)]
    .map((detent) => ({ detent, offset: Math.round(fullH - visible(detent)) }))
    .sort((a, b) => a.offset - b.offset);
}

/** Follows the finger 1:1; above the top detent it rubber-bands at 0.3x. */
export function rubberBand(offset: number, top: number): number {
  return offset < top ? top + (offset - top) * RUBBER : offset;
}

export type Settle = { detent: Detent } | 'dismiss';

/**
 * Where a released drag goes. `offset` is the panel's current translateY,
 * `velocity` is px/s (positive = downward). Detents are sorted top to bottom.
 */
export function settle(
  offset: number,
  velocity: number,
  detents: readonly { detent: Detent; offset: number }[],
  fullH: number,
): Settle {
  const first = detents[0];
  const lowest = detents[detents.length - 1];
  if (!first || !lowest) return 'dismiss';
  if (offset - lowest.offset > (fullH - lowest.offset) * DISMISS_FRACTION) return 'dismiss';
  if (velocity > DISMISS_VELOCITY) {
    // A fast flick down moves one detent lower, or dismisses from the lowest.
    const next = detents.find((d) => d.offset > offset + 8);
    return next ? { detent: next.detent } : 'dismiss';
  }
  if (velocity < -DISMISS_VELOCITY) {
    const up = [...detents].reverse().find((d) => d.offset < offset - 8);
    return { detent: (up ?? first).detent };
  }
  const projected = offset + velocity * 0.1;
  let best = first;
  for (const d of detents) if (Math.abs(d.offset - projected) < Math.abs(best.offset - projected)) best = d;
  return { detent: best.detent };
}

/**
 * Sheet props for a sheet as tall as its content and no taller: confirmations
 * and short forms, so the primary button sits right above the home indicator
 * with no empty panel under it (docs/design.md 8.4). A constant, so the
 * sheet's effects do not re-run on every render.
 */
export const FIT_SHEET = { detents: ['fit'], initialDetent: 'fit' } as const satisfies {
  detents: readonly Detent[];
  initialDetent: Detent;
};

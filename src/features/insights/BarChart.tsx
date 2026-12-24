// Hand-written SVG bar chart for Insights (BRIEF §7.3, docs/design.md §8.8).
// It positions values it is given; all money maths is done by core.
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Period } from '../../core/periods';
import type { PeriodType } from '../../core/types';
import {
  axisLabel,
  barPath,
  chartDomain,
  isOver,
  labelIndices,
  labelPlacement,
  longLabel,
  maxBarsFor,
  slotAt,
  slotLayout,
  stepIndex,
  tipStart,
  yFor,
} from './chartMath';
import { unitName } from './wording';
import { canAnimate, fadeIn, ms, play, reducedMotion, token } from '../../ui/motion';

export interface ChartBar {
  readonly period: Period;
  /** Value so far, in paise (signed for the Budget and Savings charts). */
  readonly actual: number;
  /** Projection minus actual, drawn as the lighter tip; 0 for past periods. */
  readonly tip: number;
  readonly current: boolean;
}

export interface BarChartProps {
  /** The card is open: bars grow when it opens (I4) and morph on a data change (I5). */
  readonly open?: boolean;
  /** Shown already open (a card kept open from earlier in the session): the bars are drawn in place, without growing. */
  readonly still?: boolean;
  readonly type: PeriodType;
  /** Ascending, newest last. The chart draws as many of the newest as fit. */
  readonly bars: readonly ChartBar[];
  /** Dashed average line, or null for none. */
  readonly average: number | null;
  /** 'budget' colours bars by under/over and words the value so; others use the accent. */
  readonly tone: 'budget' | 'plain';
  /** Values can be negative (Budget, Savings): a zero baseline sits inside the plot. */
  readonly signed: boolean;
  readonly title: string;
  readonly format: (paise: number) => string;
  readonly height?: number;
}

const TOP = 8;
/** Grow and morph start this long after the body begins to open. */
const GROW_DELAY = 60;

/** Where a bar's group ends, away from zero, and on which side of zero it stands. */
interface BarGeo {
  readonly edge: number;
  readonly up: boolean;
}

interface Shown {
  open: boolean;
  grown: boolean;
  bars: readonly ChartBar[] | null;
  /** By slot, counted from the right (the current period is slot 0). */
  geo: Map<number, BarGeo>;
  avgY: number | null;
  labels: string;
}

/**
 * I4 and I5. Each bar is drawn whole, its far end where it belongs and its
 * base run well past zero, inside a clip at the zero line; moving it is a
 * translate, so rounded ends stay round (a scaleY would squash them). It
 * grows by rising from below the zero line, and on a new period it glides
 * from where it stood (FLIP), keyed by slot from the right.
 */
function animateBars(svg: SVGSVGElement, st: Shown, zeroY: number, geo: Map<number, BarGeo>, avgY: number | null, labels: string): void {
  if (!st.open || !canAnimate()) return;
  const rises = [...svg.querySelectorAll<SVGGElement>('.chart__rise')];
  const avg = svg.querySelector('.chart__avg');
  const growing = !st.grown;
  const changed =
    growing ||
    labels !== st.labels ||
    avgY !== st.avgY ||
    geo.size !== st.geo.size ||
    [...geo].some(([k, g]) => {
      const w = st.geo.get(k);
      return !w || w.up !== g.up || Math.abs(w.edge - g.edge) > 0.5;
    });
  if (!changed) return;
  if (reducedMotion()) {
    // Bars and labels crossfade instead of moving.
    fadeIn(svg, growing ? 0 : 0.3);
    return;
  }
  const dur = ms('spring-soft-dur');
  const easing = token('spring-soft');
  const stagger = ms('stagger');
  const grow = (el: Element, g: BarGeo, delay: number): void => {
    play(el, [{ transform: `translateY(${zeroY - g.edge}px)` }, { transform: 'none' }], {
      duration: dur,
      easing,
      delay,
      fill: 'backwards',
    });
  };
  rises.forEach((el, i) => {
    const slot = Number(el.dataset['slot']);
    const g = geo.get(slot);
    if (!g) return;
    const was = growing ? undefined : st.geo.get(slot);
    if (!was || was.up !== g.up) {
      grow(el, g, GROW_DELAY + Math.min(i, 10) * stagger);
    } else if (Math.abs(was.edge - g.edge) > 0.5) {
      play(el, [{ transform: `translateY(${was.edge - g.edge}px)` }, { transform: 'none' }], { duration: dur, easing });
    }
  });
  if (avg && avgY !== null) {
    if (growing || st.avgY === null) {
      // The average line arrives last.
      play(avg, [{ opacity: 0 }, { opacity: 1 }], {
        duration: ms('dur-fade'),
        delay: GROW_DELAY + Math.min(rises.length, 10) * stagger + dur * 0.4,
        fill: 'backwards',
      });
    } else if (Math.abs(st.avgY - avgY) > 0.5) {
      play(avg, [{ transform: `translateY(${st.avgY - avgY}px)` }, { transform: 'none' }], { duration: dur, easing });
    }
  }
  if (!growing && labels !== st.labels) {
    const l = svg.querySelector('.chart__labels');
    if (l) fadeIn(l);
  }
}
const LABEL_BAND = 20;
const LEGEND_H = 24;

function valueText(bar: ChartBar, p: BarChartProps): string {
  const word = p.tone === 'budget' ? (isOver(bar.actual) ? ' over' : ' under') : '';
  return `${p.format(p.tone === 'budget' ? Math.abs(bar.actual) : bar.actual)}${word}`;
}

function readout(bar: ChartBar, p: BarChartProps): string {
  const proj = bar.tip !== 0 ? `, projected ${p.format(bar.actual + bar.tip)}` : '';
  return `${longLabel(p.type, bar.period)}: ${valueText(bar, p)}${proj}`;
}

export function BarChart(props: BarChartProps) {
  const { type, bars, average, tone, signed, title, format, height = 160 } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const dragging = useRef(false);
  const tableId = useId();
  const clipId = `clip${useId().replace(/[^\w-]/g, '')}`;
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const shownRef = useRef<Shown>({ open: false, grown: false, bars: null, geo: new Map(), avgY: null, labels: '' });
  const open = props.open ?? true;

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const read = (): void => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setWidth(w);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown = useMemo(() => bars.slice(-maxBarsFor(width)), [bars, width]);
  const count = shown.length;
  const layout = slotLayout(width, count);

  const { domain, plotBottom } = useMemo(() => {
    const values: number[] = [];
    for (const b of shown) values.push(b.actual, b.actual + b.tip);
    if (average !== null) values.push(average);
    return { domain: chartDomain(values, signed), plotBottom: height - LABEL_BAND };
  }, [shown, average, signed, height]);

  // A data or width change can leave the highlight past the end.
  const hi = active !== null && active < count ? active : null;

  const indexAt = useCallback(
    (clientX: number): number | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      const rect = svg.getBoundingClientRect();
      return slotAt(clientX - rect.left, layout, count);
    },
    [layout, count],
  );

  const onPointerDown = (e: PointerEvent<SVGSVGElement>): void => {
    // A touch or click focuses the chart; the focus ring is for the keyboard only.
    e.currentTarget.dataset['pointer'] = '';
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(indexAt(e.clientX));
  };
  const onPointerMove = (e: PointerEvent<SVGSVGElement>): void => {
    if (dragging.current || e.pointerType === 'mouse') setActive(indexAt(e.clientX));
  };
  const onPointerUp = (e: PointerEvent<SVGSVGElement>): void => {
    dragging.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  // The browser took the gesture over (a vertical page scroll through
  // touch-action: pan-y): drop the highlight it started with.
  const onPointerCancel = (e: PointerEvent<SVGSVGElement>): void => {
    onPointerUp(e);
    setActive(null);
  };
  const onPointerLeave = (e: PointerEvent<SVGSVGElement>): void => {
    if (e.pointerType === 'mouse' && !dragging.current) setActive(null);
  };
  const onKeyDown = (e: KeyboardEvent<SVGSVGElement>): void => {
    delete e.currentTarget.dataset['pointer'];
    if (e.key === 'Escape') {
      setActive(null);
      return;
    }
    const next = stepIndex(hi, e.key, count);
    if (next !== null) {
      e.preventDefault();
      setActive(next);
    }
  };

  const zeroY = yFor(0, domain, TOP, plotBottom);
  const labels = new Set(labelIndices(type, count, layout.slot));
  const latest = shown[count - 1];
  const summary = latest
    ? `${title}. ${count} ${unitName(type)}${count === 1 ? '' : 's'}, newest ${readout(latest, props)}.${
        average !== null ? ` Average ${format(average)}.` : ''
      } Use the arrow keys to step through the bars.`
    : title;
  const avgY = average === null ? null : yFor(average, domain, TOP, plotBottom);
  const activeBar = hi === null ? undefined : shown[hi];
  const geo = new Map<number, BarGeo>();
  shown.forEach((b, i) => {
    const endActual = yFor(b.actual, domain, TOP, plotBottom);
    const ends = b.tip !== 0 ? [endActual, yFor(b.actual + b.tip, domain, TOP, plotBottom)] : [endActual];
    const up = endActual <= zeroY;
    geo.set(count - 1 - i, { edge: up ? Math.min(...ends) : Math.max(...ends), up });
  });
  const labelKey = `${type}|${count}`;

  // I4, I5: grow on opening, glide on a new period (after the DOM is updated, before paint).
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const st = shownRef.current;
    if (!open) {
      st.open = false;
      st.grown = false;
      return;
    }
    if (!svg) return;
    st.open = true;
    // Kept open from before: until the bars are first drawn, nothing moves.
    const quiet = props.still === true && st.geo.size === 0;
    if (!quiet && (!st.grown || st.bars !== shown)) animateBars(svg, st, zeroY, geo, avgY, labelKey);
    st.grown = true;
    st.bars = shown;
    st.geo = geo;
    st.avgY = avgY;
    st.labels = labelKey;
  });

  // I6: the readout glides over the highlighted bar; its first appearance is
  // placed at once, and the hint sits at the start.
  const wasHi = useRef<number | null>(null);
  useLayoutEffect(() => {
    const b = bubbleRef.current;
    if (!b) return;
    const prev = wasHi.current;
    wasHi.current = hi;
    if (hi === null) {
      b.style.transition = 'none';
      b.style.transform = '';
      return;
    }
    const w = b.offsetWidth;
    const centre = layout.x0 + hi * layout.slot + layout.slot / 2;
    const x = Math.max(0, Math.min(width - w, centre - w / 2));
    b.style.transition = prev === null ? 'none' : '';
    b.style.transform = `translateX(${x}px)`;
  }, [hi, width, layout.x0, layout.slot, activeBar]);
  // The key sits under the axis labels, so it never collides with a bar.
  const anyTip = shown.some((b) => b.tip !== 0);
  const legend = average !== null || anyTip;

  return (
    <div className="chart" ref={wrapRef} data-testid="chart" data-bars={count} style={{ height: height + 28 + (legend ? LEGEND_H : 0) }}>
      <p className={`chart__readout${activeBar ? '' : ' is-hint'}`} aria-hidden="true" data-testid="chart-readout">
        <span ref={bubbleRef} className="chart__bubble">
          {activeBar ? readout(activeBar, props) : 'Touch and drag across the bars'}
        </span>
      </p>
      <p className="sr-only" aria-live="polite">
        {activeBar ? readout(activeBar, props) : ''}
      </p>
      {width > 0 && (
        <svg
          ref={svgRef}
          className="chart__svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={summary}
          aria-describedby={tableId}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerLeave}
          onKeyDown={onKeyDown}
          onBlur={(e) => {
            delete e.currentTarget.dataset['pointer'];
            setActive(null);
          }}
        >
          <defs>
            <clipPath id={`${clipId}a`}>
              <rect x={0} y={-height} width={width} height={zeroY + height} />
            </clipPath>
            <clipPath id={`${clipId}b`}>
              <rect x={0} y={zeroY} width={width} height={height} />
            </clipPath>
          </defs>
          <line className="chart__zero" x1={0} x2={width} y1={zeroY} y2={zeroY} />
          {shown.map((b, i) => {
            const x = layout.x0 + i * layout.slot + (layout.slot - layout.barWidth) / 2;
            const endActual = yFor(b.actual, domain, TOP, plotBottom);
            const hasTip = b.tip !== 0;
            const projected = b.actual + b.tip;
            const startTip = yFor(tipStart(b.actual, projected), domain, TOP, plotBottom);
            const endTip = yFor(projected, domain, TOP, plotBottom);
            // The tip continues the bar unless it crosses zero; then both keep rounded ends.
            const joined = hasTip && startTip === endActual;
            // A projection that shrinks the bar (Savings being spent down): the bar keeps its
            // shape and the part projected to go is washed lighter, down to the dashed edge.
            const shrinks = joined && Math.abs(projected) < Math.abs(b.actual);
            const colour = tone === 'budget' ? (isOver(b.actual) ? 'over' : 'under') : 'accent';
            const dim = hi !== null && hi !== i;
            const up = endActual <= zeroY;
            const slot = count - 1 - i;
            // The bar's base runs past zero (hidden by the clip), so a glide never shows its foot.
            const base = up ? zeroY + height : zeroY - height;
            const crosses = hasTip && !joined && startTip === zeroY && endActual !== zeroY;
            return (
              <g
                key={slot}
                className={`chart__bar chart__bar--${colour}${dim ? ' is-dim' : ''}${hi === i ? ' is-active' : ''}`}
                data-testid="chart-bar"
              >
                <g clipPath={crosses ? undefined : `url(#${clipId}${up ? 'a' : 'b'})`}>
                <g className="chart__rise" data-slot={slot}>
                <path d={barPath(x, base, endActual, layout.barWidth, joined && !shrinks ? 0 : 4)} />
                {hasTip && (
                  <>
                    <path
                      className={`chart__tip${shrinks ? ' chart__tip--wash' : ''}`}
                      d={shrinks ? barPath(x, endTip, endActual, layout.barWidth, 4) : barPath(x, startTip, endTip, layout.barWidth, 4)}
                      data-testid="chart-tip"
                    />
                    {/* A growing tip is outlined dashed; a shrinking one marks its end with a dashed edge. */}
                    {shrinks && (
                      <line className="chart__tip-edge" x1={x} x2={x + layout.barWidth} y1={endTip} y2={endTip} />
                    )}
                  </>
                )}
                </g>
                </g>
              </g>
            );
          })}
          {avgY !== null && (
            <g data-testid="chart-average">
              <line className="chart__avg" x1={0} x2={width} y1={avgY} y2={avgY} />
            </g>
          )}
          <g className="chart__labels">
          {shown.map((b, i) => {
            if (!labels.has(i)) return null;
            const at = labelPlacement(type, i, layout, width);
            return (
              <text
                key={b.period.key}
                className={`chart__label${b.current ? ' is-current' : ''}`}
                x={at.x}
                y={height - 6}
                textAnchor={at.anchor}
              >
                {axisLabel(type, b.period)}
              </text>
            );
          })}
          </g>
        </svg>
      )}
      {legend && width > 0 && (
        <p className="chart__legend" aria-hidden="true" data-testid="chart-legend">
          {average !== null && (
            <span className="chart__key">
              <span className="chart__swatch chart__swatch--avg" />
              Avg {format(average)}
            </span>
          )}
          {anyTip && (
            <span className="chart__key">
              <span className="chart__swatch chart__swatch--tip" />
              Projected
            </span>
          )}
        </p>
      )}
      <table className="sr-only" id={tableId}>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">{tone === 'budget' ? 'Under or over budget' : 'Amount'}</th>
            <th scope="col">Projected</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((b) => (
            <tr key={b.period.key}>
              <th scope="row">{longLabel(type, b.period)}</th>
              <td>{valueText(b, props)}</td>
              <td>{b.tip !== 0 ? format(b.actual + b.tip) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

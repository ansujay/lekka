import { useMemo } from 'react';
import { momentOf, type Moment } from '../../core/clock';
import type { DatasetIndex } from '../../core/index-data';
import { chartPoints, insights, type ChartPoint, type InsightsModel } from '../../core/insights';
import type { PeriodType } from '../../core/types';
import { useAppState, useClock, useNow } from '../../state/react';
import { selectIndex } from '../../state/selectors';
import { MAX_BARS } from './chartMath';

export interface InsightsData {
  readonly ready: boolean;
  readonly ix: DatasetIndex;
  readonly moment: Moment;
  readonly model: InsightsModel;
  readonly symbol: string;
  /** Chart points for the newest MAX_BARS periods, computed on first use. */
  readonly points: () => readonly ChartPoint[];
}

/**
 * Everything the screen shows for a period type. The index is memoised by data
 * revision (selectors.ts); the model by index, type and the clock reading, which
 * moves on focus and at least once a minute (BRIEF §6.4).
 */
export function useInsights(type: PeriodType): InsightsData {
  const clock = useClock();
  const now = useNow();
  const ready = useAppState((s) => s.status === 'ready');
  const ix = useAppState(selectIndex);
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const moment = useMemo(() => momentOf(clock), [clock, now]); // eslint-disable-line react-hooks/exhaustive-deps -- `now` is the tick
  const model = useMemo(() => insights(ix, type, moment), [ix, type, moment]);
  const points = useMemo(() => {
    let cache: readonly ChartPoint[] | undefined;
    return () => (cache ??= chartPoints(ix, type, moment, MAX_BARS));
  }, [ix, type, moment]);
  return { ready, ix, moment, model, symbol, points };
}

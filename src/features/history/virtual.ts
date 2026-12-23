// Pure windowing math for the History list (BRIEF §7.4: "virtualise the list").
// The list is a flat array of items of known or estimated height. Offsets are
// prefix sums; the visible slice is found by binary search, so a scroll costs
// O(log n) however many years of data there are.

/** offsets[i] = top of item i; offsets[n] = total height. */
export function prefixSums(heights: ArrayLike<number>): Float64Array {
  const out = new Float64Array(heights.length + 1);
  let acc = 0;
  for (let i = 0; i < heights.length; i++) {
    out[i] = acc;
    acc += heights[i] ?? 0;
  }
  out[heights.length] = acc;
  return out;
}

/** Total height of the list. */
export function totalOf(offsets: Float64Array): number {
  return offsets[offsets.length - 1] ?? 0;
}

/**
 * Index of the item that contains `y` (the last item whose top is <= y),
 * clamped to [0, n − 1]. Returns -1 for an empty list.
 */
export function indexAt(offsets: Float64Array, y: number): number {
  const n = offsets.length - 1;
  if (n <= 0) return -1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((offsets[mid] ?? 0) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface Range {
  /** First item to render (inclusive). */
  readonly start: number;
  /** One past the last item to render. start === end means nothing. */
  readonly end: number;
}

export const EMPTY_RANGE: Range = { start: 0, end: 0 };

/**
 * Items intersecting [top − overscan, bottom + overscan] in list coordinates.
 * Items of zero height at the edges are included harmlessly.
 */
export function windowRange(offsets: Float64Array, top: number, bottom: number, overscan: number): Range {
  const n = offsets.length - 1;
  if (n <= 0) return EMPTY_RANGE;
  const from = Math.max(0, top - overscan);
  const to = Math.min(totalOf(offsets), bottom + overscan);
  if (to < 0 || from > totalOf(offsets)) return EMPTY_RANGE;
  const start = indexAt(offsets, from);
  let end = indexAt(offsets, to) + 1;
  if (end > n) end = n;
  return { start, end };
}

/** True when `inner` lies wholly inside `outer`. */
export function rangeContains(outer: Range, inner: Range): boolean {
  return inner.start >= outer.start && inner.end <= outer.end;
}

/**
 * How far to scroll so that an item that was at `before` (list coordinates)
 * stays where it was on screen now that it is at `after`. Rounded to whole
 * device pixels is the caller's business.
 */
export function anchorDelta(before: number, after: number): number {
  return after - before;
}

/**
 * Running averages of measured heights per height class, used to estimate
 * items that have never been on screen. Estimates start from defaults that
 * scale with the root font size (rows grow with Dynamic Type).
 */
export class HeightCache<C extends string> {
  private readonly measured = new Map<string, number>();
  private readonly sums = new Map<C, { total: number; count: number }>();
  private readonly classOf = new Map<string, C>();
  /** Heights of whole blocks (a built card's body), outside the class averages. */
  private readonly blocks = new Map<string, number>();
  private readonly defaults: Readonly<Record<C, number>>;
  /** Bumped whenever a measurement changes, so memoised layouts know to recompute. */
  version = 0;

  constructor(defaults: Readonly<Record<C, number>>) {
    this.defaults = defaults;
  }

  /** The measured height of `key`, or the class estimate. */
  get(key: string, cls: C): number {
    return this.measured.get(key) ?? this.estimate(cls);
  }

  has(key: string): boolean {
    return this.measured.has(key);
  }

  estimate(cls: C): number {
    const s = this.sums.get(cls);
    return s && s.count > 0 ? s.total / s.count : this.defaults[cls];
  }

  /** Records a measurement. Returns true if anything changed. */
  set(key: string, cls: C, h: number): boolean {
    if (!(h >= 0) || !Number.isFinite(h)) return false;
    const prev = this.measured.get(key);
    if (prev !== undefined && Math.abs(prev - h) < 0.5) return false;
    const prevCls = this.classOf.get(key);
    if (prev !== undefined && prevCls !== undefined) {
      const s = this.sums.get(prevCls);
      if (s) {
        s.total -= prev;
        s.count -= 1;
      }
    }
    this.measured.set(key, h);
    this.classOf.set(key, cls);
    const s = this.sums.get(cls) ?? { total: 0, count: 0 };
    s.total += h;
    s.count += 1;
    this.sums.set(cls, s);
    this.version++;
    return true;
  }

  /**
   * Remembers the height of a block (a card body) so that it can stand in for
   * the block when it is not laid out item by item. Does not bump `version`:
   * it is written while laying out and never changes the current layout.
   */
  remember(key: string, h: number): void {
    if (h > 0 && Number.isFinite(h)) this.blocks.set(key, h);
  }

  recall(key: string): number | undefined {
    return this.blocks.get(key);
  }

  /** Forgets every measurement (the text size changed). */
  clear(): void {
    this.blocks.clear();
    this.measured.clear();
    this.sums.clear();
    this.classOf.clear();
    this.version++;
  }
}

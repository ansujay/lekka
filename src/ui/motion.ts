// Motion helpers shared by every screen (docs/motion.md §4). Small on
// purpose: this module is in the initial bundle. Animations run through
// WAAPI or class toggles on refs, never through React state per frame, and
// state always changes first: an animation only shows a change.

const REDUCED = '(prefers-reduced-motion: reduce)';
let reducedMq: MediaQueryList | null = null;
let reduced = false;

/** prefers-reduced-motion, cached; follows changes to the setting. */
export function reducedMotion(): boolean {
  if (!reducedMq && typeof matchMedia === 'function') {
    reducedMq = matchMedia(REDUCED);
    reduced = reducedMq.matches;
    reducedMq.addEventListener('change', (e) => {
      reduced = e.matches;
    });
  }
  return reduced;
}

// No animation runs on resume (§4.4): a figure that changed while the app was
// hidden updates without rolling.
let shownAt = 0;
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') shownAt = performance.now();
  });
}

/** False while hidden and just after a resume. */
export function canAnimate(): boolean {
  return document.visibilityState === 'visible' && performance.now() - shownAt > 400;
}

/** A motion token, in ms (durations) or as a string (easings). Read when an animation starts, never per frame. */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}

/** A duration token in ms. The build may write 240ms as .24s, so the unit is read. */
export function ms(name: string): number {
  return toMs(token(name));
}

export function toMs(v: string): number {
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return /\ds$/.test(v.trim()) ? n * 1000 : n;
}

/** Element.animate that never throws (an engine that rejects a linear() easing gets ease-out). */
export function play(el: Element, keyframes: Keyframe[], o: KeyframeAnimationOptions): Animation | null {
  if (typeof el.animate !== 'function') return null;
  try {
    return el.animate(keyframes, o);
  } catch {
    try {
      return el.animate(keyframes, { ...o, easing: 'ease-out' });
    } catch {
      return null;
    }
  }
}

/** A short opacity fade in: the reduced-motion variant of most moments. */
export function fadeIn(el: Element, from = 0): Animation | null {
  return play(el, [{ opacity: from }, { opacity: 1 }], { duration: ms('dur-fade'), easing: 'linear' });
}

// ---------------------------------------------------------------------------
// Digit roll (§4.1). Each character is a span whose glyph is drawn by
// ::before from data-c; a changed slot also draws the old glyph from data-o in
// ::after, leaving. Glyphs drawn by CSS are not text: the caller keeps the
// real text in a visually hidden sibling, so textContent and VoiceOver only
// ever have the final value, and the glyph row is aria-hidden.

const MAX_STAGGER = 6;

export interface RollSlot {
  /** The character shown. */
  readonly c: string;
  /** Changed: its place among the changed slots, counted from the right (capped). */
  readonly rank?: number;
  /** The digit leaving this slot, when a digit replaces a digit. */
  readonly old?: string;
}

/**
 * Which characters of `to` roll when it replaces `from`: those that differ,
 * aligned from the right, the rightmost first. With no `from`, none.
 */
export function rollPlan(from: string | null, to: string): RollSlot[] {
  const out: RollSlot[] = [...to].map((c) => ({ c }));
  if (from === null || from === to) return out;
  const n = out.length;
  const chars = [...from];
  const m = chars.length;
  let rank = 0;
  for (let k = 1; k <= n; k++) {
    const slot = out[n - k];
    const oc = chars[m - k];
    if (!slot || slot.c === oc) continue;
    const digits = oc !== undefined && /\d/.test(oc) && /\d/.test(slot.c);
    out[n - k] = { c: slot.c, rank: Math.min(rank++, MAX_STAGGER), ...(digits ? { old: oc } : {}) };
  }
  return out;
}

/**
 * Shows `to` in the glyph row `g`. With `from`, the characters that differ
 * (aligned from the right) roll: up when `dir` is 1 (the value rose), down
 * when -1. The rightmost changed slot leads; each slot further left starts
 * --stagger later. `order` holds the whole roll back by that many --stagger
 * steps (figures roll in reading order). A new call replaces the glyphs,
 * which ends any roll in flight at its newest value.
 */
export function rollTo(g: HTMLElement, from: string | null, to: string, dir: 1 | -1, order = 0): void {
  if (g.dataset['v'] === to && from === null) return;
  g.dataset['v'] = to;
  const rm = reducedMotion();
  const plan = rollPlan(rm ? null : from, to);
  const stagger = ms('stagger');
  const doc = g.ownerDocument;
  const frag = doc.createDocumentFragment();
  for (const slot of plan) {
    const s = doc.createElement('span');
    s.className = slot.rank === undefined ? 'rl' : dir > 0 ? 'rl rl--u' : 'rl rl--d';
    s.dataset['c'] = slot.c;
    if (slot.rank !== undefined) s.style.setProperty('--rd', `${(order + slot.rank) * stagger}ms`);
    if (slot.old !== undefined) s.dataset['o'] = slot.old;
    frag.append(s);
  }
  g.replaceChildren(frag);
  // Reduced motion: the whole figure crossfades instead.
  if (rm && from !== null && from !== to) {
    play(g, [{ opacity: 0.25 }, { opacity: 1 }], { duration: ms('dur-fade'), easing: 'linear' });
  }
}

/** Direction of a change of value: 1 if it rose. */
export function direction(from: number, to: number): 1 | -1 {
  return to >= from ? 1 : -1;
}

// ---------------------------------------------------------------------------
// Tab switch (N1, N2). The incoming screen's root fades in while it slides
// 12px from the side it came from (6px up on wide). Into Transactions it is
// opacity only, so the keypad is under the thumb on the first frame.

export function enterScreen(el: Element, dir: number, entry: boolean, wide: boolean): void {
  if (!canAnimate()) return;
  if (reducedMotion()) {
    if (!entry) fadeIn(el);
    return;
  }
  if (entry) {
    play(el, [{ opacity: 0.6 }, { opacity: 1 }], { duration: 120, easing: 'ease-out' });
    return;
  }
  play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: ms('dur-enter'), easing: token('ease-out') });
  const from = wide ? 'translateY(6px)' : `translateX(${dir * 12}px)`;
  play(el, [{ transform: from }, { transform: 'none' }], { duration: ms('spring-soft-dur'), easing: token('spring-soft') });
}

// ---------------------------------------------------------------------------
// FLIP for a short list (T7): rows that moved glide from their old offset.

/** Offsets (offsetTop) of the keyed children of `list`, at most `max` of them. */
export function offsetsOf(list: HTMLElement, max = 20): Map<string, number> {
  const out = new Map<string, number>();
  const kids = list.children;
  for (let i = 0; i < kids.length && i < max; i++) {
    const el = kids[i] as HTMLElement;
    const key = el.dataset['key'];
    if (key) out.set(key, el.offsetTop);
  }
  return out;
}

/** Moves each keyed child from its offset in `before` to where it is now. Returns the offsets now. */
export function flipList(list: HTMLElement, before: Map<string, number>, max = 20): Map<string, number> {
  const now = offsetsOf(list, max);
  if (before.size === 0 || reducedMotion() || !canAnimate()) return now;
  const dur = ms('spring-soft-dur');
  const easing = token('spring-soft');
  for (const [key, top] of now) {
    const was = before.get(key);
    if (was === undefined || was === top) continue;
    const el = list.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (el) play(el, [{ transform: `translateY(${was - top}px)` }, { transform: 'none' }], { duration: dur, easing });
  }
  return now;
}

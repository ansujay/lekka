import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { afterSavings, amountOf, displayDigits } from './entry';
import { Check, SwapGlyph } from '../../ui/icons';
import { reducedMotion } from '../../ui/motion';
import { entryStore, groupRupees, useEntry } from './useEntry';

const SAVED_LABEL_MS = 900;
const CLEAR_MS = 600;

function sizeClass(text: string): string {
  if (text.length >= 10) return ' tile__num--xs';
  if (text.length >= 7) return ' tile__num--sm';
  return '';
}

interface ResetAnim {
  readonly n: number;
  /** 'save': shrinks away with "✓ Saved" (T4); 'clear': a long-press clear, down and out (T8). */
  readonly kind: 'save' | 'clear';
  /** The digits that were saved (the numeral that leaves). */
  readonly old: string;
  /** What the tile shows when the reset happens; a key press changes it and cancels the animation. */
  readonly startDigits: string;
}

/**
 * The amount tile: the whole tile is a button that flips expense and income.
 * After a save the tile gulps, the old numeral shrinks away and ₹0 (or digits typed
 * during the commit) rises in (docs/design.md §8.5).
 */
export const AmountTile = memo(function AmountTile({
  symbol,
  hint,
}: {
  readonly symbol: string;
  readonly hint: string | null;
}) {
  const mode = useEntry((s) => s.mode);
  const digits = useEntry(displayDigits);
  const pct = useEntry((s) => s.draft.savingsPct);
  const saved = useEntry((s) => s.saved);
  const lastDigits = useEntry((s) => s.lastSaved?.digits ?? '');

  // Mode flips animate the label, but never on first paint.
  const [flips, setFlips] = useState(0);
  const [seenMode, setSeenMode] = useState(mode);
  if (seenMode !== mode) {
    setSeenMode(mode);
    setFlips(flips + 1);
  }

  const [anim, setAnim] = useState<ResetAnim | null>(null);
  const [seenSaved, setSeenSaved] = useState(saved);
  if (seenSaved !== saved) {
    setSeenSaved(saved);
    setAnim({ n: saved, kind: 'save', old: lastDigits, startDigits: digits });
  }
  // T8: digits cleared at once (long press on ⌫, or Escape) roll out downwards.
  // Watched on the store, outside render, so a key press costs no extra render.
  useEffect(() => {
    let prev = entryStore.getState();
    let n = 0;
    return entryStore.subscribe(() => {
      const s = entryStore.getState();
      const was = prev;
      prev = s;
      if (
        s.draft.digits === '' &&
        was.draft.digits.length >= 2 &&
        s.inflight.length === was.inflight.length &&
        s.saved === was.saved
      ) {
        n += 1;
        setAnim({ n: -n, kind: 'clear', old: was.draft.digits, startDigits: '' });
      }
    });
  }, []);
  useEffect(() => {
    if (!anim) return;
    const t = window.setTimeout(() => setAnim(null), anim.kind === 'save' ? SAVED_LABEL_MS : CLEAR_MS);
    return () => window.clearTimeout(t);
  }, [anim]);
  // A key press during the animation cancels it and shows the digit at once.
  const animating = anim !== null && anim.startDigits === digits;
  const saving = animating && anim.kind === 'save';
  const up = !animating || anim.kind === 'save';

  // The label as it was when this tile mounted: that one is not animated.
  const labelKey = saving ? `saved-${anim.n}` : `${flips}-${seenSaved}`;
  const [mountKey] = useState(labelKey);

  // Each typed digit makes the amount swell a little (owner, 2026-12-25). The
  // digit is already on screen at full strength: only the size settles.
  const numRef = useRef<HTMLSpanElement>(null);
  const shownDigits = useRef(digits);
  const swell = useRef<Animation | undefined>(undefined);
  const gulp = useRef<Animation | undefined>(undefined);
  useLayoutEffect(() => {
    const typed = digits.length > shownDigits.current.length;
    shownDigits.current = digits;
    if (!typed) return;
    // Typing ends the save's gulp at once, so the new digit is read on a still tile.
    gulp.current?.cancel();
    if (reducedMotion()) return;
    swell.current?.cancel();
    // The longest amounts nearly fill the tile, so they swell less.
    const by = groupRupees(amountOf(digits)).length >= 10 ? 1.03 : 1.09;
    swell.current = numRef.current?.animate([{ transform: `scale(${by})` }, { transform: 'scale(1)' }], {
      duration: 260,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    });
  }, [digits]);

  // T4 (owner, 2026-12-25): a save makes the tile dip and spring back, as if
  // it swallowed the amount. Not when the next amount is already being typed.
  const tileRef = useRef<HTMLButtonElement>(null);
  const shownSaved = useRef(saved);
  useLayoutEffect(() => {
    if (shownSaved.current === saved) return;
    shownSaved.current = saved;
    if (shownDigits.current !== '' || reducedMotion()) return;
    gulp.current?.cancel();
    gulp.current = tileRef.current?.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(0.94)', offset: 0.22 },
        { transform: 'scale(1.02)', offset: 0.6 },
        { transform: 'scale(1)' },
      ],
      { duration: 520, easing: 'ease-out' },
    );
  }, [saved]);

  const amount = amountOf(digits);
  const text = groupRupees(amount);
  const income = mode === 'income';
  const label = income ? 'Income' : 'Expense';
  const money = `${symbol}${text}`;
  const sub = income && pct > 0 ? `${symbol}${groupRupees(afterSavings(amount, pct))} after ${pct}% saved` : '';

  return (
    <button
      ref={tileRef}
      type="button"
      // A mode change turns the tile over like a card (owner, 2026-12-24): to
      // income one way, back to expense the other. Never on first paint or on
      // coming back to this tab (flips starts at 0 on mount).
      className={`tile ${income ? 'tile--income' : 'tile--expense'}${flips > 0 ? (income ? ' tile--flip-in' : ' tile--flip-out') : ''}`}
      aria-label={`${label}, ${money}${sub ? `, ${sub}` : ''}. Switch to ${income ? 'expense' : 'income'}`}
      onClick={() => entryStore.dispatch({ type: 'toggleMode' })}
      data-testid="amount-tile"
      data-mode={mode}
    >
      <span className="tile__label" aria-hidden="true">
        {/* The label slides in on a mode flip, on "✓ Saved" and on its return: only when it
            changes while on screen, never on first paint or on coming back to this tab. */}
        <span
          key={labelKey}
          className={labelKey !== mountKey ? 'tile__label-text tile__label-text--in' : 'tile__label-text'}
        >
          {saving ? (
            <>
              <Check size={16} className="tile__check" /> Saved
            </>
          ) : (hint ?? (income ? '+ Income' : '− Expense'))}
        </span>
      </span>
      <span className="tile__swap" aria-hidden="true">
        <SwapGlyph />
      </span>
      <span className="tile__stage" aria-hidden="true">
        {animating && anim.old !== '' && (
          <span
            key={`old-${anim.n}`}
            className={`tile__num ${up ? 'tile__num--exit' : 'tile__num--drop'}${sizeClass(groupRupees(amountOf(anim.old)))}`}
          >
            <span className="tile__sym">{symbol}</span>
            {groupRupees(amountOf(anim.old))}
          </span>
        )}
        <span
          key={animating ? `new-${anim.n}` : 'num'}
          ref={numRef}
          className={`tile__num${amount === 0 ? ' tile__num--zero' : ''}${animating ? (up ? ' tile__num--enter' : ' tile__num--from-top') : ''}${sizeClass(text)}`}
          data-testid="amount"
        >
          <span className="tile__sym">{symbol}</span>
          {text}
        </span>
      </span>
      <span className="tile__sub" aria-hidden="true">
        {sub}
      </span>
    </button>
  );
});

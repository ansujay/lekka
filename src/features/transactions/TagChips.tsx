import { memo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Kind, Tag } from '../../core/types';
import { PencilGlyph, Check } from '../../ui/icons';
import { useEntry } from './useEntry';

export interface ChipFlash {
  readonly tagId: string;
  readonly n: number;
}

interface Props {
  readonly tags: readonly Tag[];
  readonly kind: Kind;
  /** Tags have not loaded yet: keep the rows' space empty. */
  readonly loading: boolean;
  readonly submitOnTag: boolean;
  readonly flash: ChipFlash | null;
  readonly onTag: (tagId: string) => void;
  readonly onEditTags: () => void;
}

/**
 * Tag chips: two rows that scroll horizontally together (one row in income
 * mode; the second row's height stays reserved). The group is one Tab stop
 * with a roving focus: arrow keys move, Enter / Space saves or selects, and a
 * letter jumps to the first tag starting with it.
 */
/**
 * T2: the pressed look (the chip grows a little) follows the finger through a
 * data attribute, set on pointerdown and cleared on release, cancel (the row
 * started scrolling) or leave. A quick tap keeps it for MIN_PRESSED_MS, so the
 * growth shows. It handles no action: the chip still acts on click.
 */
const MIN_PRESSED_MS = 110;
const pressedAt = new WeakMap<HTMLElement, number>();

function onChipDown(e: PointerEvent<HTMLDivElement>): void {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const chip = (e.target as Element).closest<HTMLElement>('.chip');
  if (!chip) return;
  pressedAt.set(chip, e.timeStamp);
  chip.dataset['pressed'] = '';
}

function onChipUp(e: PointerEvent<HTMLDivElement>): void {
  for (const el of e.currentTarget.querySelectorAll<HTMLElement>('.chip[data-pressed]')) {
    const at = pressedAt.get(el) ?? 0;
    const left = e.type === 'pointercancel' ? 0 : MIN_PRESSED_MS - (e.timeStamp - at);
    if (left <= 0) delete el.dataset['pressed'];
    else
      window.setTimeout(() => {
        // Pressed again since: that press lets go by itself.
        if (pressedAt.get(el) === at) delete el.dataset['pressed'];
      }, left);
  }
}

/** The wide layout (transactions.css), where the chips wrap instead of scrolling. */
const WRAPPED = '(min-width: 900px) and (min-height: 500px)';

export const TagChips = memo(function TagChips({ tags, kind, loading, submitOnTag, flash, onTag, onEditTags }: Props) {
  const selected = useEntry((s) => (submitOnTag ? null : s.draft.tagId));
  const [focusIndex, setFocusIndex] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const count = tags.length + 1; // + Edit Tags
  // Expense chips fill two rows column by column: tag 1 top-left, tag 2 under
  // it, tag 3 next to tag 1, and so on, so the top of the list is always what
  // shows without scrolling. Edit Tags takes the next slot. Income: one row.
  const twoRows = kind === 'expense';
  const current = Math.min(focusIndex, count - 1);

  const move = (i: number): void => {
    const next = Math.max(0, Math.min(count - 1, i));
    setFocusIndex(next);
    refs.current[next]?.focus();
  };

  // Two rows side by side on phone: the chip to the right is two along the
  // list. On wide screens the chips wrap in list order, so it is the next one.
  const step = (): number => (twoRows && !matchMedia(WRAPPED).matches ? 2 : 1);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const i = current;
    switch (e.key) {
      case 'ArrowRight':
        if (i + step() < count) move(i + step());
        break;
      case 'ArrowLeft':
        if (i - step() >= 0) move(i - step());
        break;
      case 'ArrowDown':
        if (!twoRows || i % 2 === 0) move(i + 1);
        break;
      case 'ArrowUp':
        if (!twoRows || i % 2 === 1) move(i - 1);
        break;
      case 'Home':
        move(0);
        break;
      case 'End':
        move(count - 1);
        break;
      default: {
        if (e.key.length !== 1 || !/\p{L}/u.test(e.key)) return;
        const k = e.key.toLocaleLowerCase();
        const start = tags.findIndex((t, j) => j > i && t.name.toLocaleLowerCase().startsWith(k));
        const found = start >= 0 ? start : tags.findIndex((t) => t.name.toLocaleLowerCase().startsWith(k));
        if (found < 0) return;
        move(found);
      }
    }
    e.preventDefault();
  };

  const chip = (t: Tag, i: number) => {
    const isSelected = selected === t.id;
    const flashing = flash?.tagId === t.id;
    return (
      <button
        key={t.id}
        ref={(el) => {
          refs.current[i] = el;
        }}
        type="button"
        className={`chip${isSelected ? ' chip--selected' : ''}${flashing ? (flash.n % 2 ? ' chip--flash-a' : ' chip--flash-b') : ''}`}
        tabIndex={i === current ? 0 : -1}
        aria-label={`${t.name}, ${kind} tag`}
        aria-describedby={submitOnTag ? 'chip-hint' : undefined}
        aria-pressed={submitOnTag ? undefined : isSelected}
        data-tag-id={t.id}
        style={{ order: i }}
        onFocus={() => setFocusIndex(i)}
        onClick={() => onTag(t.id)}
      >
        {isSelected ? (
          <span className="chip__emoji chip__check" aria-hidden="true">
            <Check size={14} />
          </span>
        ) : (
          t.emoji && (
            <span className="chip__emoji" aria-hidden="true">
              {t.emoji}
            </span>
          )
        )}
        <span className="chip__name">{t.name}</span>
      </button>
    );
  };

  const edit = (
    <button
      key="edit"
      ref={(el) => {
        refs.current[tags.length] = el;
      }}
      type="button"
      className="chip chip--edit"
      tabIndex={current === tags.length ? 0 : -1}
      aria-haspopup="dialog"
      style={{ order: tags.length }}
      onFocus={() => setFocusIndex(tags.length)}
      onClick={onEditTags}
    >
      <span className="chip__emoji" aria-hidden="true">
        <PencilGlyph />
      </span>
      <span className="chip__name">Edit Tags</span>
    </button>
  );

  // `order` keeps list order when the wide layout flattens the rows.
  const top = tags.flatMap((t, i) => (!twoRows || i % 2 === 0 ? [chip(t, i)] : []));
  const bottom = twoRows ? tags.flatMap((t, i) => (i % 2 === 1 ? [chip(t, i)] : [])) : [];
  const editInTop = !twoRows || tags.length % 2 === 0;
  return (
    <div
      className={`chips${kind === 'income' ? ' chips--one' : ''}`}
      role="group"
      aria-label={kind === 'expense' ? 'Expense Tags' : 'Income Tags'}
      aria-busy={loading || undefined}
      onKeyDown={onKeyDown}
      onPointerDown={onChipDown}
      onPointerUp={onChipUp}
      onPointerCancel={onChipUp}
      onPointerLeave={onChipUp}
      onLostPointerCapture={onChipUp}
      data-testid="chips"
    >
      <span id="chip-hint" hidden>
        Saves the amount with this tag
      </span>
      {!loading && (
        <div className="chips__rows">
          <div className="chips__row">
            {top}
            {editInTop && edit}
          </div>
          <div className="chips__row">
            {bottom}
            {!editInTop && edit}
          </div>
        </div>
      )}
    </div>
  );
});

import { memo, useRef, type ReactNode } from 'react';
import { checkAction, isSamePress } from './entry';
import { BackspaceGlyph, Check } from '../../ui/icons';
import { entryStore, useEntry } from './useEntry';

const LONG_PRESS_MS = 500;
/** A quick tap still shows the digit at its full growth before it springs back. */
const MIN_PRESSED_MS = 90;

interface KeyProps {
  readonly className?: string;
  readonly label?: string;
  readonly disabled?: boolean;
  readonly testId?: string;
  /** Wide layout: out of the Tab order (digits work from anywhere there). */
  readonly skipTab?: boolean;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
  readonly children: ReactNode;
}

/**
 * A keypad key. It acts on pointerdown, so rapid presses are never lost and
 * nothing waits for click. Keyboard and VoiceOver activation arrive as a click
 * with no pointerdown before it, and act there instead.
 */
function Key({ className, label, disabled, testId, skipTab, onPress, onLongPress, children }: KeyProps) {
  const upAt = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pressedAt = useRef(0);
  const letGo = useRef<number | undefined>(undefined);
  const release = (e: { currentTarget: HTMLElement; type: string; timeStamp: number }): void => {
    // Only a real release is followed by this press's click (a cancel or a
    // pointer that slid off is not).
    if (e.type === 'pointerup') upAt.current = e.timeStamp;
    const key = e.currentTarget;
    window.clearTimeout(letGo.current);
    letGo.current = window.setTimeout(
      () => {
        delete key.dataset['pressed'];
      },
      Math.max(0, MIN_PRESSED_MS - (e.timeStamp - pressedAt.current)),
    );
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  return (
    <button
      type="button"
      className={`key${className ? ` ${className}` : ''}`}
      aria-label={label}
      aria-disabled={disabled ? 'true' : undefined}
      data-testid={testId}
      tabIndex={skipTab ? -1 : undefined}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // Keeps focus where it was (so Enter still means "save", not "this key").
        e.preventDefault();
        upAt.current = null;
        // Pressed look without a React render (preventDefault can suppress :active).
        window.clearTimeout(letGo.current);
        pressedAt.current = e.timeStamp;
        e.currentTarget.dataset['pressed'] = '';
        onPress();
        if (onLongPress) {
          if (timer.current !== undefined) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(onLongPress, LONG_PRESS_MS);
        }
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      onClick={(e) => {
        const up = upAt.current;
        upAt.current = null;
        if (isSamePress(up, e.timeStamp)) return;
        onPress();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Only the face grows: the key itself keeps its size, so a grown key never covers its neighbour. */}
      <span className="key__face">{children}</span>
    </button>
  );
}

const DIGIT_ROWS = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
] as const;

export const Keypad = memo(function Keypad({
  submitOnTag,
  wide,
  onCheck,
}: {
  readonly submitOnTag: boolean;
  /**
   * Wide layout: the laptop keyboard types digits, Backspace and Enter from
   * anywhere, so the twelve keys leave the Tab order (Tab goes from the chips
   * to the Today list). VoiceOver still reaches them.
   */
  readonly wide: boolean;
  readonly onCheck: () => void;
}) {
  const action = useEntry((s) => checkAction(s, submitOnTag));
  const empty = useEntry((s) => s.draft.digits === '');
  const digit = (n: number) => () => entryStore.dispatch({ type: 'digit', digit: n });
  return (
    <div className="keypad" role="group" aria-label="Keypad">
      {DIGIT_ROWS.flat().map((n) => (
        <Key key={n} onPress={digit(n)} testId={`key-${n}`} skipTab={wide}>
          {n}
        </Key>
      ))}
      <Key
        className={`key--back${empty ? ' is-disabled' : ''}`}
        label="Delete Digit"
        disabled={empty}
        testId="key-backspace"
        skipTab={wide}
        onPress={() => entryStore.dispatch({ type: 'backspace' })}
        onLongPress={() => entryStore.dispatch({ type: 'clear' })}
      >
        <BackspaceGlyph />
      </Key>
      <Key onPress={digit(0)} testId="key-0" skipTab={wide}>
        0
      </Key>
      <Key
        className={`key--check${action === 'none' ? ' is-disabled' : ''}`}
        label={action === 'pickTag' ? 'Save: Choose a Tag' : 'Save'}
        disabled={action === 'none'}
        testId="key-save"
        skipTab={wide}
        onPress={onCheck}
      >
        <Check size={19} strokeWidth={3} />
      </Key>
    </div>
  );
});

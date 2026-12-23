import { memo, useRef, type ReactNode } from 'react';
import { checkAction, isSamePress } from './entry';
import { BackspaceGlyph, CheckGlyph } from './glyphs';
import { entryStore, useEntry } from './useEntry';

const LONG_PRESS_MS = 500;


interface KeyProps {
  readonly className?: string;
  readonly label?: string;
  readonly disabled?: boolean;
  readonly testId?: string;
  readonly onPress: () => void;
  readonly onLongPress?: () => void;
  readonly children: ReactNode;
}

/**
 * A keypad key. It acts on pointerdown, so rapid presses are never lost and
 * nothing waits for click. Keyboard and VoiceOver activation arrive as a click
 * with no pointerdown before it, and act there instead.
 */
function Key({ className, label, disabled, testId, onPress, onLongPress, children }: KeyProps) {
  const upAt = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const release = (e: { currentTarget: HTMLElement; type: string; timeStamp: number }): void => {
    // Only a real release is followed by this press's click (a cancel or a
    // pointer that slid off is not).
    if (e.type === 'pointerup') upAt.current = e.timeStamp;
    delete e.currentTarget.dataset['pressed'];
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
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // Keeps focus where it was (so Enter still means "save", not "this key").
        e.preventDefault();
        upAt.current = null;
        // Pressed look without a React render (preventDefault can suppress :active).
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
      {children}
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
  onCheck,
}: {
  readonly submitOnTag: boolean;
  readonly onCheck: () => void;
}) {
  const action = useEntry((s) => checkAction(s, submitOnTag));
  const digit = (n: number) => () => entryStore.dispatch({ type: 'digit', digit: n });
  return (
    <div className="keypad" role="group" aria-label="Keypad">
      {DIGIT_ROWS.flat().map((n) => (
        <Key key={n} onPress={digit(n)} testId={`key-${n}`}>
          {n}
        </Key>
      ))}
      <Key
        className="key--icon"
        label="Delete digit"
        testId="key-backspace"
        onPress={() => entryStore.dispatch({ type: 'backspace' })}
        onLongPress={() => entryStore.dispatch({ type: 'clear' })}
      >
        <BackspaceGlyph />
      </Key>
      <Key onPress={digit(0)} testId="key-0">
        0
      </Key>
      <Key
        className={`key--check${action === 'none' ? ' is-disabled' : ''}`}
        label={action === 'pickTag' ? 'Save: choose a tag' : 'Save'}
        disabled={action === 'none'}
        testId="key-save"
        onPress={onCheck}
      >
        <CheckGlyph />
      </Key>
    </div>
  );
});

import { useLayoutEffect, useRef } from 'react';
import { canAnimate, direction, rollTo } from './motion';

/**
 * A figure whose changed digits roll when it changes (docs/motion.md T5, I2,
 * H3). The text is in a visually hidden span (what textContent and VoiceOver
 * read); the glyphs beside it are drawn by CSS and aria-hidden. The first
 * value never rolls, and neither does a change made while `quiet` (new
 * content, such as another filter) or while the app is hidden.
 */
export function Roll({
  text,
  value,
  order = 0,
  quiet = false,
  epoch,
  className,
}: {
  readonly text: string;
  /** The signed value behind the text: its direction picks up or down. */
  readonly value: number;
  /** Position in reading order: the roll starts this many --stagger steps later. */
  readonly order?: number;
  readonly quiet?: boolean;
  /** A change only rolls while this stays the same (new content, such as another filter, does not roll). */
  readonly epoch?: unknown;
  readonly className?: string;
}) {
  const glyphs = useRef<HTMLSpanElement>(null);
  const prev = useRef<{ text: string; value: number; epoch: unknown } | null>(null);
  useLayoutEffect(() => {
    const g = glyphs.current;
    if (!g) return;
    const p = prev.current;
    prev.current = { text, value, epoch };
    if (p && p.text === text) return;
    const roll = p !== null && !quiet && p.epoch === epoch && canAnimate();
    rollTo(g, roll ? p.text : null, text, p ? direction(p.value, value) : 1, order);
  }, [text, value, order, quiet, epoch]);
  return (
    <span className={className ? `roll ${className}` : 'roll'}>
      <span className="sr-only">{text}</span>
      <span ref={glyphs} className="roll__g" aria-hidden="true" />
    </span>
  );
}

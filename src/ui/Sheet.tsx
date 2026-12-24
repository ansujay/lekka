// Bottom sheet (phone) and centred dialog (wide). docs/design.md 8.4.
// The panel is laid out once at full height; a detent is a translateY, so
// dragging and snapping only ever touch `transform` (BRIEF 13: 60fps).
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { detentOffsets, rubberBand, settle, type Detent } from './sheetMath';
import { SHEET, springTo } from './spring';

export interface SheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title?: string;
  readonly detents?: readonly Detent[];
  readonly initialDetent?: Detent;
  /** Leading header button text (default "Close"). It calls onClose. */
  readonly closeLabel?: string;
  /** Optional trailing header button, e.g. Save (docs/design.md 8.4: Plain, 600). */
  readonly action?: SheetAction;
  readonly children: ReactNode;
}

export interface SheetAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}

const WIDE = '(min-width: 900px) and (min-height: 500px)';
const REDUCED = '(prefers-reduced-motion: reduce)';
const FOCUSABLE =
  'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';
// S1: presenting is a CSS transition on the sheet spring. Releases and
// dismissals after a drag use the JS spring (spring.ts), which carries the
// flick's velocity; a linear() curve always starts at rest.
const SLOW = 'transform var(--spring-sheet-dur) var(--spring-sheet)';
/** Touches that start on these never drag the sheet: the control owns the drag. */
const NO_DRAG = '[data-sheet-nodrag], input[type="range"]';
/** Unmount even if the spring never reports (a hidden tab pauses rAF). */
const EXIT_MAX_MS = 700;

type Phase = 'closed' | 'enter' | 'open' | 'exit';

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

// Open sheets, bottom to top. Only the top one is interactive; the app
// behind them is inert (focus trap and VoiceOver both stay inside).
const stack: HTMLElement[] = [];
function syncStack(): void {
  stack.forEach((el, i) => {
    el.inert = i < stack.length - 1;
  });
  const app = document.getElementById('root');
  if (app) app.inert = stack.length > 0;
}

// iOS ignores overflow:hidden on body. Fixing the body in place is the
// reliable lock; the scroll position is restored on release.
let locks = 0;
let lockedY = 0;
function lockScroll(): void {
  if (locks++ > 0) return;
  lockedY = window.scrollY;
  const s = document.body.style;
  s.position = 'fixed';
  s.top = `-${lockedY}px`;
  s.left = '0';
  s.right = '0';
  s.overflow = 'hidden';
}
function unlockScroll(): void {
  if (--locks > 0) return;
  const s = document.body.style;
  s.position = s.top = s.left = s.right = s.overflow = '';
  window.scrollTo(0, lockedY);
}

/**
 * Height the panel needs to show its handle and all of its content: the
 * handle, the content's extent and the body's own bottom padding (without the
 * detent offset the body adds to it, which is the current `--sheet-off`, nor
 * the keyboard's height, `--kb`).
 */
function fitHeight(panel: HTMLElement, body: HTMLElement | null): number {
  const handle = panel.querySelector<HTMLElement>('.sheet__handle')?.offsetHeight ?? 0;
  if (!body) return panel.offsetHeight;
  const top = body.getBoundingClientRect().top - body.scrollTop;
  let bottom = 0;
  for (const child of Array.from(body.children)) bottom = Math.max(bottom, child.getBoundingClientRect().bottom - top);
  const style = getComputedStyle(body);
  const off = parseFloat(panel.style.getPropertyValue('--sheet-off')) || 0;
  // Nor the keyboard's room (`--kb`), which is not content.
  const kb = parseFloat(style.getPropertyValue('--kb')) || 0;
  const pad = Math.max(0, parseFloat(style.paddingBottom) - off - kb);
  // `bottom` is measured from the body's top edge, so it already holds its top padding.
  return Math.ceil(handle + bottom + pad);
}

interface DragState {
  startY: number;
  startOffset: number;
  offset: number;
  samples: { t: number; y: number }[];
}

export function Sheet({
  open,
  onClose,
  title,
  detents = ['half', 'full'],
  initialDetent = 'half',
  closeLabel = 'Close',
  action,
  children,
}: SheetProps) {
  const titleId = useId();
  const wide = useMedia(WIDE);
  const [phase, setPhase] = useState<Phase>(open ? 'enter' : 'closed');
  if (open && (phase === 'closed' || phase === 'exit')) setPhase('enter');
  if (!open && (phase === 'enter' || phase === 'open')) setPhase('exit');

  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const detent = useRef<Detent>(initialDetent);
  const drag = useRef<DragState | null>(null);
  /** The running spring, if any, and where it has the panel now. */
  const spring = useRef<{ cancel: () => void; y: number } | null>(null);
  /** Velocity of the drag that asked to close, carried into the dismiss spring. */
  const flick = useRef(0);
  const live = useRef({ open, onClose, wide, detents });
  useLayoutEffect(() => {
    live.current = { open, onClose, wide, detents };
  });

  const geometry = useCallback(() => {
    const p = panelRef.current;
    const full = p?.offsetHeight ?? 0;
    const fit = live.current.detents.includes('fit') && p ? fitHeight(p, bodyRef.current) : full;
    return { full, offsets: detentOffsets(live.current.detents, window.innerHeight, full, fit) };
  }, []);

  const offsetOf = useCallback(
    (d: Detent): number => {
      const { offsets } = geometry();
      return (offsets.find((o) => o.detent === d) ?? offsets[0])?.offset ?? 0;
    },
    [geometry],
  );

  const stopSpring = useCallback(() => {
    spring.current?.cancel();
    spring.current = null;
  }, []);
  useEffect(() => stopSpring, [stopSpring]);

  /**
   * Puts the panel at `y`. Below the lowest detent the scrim thins with the
   * distance to the bottom of the screen (1 − progress × 0.6), so it follows
   * a drag; at or above it the stylesheet's value holds.
   */
  const place = useCallback(
    (y: number) => {
      const p = panelRef.current;
      if (!p) return;
      p.style.transform = `translateY(${y}px)`;
      const scrim = rootRef.current?.querySelector<HTMLElement>('.sheet-scrim');
      if (!scrim) return;
      const { full, offsets } = geometry();
      const lo = offsets[offsets.length - 1]?.offset ?? 0;
      if (y <= lo || full <= lo) scrim.style.opacity = '';
      else scrim.style.opacity = String(Math.max(0, 1 - (0.6 * (y - lo)) / (full - lo)));
    },
    [geometry],
  );

  /** Moves the panel to a detent. `animate` uses the spring; reduced motion never slides. */
  const goTo = useCallback(
    (d: Detent, animate: boolean, velocity?: number) => {
      const p = panelRef.current;
      if (!p || live.current.wide) return;
      stopSpring();
      const { offsets } = geometry();
      const target = (offsets.find((o) => o.detent === d) ?? offsets[0]) ?? { detent: d, offset: 0 };
      detent.current = target.detent;
      p.style.setProperty('--sheet-off', `${target.offset}px`);
      // Under reduced motion the CSS opacity fade must stay in charge: no inline transition.
      const reduced = matchMedia(REDUCED).matches;
      if (velocity !== undefined && animate && !reduced) {
        // S2: a released drag springs on from where it is, at the speed it was let go.
        const from = drag.current?.offset ?? new DOMMatrixReadOnly(getComputedStyle(p).transform).m42;
        p.style.transition = 'none';
        const run = { y: from, cancel: () => undefined as void };
        run.cancel = springTo(from, target.offset, velocity, {
          ...SHEET,
          onUpdate: (y) => {
            run.y = y;
            place(y);
          },
          onDone: () => {
            if (spring.current === run) spring.current = null;
          },
        });
        spring.current = run;
        return;
      }
      p.style.transition = reduced ? '' : animate ? SLOW : 'none';
      place(target.offset);
    },
    [geometry, place, stopSpring],
  );

  // Enter: start below the screen (phone), flush styles, then settle on the detent.
  useLayoutEffect(() => {
    if (phase !== 'enter') return;
    const p = panelRef.current;
    if (!p) return;
    // Return focus to what opened the sheet; if focus was nowhere (a tap on a
    // scrim leaves it on body), to the sheet beneath, if any.
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const below = stack[stack.length - 1]?.querySelector<HTMLElement>('.sheet') ?? null;
    opener.current = active && active !== document.body ? active : below;
    const { full } = geometry();
    const start = detents.includes(initialDetent) ? initialDetent : (detents[0] ?? 'full');
    if (wide) {
      p.style.transform = '';
      p.style.transition = '';
      p.style.removeProperty('--sheet-off');
    } else if (!matchMedia(REDUCED).matches) {
      p.style.transition = 'none';
      p.style.transform = `translateY(${full}px)`;
    }
    void p.offsetHeight;
    if (!wide) goTo(start, true);
    p.focus({ preventScroll: true });
    setPhase('open');
  }, [phase, wide, detents, initialDetent, geometry, goTo]);

  // Exit: slide away on the sheet spring (with the flick's velocity, if a
  // drag dismissed it), restore focus, unmount when 95% of the way down.
  useEffect(() => {
    if (phase !== 'exit') return;
    const p = panelRef.current;
    let t = 0;
    const close = (): void => {
      window.clearTimeout(t);
      setPhase('closed');
    };
    const scrim = rootRef.current?.querySelector<HTMLElement>('.sheet-scrim');
    // The stylesheet fades the scrim out (--dur-fast) from wherever a drag left it.
    if (scrim) scrim.style.opacity = '';
    if (p && !wide && !matchMedia(REDUCED).matches) {
      const from = spring.current?.y ?? new DOMMatrixReadOnly(getComputedStyle(p).transform).m42;
      stopSpring();
      p.style.transition = 'none';
      const end = p.offsetHeight + 20;
      const v = flick.current;
      flick.current = 0;
      const run = { y: from, cancel: () => undefined as void };
      run.cancel = springTo(from, end, v, {
        ...SHEET,
        onUpdate: (y) => {
          run.y = y;
          p.style.transform = `translateY(${y}px)`;
        },
        doneAt: (y) => y >= from + (end - from) * 0.95,
        onDone: close,
      });
      spring.current = run;
      t = window.setTimeout(close, EXIT_MAX_MS);
    } else {
      t = window.setTimeout(close, 260);
    }
    // Only while focus is still in a sheet (or nowhere): when two sheets close
    // together (a question over Edit Transaction), the one beneath may already
    // have given focus back to the screen, and the one above must not take it.
    const back = opener.current;
    const at = document.activeElement;
    const ours = !at || at === document.body || at.closest('.sheet-root') !== null;
    if (back?.isConnected && ours) back.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(t);
      stopSpring();
    };
  }, [phase, wide, stopSpring]);

  // A resize or a switch between phone and wide re-seats the panel. Not the
  // moment it opens: the enter effect has just started the slide to its
  // detent, and re-seating then would end it (S1).
  const seatedWide = useRef<boolean | null>(null);
  useEffect(() => {
    if (phase !== 'open') {
      seatedWide.current = null;
      return;
    }
    const p = panelRef.current;
    if (!p) return;
    const was = seatedWide.current;
    seatedWide.current = wide;
    if (was !== null && was !== wide) {
      if (wide) {
        stopSpring();
        p.style.transform = '';
        p.style.transition = '';
        p.style.removeProperty('--sheet-off');
      } else {
        goTo(detent.current, false);
      }
    }
    const onResize = (): void => goTo(detent.current, false);
    window.addEventListener('resize', onResize);
    // A `fit` sheet follows its content: if a row appears or goes, it springs
    // to the new height (not mid-drag, which owns the panel).
    // Every report is checked (the first one too: content can change in the
    // frame the observer starts, and skipping it left the sheet short), but it
    // only moves when the fitted height really changed. Children swapped in
    // later (a summary replacing "Reading…") are observed as they arrive.
    let ro: ResizeObserver | undefined;
    let mo: MutationObserver | undefined;
    const body = bodyRef.current;
    if (live.current.detents.includes('fit') && body && typeof ResizeObserver === 'function') {
      // Where the panel was last seated (goTo writes it), not a fresh measure.
      const seatedAt = (): number => parseFloat(panelRef.current?.style.getPropertyValue('--sheet-off') ?? '') || 0;
      const refit = (): void => {
        if (detent.current !== 'fit' || drag.current || live.current.wide) return;
        if (Math.abs(offsetOf('fit') - seatedAt()) < 1) return;
        goTo('fit', true);
      };
      ro = new ResizeObserver(refit);
      for (const child of Array.from(body.children)) ro.observe(child);
      mo = new MutationObserver(() => {
        for (const child of Array.from(body.children)) ro?.observe(child);
        refit();
      });
      mo.observe(body, { childList: true });
      // Content that changed between the enter slide and now.
      refit();
    }
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [phase, wide, goTo, stopSpring, offsetOf]);

  // Modal behaviour: stack, scroll lock, Escape, Tab trap.
  const mounted = phase !== 'closed';
  const modal = phase === 'enter' || phase === 'open';
  useEffect(() => {
    const root = rootRef.current;
    if (!modal || !root) return;
    stack.push(root);
    syncStack();
    lockScroll();
    const onKey = (e: KeyboardEvent): void => {
      if (stack[stack.length - 1] !== root) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        live.current.onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const p = panelRef.current;
      if (!p) return;
      const items = [...p.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        e.preventDefault();
        p.focus();
      } else if (e.shiftKey && (document.activeElement === first || document.activeElement === p)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    // iOS rubber-bands the page under the scrim; keep touches off it.
    const onScrimTouch = (e: TouchEvent): void => {
      if (!panelRef.current?.contains(e.target as Node)) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    root.addEventListener('touchmove', onScrimTouch, { passive: false });
    return () => {
      document.removeEventListener('keydown', onKey);
      root.removeEventListener('touchmove', onScrimTouch);
      stack.splice(stack.indexOf(root), 1);
      syncStack();
      unlockScroll();
    };
  }, [modal]);

  // The on-screen keyboard (iOS). It shrinks the visual viewport, not the
  // layout one, so the fixed sheet does not move and a focused field can sit
  // under it; left alone, iOS then pans the whole page, header and all.
  // `--kb` is the keyboard's height: the body gets that much more bottom
  // padding (shell.css), so it has room to scroll a field above the keyboard,
  // and the field is scrolled there inside the body. The panel's transform
  // and detents are never touched. With no keyboard `--kb` is 0px and nothing
  // here changes anything.
  useEffect(() => {
    const root = rootRef.current;
    const body = bodyRef.current;
    const vv = window.visualViewport;
    if (!modal || !root || !body || !vv) return;
    let kb = 0;
    /** A field focused before the keyboard was up: reveal it once the keyboard has opened. */
    let pending: HTMLElement | null = null;
    let pendingTimer = 0;
    let frame = 0;
    const reveal = (el: HTMLElement): void => {
      if (!el.isConnected || !body.contains(el)) return;
      const r = el.getBoundingClientRect();
      const b = body.getBoundingClientRect();
      // The part of the body the user can see: below its top edge, above the keyboard.
      const top = Math.max(b.top, vv.offsetTop);
      const bottom = Math.min(b.bottom, vv.offsetTop + vv.height);
      if (bottom - top < 40) return;
      if (r.top >= top + 8 && r.bottom <= bottom - 8) return;
      body.scrollTop += (r.top + r.bottom) / 2 - (top + bottom) / 2;
    };
    const sync = (): void => {
      // Pinch zoom also shrinks the visual viewport: that is not a keyboard.
      const next = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      if (next !== kb) {
        kb = next;
        root.style.setProperty('--kb', `${kb}px`);
      }
      if (kb > 0 && pending) {
        const el = pending;
        pending = null;
        window.clearTimeout(pendingTimer);
        reveal(el);
      }
    };
    const isField = (t: EventTarget | null): t is HTMLElement =>
      t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    const onFocusIn = (e: FocusEvent): void => {
      if (!isField(e.target) || !body.contains(e.target)) return;
      if (kb > 0) {
        // Keyboard already up (moving between fields): reveal on the next frame.
        const el = e.target;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => reveal(el));
        return;
      }
      pending = e.target;
      window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(() => (pending = null), 1000);
    };
    const onFocusOut = (): void => {
      // iOS may leave the page panned after the keyboard goes. The body is
      // pinned (position: fixed) while a sheet is open, so the right scroll is 0.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (isField(document.activeElement) && body.contains(document.activeElement)) return;
        if (window.scrollY !== 0 && document.body.style.position === 'fixed') window.scrollTo(0, 0);
      });
    };
    root.style.setProperty('--kb', '0px');
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    body.addEventListener('focusin', onFocusIn);
    body.addEventListener('focusout', onFocusOut);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      body.removeEventListener('focusin', onFocusIn);
      body.removeEventListener('focusout', onFocusOut);
      window.clearTimeout(pendingTimer);
      cancelAnimationFrame(frame);
      root.style.setProperty('--kb', '0px');
    };
  }, [modal]);

  // ---- dragging (phone only) ----

  const beginDrag = useCallback(
    (y: number) => {
      const p = panelRef.current;
      if (!p) return;
      // Grab it where it is now, even in the middle of a spring or the opening slide.
      const shown = spring.current?.y ?? new DOMMatrixReadOnly(getComputedStyle(p).transform).m42;
      stopSpring();
      p.style.transition = 'none';
      p.style.transform = `translateY(${shown}px)`;
      const offset = shown;
      drag.current = { startY: y, startOffset: offset, offset, samples: [{ t: performance.now(), y }] };
    },
    [stopSpring],
  );

  const moveDrag = useCallback(
    (y: number) => {
      const d = drag.current;
      const p = panelRef.current;
      if (!d || !p) return;
      const top = geometry().offsets[0]?.offset ?? 0;
      d.offset = Math.max(rubberBand(d.startOffset + (y - d.startY), top), -80);
      place(d.offset);
      const now = performance.now();
      d.samples.push({ t: now, y });
      while (d.samples.length > 2 && now - (d.samples[0] as { t: number }).t > 100) d.samples.shift();
    },
    [geometry, place],
  );

  const endDrag = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    const a = d.samples[0];
    const b = d.samples[d.samples.length - 1];
    const dt = a && b ? b.t - a.t : 0;
    // Held still before release (no move for 100 ms): no flick, settle on position.
    const held = b ? performance.now() - b.t > 100 : true;
    // A floor on dt keeps two near-simultaneous events from reading as an absurd speed.
    const velocity = a && b && !held ? ((b.y - a.y) / Math.max(dt, 16)) * 1000 : 0;
    const { full, offsets } = geometry();
    const r = settle(d.offset, velocity, offsets, full);
    if (r === 'dismiss') {
      drag.current = null;
      // The dismiss spring starts at the panel's place, at the flick's speed.
      spring.current = { y: d.offset, cancel: () => undefined };
      flick.current = Math.max(0, velocity);
      live.current.onClose();
      // If the owner keeps the sheet open (for example, it is busy), come back.
      setTimeout(() => {
        if (live.current.open) {
          flick.current = 0;
          goTo(detent.current, true);
        }
      }, 60);
    } else {
      goTo(r.detent, true, velocity);
      drag.current = null;
    }
  }, [geometry, goTo]);

  const onHandleDown = (e: React.PointerEvent): void => {
    if (wide || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    beginDrag(e.clientY);
  };

  // Touches that start in the content: pulling down at scrollTop 0 drags the
  // sheet, and pulling up below the top detent expands it. Native listeners
  // because touchmove must be non-passive to cancel the scroll.
  useEffect(() => {
    const body = bodyRef.current;
    if (!mounted || !body) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let active = false;
    const onStart = (e: TouchEvent): void => {
      active = false;
      // A control that owns its own drag (a tag's reorder handle, a slider)
      // keeps the touch: the sheet must not move under it.
      const own = e.target instanceof Element && e.target.closest(NO_DRAG) !== null;
      tracking = !own && !live.current.wide && e.touches.length === 1 && body.scrollTop <= 0;
      startX = e.touches[0]?.clientX ?? 0;
      startY = e.touches[0]?.clientY ?? 0;
    };
    const onMove = (e: TouchEvent): void => {
      const y = e.touches[0]?.clientY ?? 0;
      if (tracking && !active) {
        const dx = (e.touches[0]?.clientX ?? 0) - startX;
        const dy = y - startY;
        const top = geometry().offsets[0]?.offset ?? 0;
        // Only a mostly vertical move is the sheet's; a sideways one is the content's.
        if (Math.abs(dy) <= Math.abs(dx)) {
          if (Math.abs(dx) > 6) tracking = false;
        } else if (dy > 6 && body.scrollTop <= 0) active = true;
        else if (dy < -6 && offsetOf(detent.current) > top + 1) active = true;
        else if (dy < -6) tracking = false;
        if (active) beginDrag(y);
      }
      if (active && e.cancelable) {
        e.preventDefault();
        moveDrag(y);
      }
    };
    const onEnd = (): void => {
      if (active) endDrag();
      active = false;
      tracking = false;
    };
    body.addEventListener('touchstart', onStart, { passive: true });
    body.addEventListener('touchmove', onMove, { passive: false });
    body.addEventListener('touchend', onEnd);
    body.addEventListener('touchcancel', onEnd);
    return () => {
      body.removeEventListener('touchstart', onStart);
      body.removeEventListener('touchmove', onMove);
      body.removeEventListener('touchend', onEnd);
      body.removeEventListener('touchcancel', onEnd);
    };
  }, [mounted, geometry, offsetOf, beginDrag, moveDrag, endDrag]);

  if (phase === 'closed') return null;
  return createPortal(
    // While it slides away the sheet is no longer modal: `.sheet-root[data-phase='exit']`
    // in shell.css stops it swallowing a tap meant for the screen beneath (BRIEF 7.1).
    <div ref={rootRef} className="sheet-root" data-phase={phase}>
      <div className="sheet-scrim" onClick={onClose} />
      <div
        ref={panelRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : 'Dialog'}
        tabIndex={-1}
      >
        <div
          className="sheet__handle"
          onPointerDown={onHandleDown}
          onPointerMove={(e) => drag.current && moveDrag(e.clientY)}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div className="sheet__grabber" aria-hidden="true" />
          <div className="sheet__header">
            <button type="button" className="btn-plain" onClick={onClose}>
              {closeLabel}
            </button>
            {title ? <h2 id={titleId}>{title}</h2> : <span />}
            {action ? (
              <button
                type="button"
                className="btn-plain btn-plain--strong sheet__action"
                aria-disabled={action.disabled ? 'true' : undefined}
                onClick={() => {
                  if (!action.disabled) action.onClick();
                }}
              >
                {action.label}
              </button>
            ) : (
              <span />
            )}
          </div>
        </div>
        <div ref={bodyRef} className="sheet__body">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Pages pushed inside the Settings tab (docs/design.md 8.16, docs/motion.md
// N6, N7). A row with a chevron pushes a page over the Settings root: the
// page slides in from the trailing edge while the root drifts a third of the
// way out under a dim, and "‹ Settings", Escape, an edge swipe or tapping the
// Settings tab again pops it back.
//
// The page scrolls the document, as every screen does. Whichever page the
// document's offset does not belong to is frozen: a fixed layer showing its
// own content at the offset it was left at (`--freeze-y`). While a page is
// shown the root is frozen and hidden under it; during a push or pop both are
// frozen and a spacer holds the document's height, so nothing scrolls under
// the move and the tab bar keeps its state.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import './stack.css';
import { onPopRequest, setSubpageState, subpageState, type SubpageId } from '../../state/subpage';
import { ChevronBack } from '../../ui/icons';
import { ms, play, reducedMotion, token } from '../../ui/motion';
import { SHEET, springTo } from '../../ui/spring';
import { jumpScroll, rememberScrollAt } from '../../ui/scrollMemory';

/**
 * idle: the root, nothing pushed. push / pop: animating. page: the page is
 * shown and owns the scroll. drag: an edge swipe is moving the page.
 */
type Phase = 'idle' | 'push' | 'page' | 'pop' | 'drag';

/** A swipe that starts this close to the leading edge pops the page. */
const EDGE = 24;
/** How far the root sits out to the leading side under a page (of the width). */
const PARALLAX = 0.3;
/** A release beyond this share of the width completes the pop... */
const COMPLETE_AT = 1 / 3;
/** ...as does a rightward flick at least this fast (px/s). */
const FLICK = 500;
/** Touches on these own their drag (a tag's reorder handle). */
const NO_DRAG = '[data-sheet-nodrag], input[type="range"]';
/** Finish a pop or push even if rAF stalls (a hidden page pauses it). */
const SETTLE_MAX_MS = 900;

export interface PageDef {
  readonly title: string;
  readonly content: ReactNode;
}

export type Push = (id: SubpageId) => void;

export function SettingsStack({
  root: Root,
  page: describe,
}: {
  /** The Settings root; `push` opens a page from a row marked `data-push={id}`. */
  readonly root: ComponentType<{ readonly push: Push }>;
  readonly page: (id: SubpageId) => PageDef;
}) {
  const init = subpageState();
  const [page, setPage] = useState<SubpageId | null>(init.page);
  const [phase, setPhase] = useState<Phase>(init.page ? 'page' : 'idle');
  const live = useRef(phase);
  useLayoutEffect(() => {
    live.current = phase;
  }, [phase]);

  /** Offsets the frozen layers show: the root's (kept while a page is up) and the page's. */
  const rootY = useRef(init.rootY);
  const pageY = useRef(0);
  /** The document's height held while both layers are frozen. */
  const hold = useRef(0);
  /** The same three, as last committed for rendering (the refs are what the handlers read). */
  const [geo, setGeo] = useState({ rootY: init.rootY, pageY: 0, hold: 0 });
  const freeze = useCallback(() => {
    setGeo({ rootY: rootY.current, pageY: pageY.current, hold: hold.current });
  }, []);
  /** Where the document scrolls to once the next phase is on screen. */
  const scrollTo = useRef<number | null>(null);
  /** Focus goes here once the next phase is on screen. */
  const focusNext = useRef<'title' | SubpageId | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const dimRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const running = useRef<{ cancel: () => void } | null>(null);

  const stop = useCallback(() => {
    running.current?.cancel();
    running.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  /**
   * Ends any edit in progress on the page (a tag name being typed), so it is
   * committed before the page goes: iOS does not blur a field when a button
   * is tapped or a swipe starts, and WebKit fires no blur for a focused node
   * that is removed. Blurring also starts the keyboard's dismissal before
   * the layers freeze; whether iOS's own pan back is done by then is not
   * known (verification.md, device check 14).
   */
  const endEdits = useCallback(() => {
    const a = document.activeElement;
    if (a instanceof HTMLElement && pageRef.current?.contains(a) && a !== titleRef.current) a.blur();
  }, []);

  // Leaving the tab in the middle of a move: the shell has just remembered
  // the document's offset, which then belongs to neither page. Remember
  // where the page that will be shown on return should be instead.
  useEffect(
    () => () => {
      const ph = live.current;
      if (ph !== 'push' && ph !== 'pop' && ph !== 'drag') return;
      const { page: next } = subpageState();
      rememberScrollAt('settings', next === null ? rootY.current : ph === 'push' ? 0 : pageY.current);
    },
    [],
  );

  const push = useCallback<Push>((id) => {
    if (live.current !== 'idle') return;
    live.current = 'push';
    rootY.current = window.scrollY;
    pageY.current = 0;
    hold.current = document.documentElement.scrollHeight;
    focusNext.current = 'title';
    setSubpageState({ page: id, rootY: rootY.current });
    freeze();
    setPage(id);
    setPhase('push');
  }, [freeze]);

  const popped = useCallback(() => {
    if (page) focusNext.current = page;
    scrollTo.current = rootY.current;
    setSubpageState({ page: null, rootY: 0 });
    setPage(null);
    setPhase('idle');
  }, [page]);

  const pop = useCallback(() => {
    endEdits();
    // A pop during the push or a swipe turns it round from where the layers
    // have got to (both are already frozen). During a pop there is nothing
    // more to do.
    if (live.current === 'push' || live.current === 'drag') {
      stop();
      live.current = 'pop';
      setSubpageState({ page: null, rootY: rootY.current });
      setPhase('pop');
      return;
    }
    if (live.current !== 'page') return;
    live.current = 'pop';
    pageY.current = window.scrollY;
    hold.current = document.documentElement.scrollHeight;
    setSubpageState({ page: null, rootY: rootY.current });
    freeze();
    setPhase('pop');
  }, [freeze, endEdits, stop]);

  useEffect(() => onPopRequest(pop), [pop]);

  /** Puts the layers where a pop `x` px along (0: the page fully shown) has them. */
  const place = useCallback((x: number) => {
    const p = pageRef.current;
    const r = rootRef.current;
    const w = p?.offsetWidth ?? 1;
    const t = Math.min(1, Math.max(0, x / w));
    if (p) p.style.transform = `translateX(${x}px)`;
    if (r) r.style.transform = `translateX(${-PARALLAX * w * (1 - t)}px)`;
    if (dimRef.current) dimRef.current.style.opacity = String(1 - t);
  }, []);

  const clearPlace = useCallback(() => {
    for (const el of [pageRef.current, rootRef.current, dimRef.current]) {
      if (!el) continue;
      el.style.transform = '';
      el.style.opacity = '';
      el.getAnimations().forEach((a) => a.cancel());
    }
  }, []);

  // Each phase, once on screen: put the document where it belongs, move
  // focus, and run the move.
  useLayoutEffect(() => {
    if (phase === 'idle' || phase === 'page') {
      stop();
      clearPlace();
      if (scrollTo.current !== null) jumpScroll(scrollTo.current);
      scrollTo.current = null;
      const f = focusNext.current;
      focusNext.current = null;
      if (f === 'title') titleRef.current?.focus({ preventScroll: true });
      else if (f) rootRef.current?.querySelector<HTMLElement>(`[data-push="${f}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (phase === 'drag') return;
    const p = pageRef.current;
    const r = rootRef.current;
    const dim = dimRef.current;
    if (!p || !r || !dim) return;
    const enter = phase === 'push';
    if (enter && focusNext.current === 'title') {
      focusNext.current = null;
      titleRef.current?.focus({ preventScroll: true });
    }
    const done = (): void => {
      window.clearTimeout(timer);
      if (enter) {
        scrollTo.current = 0;
        setPhase('page');
      } else popped();
    };
    const timer = window.setTimeout(done, SETTLE_MAX_MS);
    const w = p.offsetWidth;
    // Interrupted (a pop during the push, or during a swipe): each layer starts from where it
    // is now, read before the running moves are cancelled.
    const els = [p, r, dim];
    const busy = els.some((el) => el.getAnimations().length > 0 || el.style.transform !== '' || el.style.opacity !== '');
    const at = busy ? els.map((el) => getComputedStyle(el)) : null;
    const nowT = (i: number, fallback: string): string => {
      const t = at?.[i]?.transform;
      return t && t !== 'none' ? t : fallback;
    };
    const nowO = (i: number, fallback: string): string => at?.[i]?.opacity ?? fallback;
    const fromPage = nowT(0, 'translateX(0px)');
    const fromRoot = nowT(1, `translateX(${-PARALLAX * w}px)`);
    const fromDim = nowO(2, '1');
    const fromFade = nowO(0, '1');
    if (busy) els.forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
    // With motion, the layers spring on from the values read above. Reduced
    // motion only fades: a page a finger left part-way stays where it is and
    // fades from there, the root under it is put back at rest at once (a cut,
    // not a slide), and its dim fades with the page.
    if (busy && !reducedMotion()) clearPlace();
    if (busy && reducedMotion()) r.style.transform = '';
    const o: KeyframeAnimationOptions = reducedMotion()
      ? { duration: ms('dur-fade'), easing: 'linear', fill: 'forwards' }
      : { duration: ms('spring-sheet-dur'), easing: token('spring-sheet'), fill: 'forwards' };
    let main: Animation | null;
    if (reducedMotion()) {
      // RM: the page crossfades over the root, which stays where it is.
      main = play(p, enter ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: fromFade }, { opacity: 0 }], o);
      if (!enter && busy) play(dim, [{ opacity: fromDim }, { opacity: 0 }], o);
    } else {
      const shown = 'translateX(0px)';
      const away = `translateX(${w}px)`;
      const under = `translateX(${-PARALLAX * w}px)`;
      main = play(p, enter ? [{ transform: away }, { transform: shown }] : [{ transform: fromPage }, { transform: away }], o);
      play(r, enter ? [{ transform: shown }, { transform: under }] : [{ transform: fromRoot }, { transform: shown }], o);
      play(dim, enter ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: fromDim }, { opacity: 0 }], o);
    }
    if (main) main.onfinish = done;
    else done();
    running.current = {
      cancel: () => {
        window.clearTimeout(timer);
        if (main) main.onfinish = null;
      },
    };
    return () => {
      window.clearTimeout(timer);
      if (main) main.onfinish = null;
    };
  }, [phase, stop, clearPlace, popped]);

  // Escape pops, also during the push or a swipe (not while a sheet is open:
  // the sheet takes it, and the app is inert then).
  useEffect(() => {
    if (phase !== 'page' && phase !== 'push' && phase !== 'drag') return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.getElementById('root')?.inert) return;
      // Nor from under an alert (a failed save, StorageAlert).
      if (document.querySelector('[role="alertdialog"]')) return;
      // Hidden under the import flow.
      if (!pageRef.current || pageRef.current.getClientRects().length === 0) return;
      e.preventDefault();
      pop();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [phase, pop]);

  // Edge swipe: a drag from the leading edge pulls the page off and follows
  // the finger; released past a third of the width or flicked, it pops, else
  // it springs back. The page layer is `touch-action: pan-y`, so a sideways
  // move is never the browser's and stays cancelable; a mostly vertical one
  // is left to scroll.
  useEffect(() => {
    const el = pageRef.current;
    if (!el || phase !== 'page') return;
    /** The finger being followed (Touch.identifier), from touchstart to its end. */
    let id: number | null = null;
    let active = false;
    let startX = 0;
    let startY = 0;
    let x = 0;
    let samples: { t: number; x: number }[] = [];
    const ours = (list: TouchList): Touch | null => {
      for (let i = 0; i < list.length; i++) if (list[i]?.identifier === id) return list[i] ?? null;
      return null;
    };
    /**
     * A new touch while a swipe is held, but the followed finger is no longer
     * down: its end was never heard (touch events of a node removed mid-drag
     * do not reach the document). Settle now rather than stay mid-drag.
     */
    const missedEnd = (e: TouchEvent): void => {
      if (!active || ours(e.touches)) return;
      active = false;
      id = null;
      settle(false);
    };
    const onStart = (e: TouchEvent): void => {
      missedEnd(e);
      // Another finger while one is followed changes nothing.
      if (id !== null && ours(e.touches)) return;
      id = null;
      active = false;
      const t = e.changedTouches[0];
      if (!t || e.touches.length !== 1 || live.current !== 'page') return;
      const left = el.getBoundingClientRect().left;
      if (t.clientX - left > EDGE) return;
      // What is really under the finger: a touch can be retargeted to a
      // control nearby (Chromium's touch adjustment), and only a touch that
      // starts on the control itself is the control's.
      const under = document.elementFromPoint(t.clientX, t.clientY);
      if (under?.closest(NO_DRAG)) return;
      id = t.identifier;
      startX = t.clientX;
      startY = t.clientY;
    };
    const onMove = (e: TouchEvent): void => {
      if (id === null) return;
      const t = ours(e.touches);
      if (!t) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (!active) {
        if (Math.abs(dy) > 6 && Math.abs(dy) >= Math.abs(dx)) {
          id = null;
          return;
        }
        if (dx <= 6 || dx < Math.abs(dy) || live.current !== 'page') return;
        active = true;
        endEdits();
        live.current = 'drag';
        pageY.current = window.scrollY;
        hold.current = document.documentElement.scrollHeight;
        // Both layers frozen before the first frame moves them.
        flushSync(() => {
          freeze();
          setPhase('drag');
        });
      }
      // Popped some other way meanwhile (the Settings tab): the finger no longer moves anything.
      if (live.current !== 'drag') return;
      if (e.cancelable) e.preventDefault();
      x = Math.max(0, t.clientX - startX);
      place(x);
      // The touch's own time, not the time it is handled: a busy moment must
      // not make a quick flick look slow.
      const now = e.timeStamp;
      samples.push({ t: now, x });
      while (samples.length > 2 && now - (samples[0] as { t: number }).t > 100) samples.shift();
    };
    /** Lets the page go: on to the pop or back, by position and speed; a cancelled touch always goes back. */
    const settle = (cancelled: boolean, at = performance.now()): void => {
      const a = samples[0];
      const b = samples[samples.length - 1];
      samples = [];
      if (live.current !== 'drag') return;
      const held = b ? at - b.t > 100 : true;
      const v = a && b && !held ? ((b.x - a.x) / Math.max(b.t - a.t, 16)) * 1000 : 0;
      const w = el.offsetWidth;
      const complete = !cancelled && (v > FLICK || (x > w * COMPLETE_AT && v > -FLICK));
      if (complete) setSubpageState({ page: null, rootY: rootY.current });
      const finish = (): void => {
        if (complete) popped();
        else {
          scrollTo.current = pageY.current;
          setPhase('page');
        }
      };
      if (reducedMotion()) {
        finish();
        return;
      }
      stop();
      const to = complete ? w : 0;
      const run = { cancel: () => undefined as void };
      run.cancel = springTo(x, to, v, {
        ...SHEET,
        onUpdate: place,
        doneAt: (y) => (complete ? y >= w * 0.98 : y <= 1),
        onDone: finish,
      });
      running.current = run;
    };
    // On the document, where a touch's end arrives while its node is still
    // in the page. The end of a touch whose node was removed mid-drag never
    // arrives; the next touch anywhere settles it (missedEnd), and Escape or
    // the Settings tab still pop.
    const onEnd = (e: TouchEvent): void => {
      if (id === null) return;
      if (ours(e.touches)) return; // another finger lifted
      id = null;
      if (!active) return;
      active = false;
      settle(e.type === 'touchcancel', e.timeStamp);
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchstart', missedEnd, { passive: true });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchstart', missedEnd);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
    // The listeners stay through the drag phase (the touch is still going); re-armed on 'page'.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, phase === 'page' || phase === 'drag']);

  const moving = phase === 'push' || phase === 'pop' || phase === 'drag';
  const def = page ? describe(page) : null;
  const frozen = (y: number): CSSProperties => ({ ['--freeze-y' as string]: `${-y}px` });
  return (
    <div className="stack">
      <div
        ref={rootRef}
        className={`stack__layer stack__root${page ? ' is-frozen' : ''}${phase === 'page' ? ' is-covered' : ''}`}
        style={page ? frozen(geo.rootY) : undefined}
        inert={phase !== 'idle'}
      >
        <Root push={push} />
        <div ref={dimRef} className="stack__dim" aria-hidden="true" />
      </div>
      {page && def && (
        <div
          ref={pageRef}
          className={`stack__layer stack__page${moving ? ' is-frozen' : ''}`}
          style={moving ? frozen(geo.pageY) : undefined}
          inert={phase === 'pop'}
        >
          <section className="screen subpage" aria-labelledby={`subpage-${page}`}>
            <PageBar title={def.title} titleId={`subpage-${page}`} titleRef={titleRef} onBack={pop} />
            <div className="subpage__body">{def.content}</div>
          </section>
        </div>
      )}
      {moving && <div className="stack__hold" style={{ height: `${geo.hold}px` }} aria-hidden="true" />}
    </div>
  );
}

/**
 * The pushed page's bar: "‹ Settings" leading, the title centred. Fixed on
 * phone, transparent at rest; once content scrolls under it, it turns to
 * glass (iOS's scroll-edge look). On wide it is the page's header row.
 */
function PageBar({
  title,
  titleId,
  titleRef,
  onBack,
}: {
  readonly title: string;
  readonly titleId: string;
  readonly titleRef: React.RefObject<HTMLHeadingElement | null>;
  readonly onBack: () => void;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    const s = sentinel.current;
    const bar = barRef.current;
    if (!s || !bar || !('IntersectionObserver' in window)) return;
    const height = Math.round(bar.getBoundingClientRect().height);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry) setUnder(!entry.isIntersecting && entry.boundingClientRect.top < height);
      },
      { rootMargin: `-${height}px 0px 0px 0px`, threshold: 0 },
    );
    io.observe(s);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <header ref={barRef} className={`subpage-bar${under ? ' is-under' : ''}`}>
        <span className="subpage-bar__bg glass glass--flat" aria-hidden="true" />
        <button type="button" className="btn-plain subpage-bar__back" aria-label="Back to Settings" onClick={onBack}>
          <ChevronBack className="subpage-bar__chev" />
          <span>Settings</span>
        </button>
        <h1 id={titleId} ref={titleRef} className="subpage-bar__title" tabIndex={-1}>
          {title}
        </h1>
        <span />
      </header>
      <div ref={sentinel} className="subpage__sentinel" aria-hidden="true" />
    </>
  );
}

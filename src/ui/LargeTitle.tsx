import { useEffect, useRef, useState, type ReactNode } from 'react';
import { reducedMotion } from './motion';

/** Large title that scrolls away; a compact glass bar fades its inline title in
 *  once the large one has passed under it (phone). On wide screens the bar is
 *  hidden and the title is a plain header. `trailing` holds round action
 *  buttons: fixed in the action row on phone (they stay while the title
 *  scrolls away), at the end of the title row on wide. `compactTitle`, when
 *  given, replaces the title in the collapsed bar (History shows the period
 *  on screen). The bar is aria-hidden, so its text changing is never read
 *  out; the h1 stays the screen's name. */
export function LargeTitle({
  title,
  trailing,
  compactTitle,
}: {
  readonly title: string;
  readonly trailing?: ReactNode;
  readonly compactTitle?: string | null | undefined;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const bar = barRef.current;
    const heading = titleRef.current;
    if (!bar || !heading || !('IntersectionObserver' in window)) return;
    const height = Math.round(bar.getBoundingClientRect().height);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry) setCollapsed(!entry.isIntersecting && entry.boundingClientRect.top < height);
      },
      { rootMargin: `-${height}px 0px 0px 0px`, threshold: 0 },
    );
    io.observe(heading);
    return () => io.disconnect();
  }, []);

  // N4: pulled down past the top (iOS rubber-band, scrollY < 0), the large
  // title grows from its left edge in proportion to the pull, up to 1.06.
  useEffect(() => {
    const heading = titleRef.current;
    if (!heading) return;
    let frame = 0;
    let stretched = false;
    const update = (): void => {
      frame = 0;
      const y = window.scrollY;
      if (y < 0 && !reducedMotion()) {
        heading.style.transform = `scale(${1 + Math.min(0.06, -y / 1200)})`;
        stretched = true;
      } else if (stretched) {
        heading.style.transform = '';
        stretched = false;
      }
    };
    const onScroll = (): void => {
      if (!frame && (window.scrollY < 0 || stretched)) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <div ref={barRef} className={`navbar${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">
        <span className="navbar__bg glass glass--flat" />
        <span className="navbar__title" data-testid="navbar-title">
          {(collapsed && compactTitle) || title}
        </span>
      </div>
      <header className="large-title">
        <h1 ref={titleRef}>{title}</h1>
        {trailing && <div className="large-title__actions">{trailing}</div>}
      </header>
    </>
  );
}

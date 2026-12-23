import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Large title that scrolls away; a compact glass bar fades its inline title in
 *  once the large one has passed under it (phone). On wide screens the bar is
 *  hidden and the title is a plain header. `trailing` holds round action
 *  buttons: fixed in the action row on phone (they stay while the title
 *  scrolls away), at the end of the title row on wide. */
export function LargeTitle({ title, trailing }: { readonly title: string; readonly trailing?: ReactNode }) {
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

  return (
    <>
      <div ref={barRef} className={`navbar${collapsed ? ' glass glass--flat is-collapsed' : ''}`} aria-hidden="true">
        <span className="navbar__title">{title}</span>
      </div>
      <header className="large-title">
        <h1 ref={titleRef}>{title}</h1>
        {trailing && <div className="large-title__actions">{trailing}</div>}
      </header>
    </>
  );
}

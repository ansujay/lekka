import { useEffect, useId, type ReactNode } from 'react';

interface SheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/** Stub. Phase 4 adds detents, drag-to-dismiss, focus trap and the wide dialog. */
export function Sheet({ open, title, onClose, children }: SheetProps) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-scrim" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__grabber" aria-hidden="true" />
        <div className="sheet__header">
          <button type="button" className="btn-plain" onClick={onClose}>
            Close
          </button>
          <h2 id={titleId}>{title}</h2>
          <span />
        </div>
        <div className="sheet__body">{children}</div>
      </div>
    </div>
  );
}

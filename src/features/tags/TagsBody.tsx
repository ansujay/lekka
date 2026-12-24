// The tag editor (BRIEF 7.2): add, rename, set emoji, reorder, archive /
// restore, and permanently delete tags that nothing uses. Every change goes
// through the state actions, so it is in memory at once and durable when the
// promise settles. Shown in the Tags sheet (Edit Tags on Transactions) and on
// the Expense Tags / Income Tags pages pushed in Settings: it lays out and
// scrolls the same in either.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import './tags.css';
import { archivedTags, chipTags, findTagByName, normalizeTagName } from '../../core/tags';
import type { Kind, Tag } from '../../core/types';
import { useApp, useAppState } from '../../state/react';
import { dropIndex, moveItem, pickEmoji, shiftFor } from './tagMath';

/** The write is already in memory; a failed durable write is reported app-wide. */
function settled(p: Promise<unknown>): void {
  p.catch(() => undefined);
}

interface DragState {
  readonly id: string;
  readonly from: number;
  readonly startY: number;
  readonly dy: number;
  readonly over: number;
  readonly rowH: number;
}

export function TagsBody({ kind }: { readonly kind: Kind }) {
  const app = useApp();
  const tags = useAppState((s) => s.dataset.tags);
  const entries = useAppState((s) => s.dataset.entries);
  const series = useAppState((s) => s.dataset.series);
  const active = useMemo(() => chipTags(tags, kind), [tags, kind]);
  const archived = useMemo(() => archivedTags(tags, kind), [tags, kind]);
  // Same rule as core canDeleteTag: only LIVE entries and series count. A tag
  // used only by soft-deleted records may be deleted.
  const used = useMemo(() => {
    const ids = new Set<string>();
    for (const e of entries) if (e.deletedAt === undefined) ids.add(e.tagId);
    for (const s of series) if (s.deletedAt === undefined) ids.add(s.tagId);
    return ids;
  }, [entries, series]);

  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [announce, setAnnounce] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const handles = useRef(new Map<string, HTMLElement>());
  const fieldId = useId();
  const hintId = useId();

  const say = (text: string): void => setAnnounce(text);

  const add = (): void => {
    const clean = normalizeTagName(name);
    if (clean === '') return;
    const dup = findTagByName(tags, kind, clean);
    if (dup) {
      setMessage(
        dup.archivedAt !== undefined
          ? `“${dup.name}” is archived. Restore it below.`
          : `A tag named “${dup.name}” already exists.`,
      );
      if (dup.archivedAt !== undefined) setShowArchived(true);
      return;
    }
    try {
      settled(app.addTag({ name: clean, kind }));
      setName('');
      setMessage('');
      say(`Added ${clean}`);
    } catch {
      setMessage('Could not add the tag.');
    }
  };

  const renameTag = (tag: Tag, raw: string): string | null => {
    const clean = normalizeTagName(raw);
    if (clean === '' || clean === tag.name) return null;
    const dup = findTagByName(tags, kind, clean);
    if (dup && dup.id !== tag.id) return `A tag named “${dup.name}” already exists.`;
    settled(app.editTag(tag.id, { name: clean }));
    say(`Renamed to ${clean}`);
    return null;
  };

  /**
   * A draft name left in a row that is going away (no blur, nothing to show
   * an error in). Checked against the state as it is now: a tag archived or
   * deleted meanwhile, an empty or unchanged name, or a duplicate writes
   * nothing. Never throws: it runs in an unmount cleanup.
   */
  const renameLeftover = (id: string, raw: string): void => {
    try {
      const now = app.getState().dataset.tags;
      const tag = now.find((t) => t.id === id);
      if (!tag || tag.archivedAt !== undefined || tag.deletedAt !== undefined) return;
      const clean = normalizeTagName(raw);
      if (clean === '' || clean === tag.name) return;
      const dup = findTagByName(now, kind, clean);
      if (dup && dup.id !== id) return;
      settled(app.editTag(id, { name: clean }));
    } catch {
      // Nothing to report to: the row is gone. The name stays as it was.
    }
  };

  const setEmoji = (tag: Tag, raw: string): void => {
    const r = pickEmoji(raw);
    if (r.kind === 'invalid') return;
    const emoji = r.kind === 'emoji' ? r.value : '';
    if ((tag.emoji ?? '') === emoji) return;
    settled(app.editTag(tag.id, { emoji }));
    say(emoji ? `Emoji for ${tag.name} set` : `Emoji for ${tag.name} cleared`);
  };

  const commitOrder = (from: number, to: number): void => {
    if (from === to) return;
    const moved = active[from];
    if (!moved) return;
    settled(
      app.reorderTags(
        kind,
        moveItem(
          active.map((t) => t.id),
          from,
          to,
        ),
      ),
    );
    say(`${moved.name} moved to position ${to + 1} of ${active.length}`);
  };

  const keyMove = (e: KeyboardEvent, index: number): void => {
    const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const to = index + dir;
    if (to < 0 || to >= active.length) return;
    const id = active[index]?.id;
    commitOrder(index, to);
    // The row keeps its identity (keyed), but make sure the focus stays on its handle.
    requestAnimationFrame(() => (id ? handles.current.get(id) : undefined)?.focus());
  };

  const dragDown = (e: PointerEvent<HTMLElement>, id: string, index: number): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const li = e.currentTarget.closest('li');
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, from: index, startY: e.clientY, dy: 0, over: index, rowH: li?.offsetHeight ?? 52 });
  };
  const dragMove = (e: PointerEvent<HTMLElement>): void => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    setDrag({ ...drag, dy, over: dropIndex(drag.from, dy, drag.rowH, active.length) });
  };
  const dragEnd = (): void => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    commitOrder(d.from, d.over);
  };

  const archive = (tag: Tag): void => {
    settled(app.archiveTag(tag.id));
    say(`${tag.name} archived`);
    listRef.current?.focus({ preventScroll: true });
  };
  const restore = (tag: Tag): void => {
    settled(app.unarchiveTag(tag.id));
    say(`${tag.name} restored`);
  };
  const remove = (tag: Tag): void => {
    setConfirmId(null);
    try {
      settled(app.deleteTag(tag.id));
      say(`${tag.name} deleted`);
    } catch {
      setMessage(`“${tag.name}” is in use and cannot be deleted.`);
    }
  };

  return (
    <div className="tags">
      <form
        className="tags__add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label className="sr-only" htmlFor={fieldId}>
          New Tag Name
        </label>
        <input
          id={fieldId}
          className="text-input text-input--quiet"
          type="text"
          placeholder="Add a tag"
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          maxLength={40}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setMessage('');
          }}
        />
        <button type="submit" className="btn btn--primary" disabled={normalizeTagName(name) === ''}>
          Add
        </button>
      </form>
      <p className="tags__message" role="alert">
        {message}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      <p className="sr-only" id={hintId}>
        Use the up and down arrow keys to move this tag.
      </p>

      {active.length === 0 ? (
        <p className="tags__empty">No tags yet. Add one above.</p>
      ) : (
        <ul className="group tags__list" ref={listRef} tabIndex={-1} aria-label={kind === 'expense' ? 'Expense Tags' : 'Income Tags'}>
          {active.map((tag, i) => {
            const shift = drag ? shiftFor(i, drag.from, drag.over) : 0;
            const dragging = drag?.id === tag.id;
            return (
              <TagRow
                key={tag.id}
                tag={tag}
                kind={kind}
                position={i + 1}
                count={active.length}
                hintId={hintId}
                dragging={dragging}
                offset={dragging ? (drag?.dy ?? 0) : shift * (drag?.rowH ?? 0)}
                registerHandle={(el) => {
                  if (el) handles.current.set(tag.id, el);
                  else handles.current.delete(tag.id);
                }}
                onRename={(raw) => renameTag(tag, raw)}
                onLeave={(raw) => renameLeftover(tag.id, raw)}
                onEmoji={(raw) => setEmoji(tag, raw)}
                onArchive={() => archive(tag)}
                onHandleKey={(e) => keyMove(e, i)}
                onHandleDown={(e) => dragDown(e, tag.id, i)}
                onHandleMove={dragMove}
                onHandleUp={dragEnd}
                onError={setMessage}
                onKeyMove={(e) => keyMove(e, i)}
              />
            );
          })}
        </ul>
      )}

      {archived.length > 0 && (
        <section className="tags__archived">
          <button
            type="button"
            className="tags__toggle"
            aria-expanded={showArchived}
            aria-controls="tags-archived-list"
            onClick={() => setShowArchived((v) => !v)}
          >
            <span className={`tags__chevron${showArchived ? ' is-open' : ''}`} aria-hidden="true" />
            Archived ({archived.length})
          </button>
          {showArchived && (
            <>
              <ul className="group" id="tags-archived-list">
                {archived.map((tag) => (
                  <li key={tag.id} className="group__row tag-row tag-row--archived">
                    <span className="tag-row__emoji-static" aria-hidden="true">
                      {tag.emoji ?? ''}
                    </span>
                    <span className="tag-row__name-static">{tag.name}</span>
                    {confirmId === tag.id ? (
                      <span className="tag-row__actions">
                        <button type="button" className="tag-action" onClick={() => setConfirmId(null)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="tag-action tag-action--destructive"
                          aria-label={`Confirm Delete ${tag.name}`}
                          onClick={() => remove(tag)}
                        >
                          Delete
                        </button>
                      </span>
                    ) : (
                      <span className="tag-row__actions">
                        <button
                          type="button"
                          className="tag-action"
                          aria-label={`Restore ${tag.name}`}
                          onClick={() => restore(tag)}
                        >
                          Restore
                        </button>
                        {!used.has(tag.id) && (
                          <button
                            type="button"
                            className="tag-action tag-action--destructive"
                            aria-label={`Delete ${tag.name}`}
                            onClick={() => setConfirmId(tag.id)}
                          >
                            Delete
                          </button>
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="group-footer">
                Archived tags are hidden from the entry screen. Past entries keep them. A tag can be deleted for good
                only when no entry or repeating item uses it.
              </p>
            </>
          )}
        </section>
      )}
    </div>
  );
}

interface RowProps {
  readonly tag: Tag;
  readonly kind: Kind;
  readonly position: number;
  readonly count: number;
  readonly hintId: string;
  readonly dragging: boolean;
  readonly offset: number;
  readonly registerHandle: (el: HTMLElement | null) => void;
  readonly onRename: (raw: string) => string | null;
  /** Commits a draft name left when the row unmounts (quietly; see renameLeftover). */
  readonly onLeave: (raw: string) => void;
  readonly onEmoji: (raw: string) => void;
  readonly onArchive: () => void;
  readonly onHandleKey: (e: KeyboardEvent) => void;
  readonly onHandleDown: (e: PointerEvent<HTMLElement>) => void;
  readonly onHandleMove: (e: PointerEvent<HTMLElement>) => void;
  readonly onHandleUp: () => void;
  readonly onKeyMove: (e: KeyboardEvent) => void;
  readonly onError: (text: string) => void;
}

function TagRow(p: RowProps) {
  const { tag } = p;
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (): void => {
    if (draft === null) return;
    const err = p.onRename(draft);
    setDraft(null);
    if (err) p.onError(err);
  };
  // A name still being typed when the row goes (the page popped, the tab
  // switched, the sheet closed without a blur) is kept, not dropped.
  const pending = useRef<{ draft: string | null; leave: (raw: string) => void }>({
    draft: null,
    leave: p.onLeave,
  });
  useLayoutEffect(() => {
    pending.current = { draft, leave: p.onLeave };
  });
  useEffect(
    () => () => {
      const { draft: d, leave } = pending.current;
      if (d !== null) leave(d);
    },
    [],
  );
  return (
    <li
      className={`group__row tag-row${p.dragging ? ' is-dragging' : ''}`}
      style={p.offset ? { transform: `translateY(${p.offset}px)` } : undefined}
    >
      <div
        ref={(el) => p.registerHandle(el)}
        className="tag-row__handle"
        data-sheet-nodrag=""
        role="slider"
        tabIndex={0}
        aria-label={`Reorder ${tag.name}`}
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={p.count}
        aria-valuenow={p.position}
        aria-valuetext={`Position ${p.position} of ${p.count}`}
        aria-describedby={p.hintId}
        onKeyDown={p.onHandleKey}
        onPointerDown={p.onHandleDown}
        onPointerMove={p.onHandleMove}
        onPointerUp={p.onHandleUp}
        onPointerCancel={p.onHandleUp}
      >
        <span className="tag-row__grip" aria-hidden="true" />
      </div>
      <input
        className="tag-row__emoji"
        type="text"
        inputMode="text"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="🙂"
        aria-label={`Emoji for ${tag.name}`}
        value={tag.emoji ?? ''}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => p.onEmoji(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
      <input
        className="tag-row__name"
        type="text"
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        maxLength={40}
        aria-label={`Rename ${tag.name}`}
        value={draft ?? tag.name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape' && draft !== null) {
            // Cancels the edit only; a second Escape closes the sheet (or pops the page).
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setDraft(null);
          } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) p.onKeyMove(e);
        }}
      />
      <button type="button" className="tag-action" aria-label={`Archive ${tag.name}`} onClick={p.onArchive}>
        Archive
      </button>
    </li>
  );
}

// Edit Transaction (BRIEF §7.5): one sheet, four variants (one-off or
// repeating, expense or income), plus the Undo banner for deletes. Loaded on
// first use by EditHost.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import '../../ui/controls.css';
import '../transactions/transactions.css';
import './edit.css';
import { addDays, isLocalDate } from '../../core/dates';
import { chipTags } from '../../core/tags';
import { FREQUENCIES, type Entry, type Frequency, type Kind, type LocalDate, type Series, type Tag } from '../../core/types';
import { mapsUrl, roughly } from '../../state/location';
import { useApp, useAppState, useClock } from '../../state/react';
import { nextSegment } from '../../ui/PeriodSelector';
import { Sheet } from '../../ui/Sheet';
import { FIT_SHEET } from '../../ui/sheetMath';
import { CrossGlyph, ExternalGlyph, MinusGlyph, PlusGlyph, UpDownGlyph } from '../../ui/icons';
import { groupRupees } from '../transactions/useEntry';
import { closeEdit, noteRestored, useEditTarget, type EditTarget } from './editTarget';
import {
  cleanAmount,
  clampFrom,
  defaultFrom,
  entryPatch,
  formOf,
  FROM_PROBLEM_TEXT,
  fromProblem,
  kindOf,
  PROBLEM_TEXT,
  problemOf,
  sameForm,
  seriesPlan,
  spendingRupees,
  suggestedEnd,
  type EditForm,
  type EditRecord,
} from './editForm';

const FREQ_LABEL: Readonly<Record<Frequency, string>> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

interface Undoable {
  readonly n: number;
  readonly message: string;
  readonly undo: () => void;
}

function longDate(d: string): string {
  if (!isLocalDate(d)) return d;
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, day ?? 1).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function findRecord(target: EditTarget, entries: readonly Entry[], series: readonly Series[]): EditRecord | null {
  if (target.type === 'entry') {
    const e = entries.find((x) => x.id === target.id);
    return e && e.deletedAt === undefined ? { type: 'entry', entry: e } : null;
  }
  const s = series.find((x) => x.id === target.id);
  return s && s.deletedAt === undefined ? { type: 'series', series: s } : null;
}

export default function EditLayer() {
  const target = useEditTarget();
  const [session, setSession] = useState<{ n: number; target: EditTarget | null }>({ n: 0, target: null });
  if (target !== null && target !== session.target) setSession({ n: session.n + 1, target });
  const [undo, setUndo] = useState<Undoable | null>(null);
  const [said, setSaid] = useState('');
  const counter = useRef(0);

  const onUndoable = useCallback((message: string, fn: () => void) => {
    counter.current += 1;
    setUndo({ n: counter.current, message, undo: fn });
  }, []);

  // Spoken through a status region that is always mounted: a live region that
  // arrives together with its text (the banner) is often not announced. Said
  // after the sheet has slid away, because the page is inert until then.
  const message = undo?.message ?? null;
  const n = undo?.n ?? 0;
  useEffect(() => {
    if (message === null) return;
    const t = window.setTimeout(() => setSaid(`${message}. Undo is available for a few seconds.`), ANNOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [message, n]);
  const onUndone = useCallback(() => setSaid('Restored.'), []);
  // Clears only the banner that finished, never a newer one.
  const onUndoDone = useCallback((n: number) => setUndo((u) => (u?.n === n ? null : u)), []);

  return (
    <>
      {session.target && (
        <EditSheet key={session.n} target={session.target} open={target !== null} onUndoable={onUndoable} />
      )}
      {undo && (
        <UndoBanner
          key={undo.n}
          n={undo.n}
          message={undo.message}
          onUndo={undo.undo}
          onUndone={onUndone}
          onDone={onUndoDone}
        />
      )}
      <p className="sr-only" role="status" data-testid="edit-status">
        {said}
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------

/** "26 Dec 2026, 7:42 pm", in the device's time zone. */
const addedAt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

type Confirm = null | 'discard' | 'apply' | 'deleteSeries';

function EditSheet({
  target,
  open,
  onUndoable,
}: {
  readonly target: EditTarget;
  readonly open: boolean;
  readonly onUndoable: (message: string, undo: () => void) => void;
}) {
  const app = useApp();
  const clock = useClock();
  const today = clock.today();
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const tags = useAppState((s) => s.dataset.tags);
  const ids = useId();

  // The record as it was when the sheet opened: the form compares against it.
  const [record] = useState<EditRecord | null>(() => {
    const ds = app.getState().dataset;
    return findRecord(target, ds.entries, ds.series);
  });
  const [initial] = useState<EditForm | null>(() => (record ? formOf(record) : null));
  const [form, setForm] = useState<EditForm | null>(initial);
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [applyMode, setApplyMode] = useState<'all' | 'from'>('from');
  const [from, setFrom] = useState<string>(today);
  const [showProblem, setShowProblem] = useState(false);
  const endRef = useRef<HTMLInputElement>(null);
  const focusEnd = useRef(false);
  const tagBtnRef = useRef<HTMLButtonElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);

  // A record deleted elsewhere (another tab, a restore) while open, or before
  // it opened: nothing to edit, and a save would land on a deleted record.
  const live = useAppState((s) => findRecord(target, s.dataset.entries, s.dataset.series) !== null);
  // Read live: the place can arrive a moment after the entry was saved.
  const place = useAppState((s) =>
    target.type === 'entry' ? s.dataset.entries.find((e) => e.id === target.id)?.place : undefined,
  );
  const hasPlace = place !== undefined && form?.dropPlace === false;
  const rough = hasPlace ? roughly(place) : undefined;
  const gone = !record || !live;
  useEffect(() => {
    if (open && gone) closeEdit();
  }, [open, gone]);
  // A question open over the sheet goes with it: answering it would write to
  // (or, for "From a date onward", copy a new item out of) a deleted record.
  if (gone && confirm !== null) setConfirm(null);

  useEffect(() => {
    if (focusEnd.current && confirm === null) {
      focusEnd.current = false;
      endRef.current?.focus();
    }
  }, [confirm, form]);

  const set = useCallback((patch: Partial<EditForm>) => setForm((f) => (f ? { ...f, ...patch } : f)), []);

  // Opening the picker moves focus into it (the chosen tag, else the first),
  // so arrow keys and Escape work at once; closing it returns to the Tag row.
  useEffect(() => {
    if (!picking) return;
    const group = chipsRef.current;
    const at = group?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? group?.querySelector<HTMLElement>('[role="radio"]');
    at?.focus({ preventScroll: true });
    at?.scrollIntoView({ block: 'nearest' });
  }, [picking]);
  const closePicker = useCallback(() => {
    setPicking(false);
    tagBtnRef.current?.focus({ preventScroll: true });
  }, []);

  if (!record || !initial || !form) return null;
  const kind: Kind = kindOf(record);
  const type = record.type;
  const dirty = !sameForm(form, initial, kind, type);
  const problem = problemOf(form, type);

  const requestClose = (): void => {
    if (confirm !== null) return;
    if (dirty) setConfirm('discard');
    else closeEdit();
  };

  const finish = (): void => {
    setConfirm(null);
    closeEdit();
  };

  const save = (): void => {
    if (!dirty || !live) return;
    if (problem) {
      setShowProblem(true);
      if (problem === 'tag') setPicking(true);
      return;
    }
    if (record.type === 'entry') {
      const patch = entryPatch(record.entry, initial, form);
      if (Object.keys(patch).length > 0) app.editEntry(record.entry.id, patch);
      finish();
      return;
    }
    const plan = seriesPlan(record.series, initial, form, today);
    if (plan.ask) {
      setFrom(
        defaultFrom(form.date as LocalDate, form.endDate ? (form.endDate as LocalDate) : null, today, record.series.frequency),
      );
      setApplyMode('from');
      setConfirm('apply');
      return;
    }
    const patch = { ...plan.whole, ...plan.changes };
    if (Object.keys(patch).length > 0) app.editSeries(record.series.id, patch);
    finish();
  };

  // The "Today" shortcut: today, held inside the series like the default.
  const todayFrom = clampFrom(
    today,
    isLocalDate(form.date) ? form.date : today,
    isLocalDate(form.endDate) ? form.endDate : null,
  );

  const applyProblem =
    applyMode === 'from'
      ? fromProblem(from, form.date as LocalDate, form.endDate ? (form.endDate as LocalDate) : null)
      : null;

  const applySeries = (): void => {
    if (record.type !== 'series' || !live) return;
    const plan = seriesPlan(record.series, initial, form, today);
    if (applyMode === 'all') {
      app.editSeries(record.series.id, { ...plan.whole, ...plan.changes });
    } else {
      if (applyProblem) return;
      app.editSeriesFrom(record.series.id, plan.whole, from as LocalDate, plan.changes);
    }
    finish();
  };

  const remove = (): void => {
    if (!live) return;
    if (record.type === 'entry') {
      const id = record.entry.id;
      app.deleteEntry(id);
      onUndoable('Transaction deleted', () => {
        noteRestored(id);
        void app.restoreEntry(id);
      });
      finish();
    } else {
      setConfirm('deleteSeries');
    }
  };

  const removeSeries = (): void => {
    if (record.type !== 'series' || !live) return;
    const id = record.series.id;
    app.deleteSeries(id);
    onUndoable('Repeating item deleted', () => {
      noteRestored(id);
      void app.restoreSeries(id);
    });
    finish();
  };

  const setEndInstead = (): void => {
    focusEnd.current = true;
    set({ endDate: suggestedEnd(form.date, today) });
    setConfirm(null);
  };

  // Tag choices: the kind's chips, plus the record's own tag if it is archived
  // or deleted (kept in the list whatever is picked, so the order never shifts).
  const chips = chipTags(tags, kind);
  const current = form.tagId === null ? undefined : tags.find((t) => t.id === form.tagId);
  const own = initial.tagId === null ? undefined : tags.find((t) => t.id === initial.tagId);
  const choices: Tag[] = own && !chips.some((t) => t.id === own.id) ? [own, ...chips] : chips;
  const checkedAt = choices.findIndex((t) => t.id === form.tagId);

  // Radio group keys: arrows move and select (the picker stays open), Home and
  // End jump, Enter or Space confirms, Escape closes the picker only.
  const onPickerKey = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      // Not the sheet as well: Sheet listens for Escape on the document.
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      closePicker();
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const radios = [...(chipsRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
    const at = radios.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const next = nextSegment(e.key, at, radios.length);
    const tag = next < 0 ? undefined : choices[next];
    if (!tag) return;
    e.preventDefault();
    set({ tagId: tag.id });
    radios[next]?.focus();
  };
  const tagLabel = current ? current.name || 'Unknown tag' : null;
  const amountRupees = Number(form.amount || '0');
  const spend = spendingRupees(amountRupees, form.savingsPct);
  const repeating = type === 'series';
  const variant = `${repeating ? 'Repeating ' : ''}${kind === 'income' ? 'Income' : 'Expense'}`;

  return (
    <>
      <Sheet
        open={open}
        onClose={requestClose}
        title="Edit Transaction"
        detents={['full']}
        initialDetent="full"
        action={{ label: 'Save', onClick: save, disabled: !dirty }}
      >
        <div className="edit" data-testid="edit-sheet" data-variant={`${type}-${kind}`}>
          <p className="edit__kind">
            <span className={`edit__badge edit__badge--${kind}`}>
              {kind === 'income' ? '+' : '−'} {variant}
            </span>
          </p>

          <ul className="group edit__group">
            <li className="group__row edit__tag-row">
              <button
                type="button"
                ref={tagBtnRef}
                className="edit__tag-btn"
                aria-expanded={picking}
                aria-controls={`${ids}-tags`}
                onClick={() => setPicking((p) => !p)}
              >
                <span className="edit__label">Tag</span>
                <span className={`edit__tag-value${tagLabel ? '' : ' is-empty'}`}>
                  {current?.emoji && <span aria-hidden="true">{current.emoji} </span>}
                  {tagLabel ?? 'Choose a tag'}
                </span>
              </button>
              {form.tagId !== null && (
                <button
                  type="button"
                  className="edit__clear"
                  aria-label="Clear Tag"
                  onClick={() => {
                    set({ tagId: null });
                    setPicking(true);
                  }}
                >
                  <span aria-hidden="true">
                    <CrossGlyph strokeWidth={3} />
                  </span>
                </button>
              )}
            </li>
            {picking && (
              <li className="edit__picker" id={`${ids}-tags`}>
                <div ref={chipsRef} role="radiogroup" aria-label="Tag" className="edit__chips" onKeyDown={onPickerKey}>
                  {choices.map((t, i) => {
                    const on = t.id === form.tagId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabIndex={on || (checkedAt < 0 && i === 0) ? 0 : -1}
                        className={`chip edit__chip${on ? ' chip--selected' : ''}`}
                        onClick={() => {
                          set({ tagId: t.id });
                          closePicker();
                        }}
                      >
                        {t.emoji && (
                          <span className="chip__emoji" aria-hidden="true">
                            {t.emoji}
                          </span>
                        )}
                        <span className="chip__name">
                          {t.name || 'Unknown tag'}
                          {t.archivedAt !== undefined || t.deletedAt !== undefined ? ' (archived)' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </li>
            )}
            <li className="group__row">
              <label htmlFor={`${ids}-memo`} className="edit__label">
                Note
              </label>
              <input
                id={`${ids}-memo`}
                type="text"
                className="edit__text"
                value={form.memo}
                placeholder="Add a note"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={200}
                onChange={(e) => set({ memo: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
              />
            </li>
          </ul>

          <ul className="group edit__group">
            <li className="group__row">
              <label htmlFor={`${ids}-date`} className="edit__label">
                {repeating ? 'Start Date' : 'Date'}
              </label>
              <input
                id={`${ids}-date`}
                type="date"
                className="pill-input"
                value={form.date}
                required
                // Keep whatever is typed (a year goes in digit by digit, through
                // values such as 0002-…); Save reports a date that is not valid.
                onChange={(e) => set({ date: e.target.value })}
              />
            </li>
            {repeating && (
              <li className="group__row">
                <label htmlFor={`${ids}-end`} className="edit__label">
                  End Date
                </label>
                {form.endDate === '' ? (
                  <button
                    id={`${ids}-end`}
                    type="button"
                    className="pill-input edit__none"
                    aria-label="End Date: None. Set End Date"
                    onClick={() => {
                      focusEnd.current = true;
                      set({ endDate: suggestedEnd(form.date, today) });
                    }}
                  >
                    None
                  </button>
                ) : (
                  <span className="edit__end">
                    <input
                      ref={endRef}
                      id={`${ids}-end`}
                      type="date"
                      className="pill-input"
                      value={form.endDate}
                      min={isLocalDate(form.date) ? form.date : undefined}
                      onChange={(e) => set({ endDate: e.target.value })}
                    />
                    <button
                      type="button"
                      className="edit__clear"
                      aria-label="Remove End Date"
                      onClick={() => set({ endDate: '' })}
                    >
                      <span aria-hidden="true">
                    <CrossGlyph strokeWidth={3} />
                  </span>
                    </button>
                  </span>
                )}
              </li>
            )}
            {repeating && (
              <li className="group__row">
                <label htmlFor={`${ids}-freq`} className="edit__label">
                  Repeats
                </label>
                <span className="select-pill">
                  <select
                    id={`${ids}-freq`}
                    className="pill-input"
                    value={form.frequency}
                    onChange={(e) => set({ frequency: e.target.value as Frequency })}
                  >
                    {FREQUENCIES.map((f) => (
                      <option key={f} value={f}>
                        {FREQ_LABEL[f]}
                      </option>
                    ))}
                  </select>
                  <span className="select-pill__chev" aria-hidden="true">
                    <UpDownGlyph />
                  </span>
                </span>
              </li>
            )}
            <li className="group__row">
              <label htmlFor={`${ids}-amount`} className="edit__label">
                Amount
              </label>
              <span className={`edit__amount amount--${kind}`}>
                <span aria-hidden="true">{symbol}</span>
                <input
                  id={`${ids}-amount`}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  enterKeyHint="done"
                  className="edit__amount-input"
                  // Exactly as wide as the digits (tabular, so one `ch` each) plus room
                  // for the caret and the focus fill's 4px sides (edit.css), so the
                  // currency symbol sits against the number.
                  style={{ width: `calc(${Math.max(1, form.amount.length)}ch + 3px + 2 * var(--sp-1))` }}
                  value={form.amount}
                  aria-describedby={showProblem && problem === 'amount' ? `${ids}-problem` : undefined}
                  onChange={(e) => set({ amount: cleanAmount(e.target.value) })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      save();
                    }
                  }}
                  data-testid="edit-amount"
                />
              </span>
            </li>
            {hasPlace && (
              <li className="group__row edit__tag-row">
                <a
                  className="row-action edit__place"
                  href={mapsUrl(place)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="edit-location"
                >
                  <span className="edit__label">Location</span>
                  <span className="edit__maps">
                    Google Maps
                    <ExternalGlyph />
                  </span>
                </a>
                <button
                  type="button"
                  className="edit__clear"
                  aria-label="Remove Location"
                  onClick={() => {
                    set({ dropPlace: true });
                    tagBtnRef.current?.focus({ preventScroll: true });
                  }}
                >
                  <span aria-hidden="true">
                    <CrossGlyph strokeWidth={3} />
                  </span>
                </button>
              </li>
            )}
          </ul>

          {kind === 'income' && (
            <section aria-labelledby={`${ids}-budget`} className="edit__budget">
              <h3 id={`${ids}-budget`} className="options__group-title">
                Budget
              </h3>
              <div className="split">
                <div className="split__box">
                  <span className="split__name">Spending Money</span>
                  <span className="split__amount">
                    {symbol}
                    {groupRupees(spend)}
                  </span>
                  <span className="split__pct">{100 - form.savingsPct}%</span>
                </div>
                <div className="split__box split__box--savings">
                  <span className="split__name">Savings</span>
                  <span className="split__amount">
                    {symbol}
                    {groupRupees(amountRupees - spend)}
                  </span>
                  <span className="split__pct">{form.savingsPct}%</span>
                </div>
              </div>
              <div className="split__control">
                <button
                  type="button"
                  className="round-btn"
                  aria-label="Save 1% Less"
                  disabled={form.savingsPct <= 0}
                  onClick={() => set({ savingsPct: Math.max(0, form.savingsPct - 1) })}
                >
                  <MinusGlyph />
                </button>
                <input
                  type="range"
                  className="split__slider"
                  min={0}
                  max={100}
                  step={1}
                  value={form.savingsPct}
                  aria-label="Savings Percentage"
                  aria-valuetext={`${form.savingsPct}% saved, ${100 - form.savingsPct}% to spend`}
                  style={{ ['--pct' as string]: `${form.savingsPct}%` }}
                  onChange={(e) => set({ savingsPct: Number(e.target.value) })}
                />
                <button
                  type="button"
                  className="round-btn"
                  aria-label="Save 1% More"
                  disabled={form.savingsPct >= 100}
                  onClick={() => set({ savingsPct: Math.min(100, form.savingsPct + 1) })}
                >
                  <PlusGlyph />
                </button>
              </div>
            </section>
          )}

          <p id={`${ids}-problem`} className="edit__problem" role="alert">
            {showProblem && problem ? PROBLEM_TEXT[problem] : ''}
          </p>

          {record.type === 'entry' && (
            <p className="edit__note" data-testid="edit-added">
              Added {addedAt.format(record.entry.createdAt)}
              {rough && `. Location is approximate, ${rough}.`}
            </p>
          )}

          {repeating && (
            <p className="edit__note">
              Changes to the tag{kind === 'income' ? ', note and budget split' : ' and note'} apply to every occurrence. To
              stop this item, set an End Date.
            </p>
          )}

          <ul className="group edit__group">
            <li className="group__row group__row--action">
              <button type="button" className="row-action row-action--destructive" onClick={remove}>
                {repeating ? 'Delete Repeating Item' : 'Delete Transaction'}
              </button>
            </li>
          </ul>
        </div>
      </Sheet>

      <ConfirmSheet open={confirm === 'discard'} title="Discard Changes?" onCancel={() => setConfirm(null)}>
        <p className="sheet-text">Your changes to this transaction have not been saved.</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn--large btn--destructive" onClick={finish}>
            Discard Changes
          </button>
          <button type="button" className="btn btn--large btn--secondary" onClick={() => setConfirm(null)}>
            Keep Editing
          </button>
        </div>
      </ConfirmSheet>

      <ConfirmSheet open={confirm === 'apply'} title="Apply Change" onCancel={() => setConfirm(null)}>
        <p className="sheet-text">
          This item has repeated since {longDate(form.date)}. Apply the new{' '}
          {form.amount !== initial.amount && form.frequency !== initial.frequency
            ? 'amount and frequency'
            : form.amount !== initial.amount
              ? 'amount'
              : 'frequency'}{' '}
          to:
        </p>
        <fieldset className="group apply">
          <legend className="sr-only">Apply To</legend>
          <label className="choice-row">
            <input
              type="radio"
              name={`${ids}-apply`}
              checked={applyMode === 'all'}
              onChange={() => setApplyMode('all')}
            />
            <span className="row-text">
              <span>All Occurrences</span>
              <span className="row-text__sub">Past periods change too.</span>
            </span>
          </label>
          <label className="choice-row">
            <input
              type="radio"
              name={`${ids}-apply`}
              checked={applyMode === 'from'}
              onChange={() => setApplyMode('from')}
            />
            <span className="row-text">
              <span>From a Date Onward</span>
              <span className="row-text__sub">Earlier occurrences keep the old values.</span>
            </span>
          </label>
          {applyMode === 'from' && (
            <div className="group__row apply__from">
              <label htmlFor={`${ids}-from`}>From</label>
              <input
                id={`${ids}-from`}
                type="date"
                className="pill-input"
                value={from}
                min={isLocalDate(form.date) ? form.date : undefined}
                max={form.endDate || undefined}
                onChange={(e) => setFrom(e.target.value)}
                aria-describedby={`${ids}-from-help`}
              />
              {from !== todayFrom && (
                <button type="button" className="btn btn--secondary apply__today" onClick={() => setFrom(todayFrom)}>
                  Today
                </button>
              )}
            </div>
          )}
        </fieldset>
        <p id={`${ids}-from-help`} className="sheet-text sheet-text--secondary apply__help" role="alert">
          {applyMode === 'from'
            ? applyProblem
              ? FROM_PROBLEM_TEXT[applyProblem]
              : `The current item ends ${isLocalDate(from) ? longDate(addDays(from, -1)) : ''}; a new one starts ${longDate(from)}.`
            : ''}
        </p>
        <div className="sheet-actions">
          <button
            type="button"
            className="btn btn--large btn--primary"
            aria-disabled={applyProblem ? 'true' : undefined}
            onClick={applySeries}
          >
            Save
          </button>
        </div>
      </ConfirmSheet>

      <ConfirmSheet open={confirm === 'deleteSeries'} title="Delete Repeating Item?" onCancel={() => setConfirm(null)}>
        <p className="sheet-text">
          This removes the item from every period, including past ones, so past totals change too.
        </p>
        <p className="sheet-text sheet-text--secondary">To stop it from now on and keep its history, set an End Date instead.</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn--large btn--destructive" onClick={removeSeries}>
            Delete Repeating Item
          </button>
          <button type="button" className="btn btn--large btn--secondary" onClick={setEndInstead}>
            Set End Date Instead
          </button>
        </div>
      </ConfirmSheet>
    </>
  );
}

/** A small sheet (as tall as its content on phone, dialog on wide) asking one question. */
function ConfirmSheet({
  open,
  title,
  onCancel,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly onCancel: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      onClose={onCancel}
      title={title}
      closeLabel="Cancel"
      {...FIT_SHEET}
    >
      <div className="confirm">{children}</div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------

const UNDO_MS = 5000;
/** After the sheet's exit (Sheet.tsx unmounts once its spring is 95% of the way, about 300 ms). */
const ANNOUNCE_MS = 360;

/**
 * Undo banner (docs/design.md §8.13): fixed glass capsule above the tab bar,
 * so nothing moves. Leaves after 5 s; hover or focus pauses the timer; ⌘Z
 * (Ctrl+Z) undoes while it shows.
 */
function UndoBanner({
  n,
  message,
  onUndo,
  onUndone,
  onDone,
}: {
  readonly n: number;
  readonly message: string;
  readonly onUndo: () => void;
  /** The undo ran without error. */
  readonly onUndone: () => void;
  readonly onDone: (n: number) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const done = useRef(false);
  const swipe = useRef<{ id: number; y: number; dy: number } | null>(null);

  const leave = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setLeaving(true);
    window.setTimeout(() => onDone(n), 180);
  }, [onDone, n]);

  const undo = useCallback(() => {
    if (done.current) return;
    try {
      onUndo();
      onUndone();
    } catch {
      // The record is gone (data replaced meanwhile): nothing to restore.
    }
    leave();
  }, [onUndo, onUndone, leave]);

  useEffect(() => {
    if (paused) return;
    const t = window.setTimeout(leave, UNDO_MS);
    return () => window.clearTimeout(t);
  }, [paused, leave]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        // Not while a sheet covers the screen (the banner is inert then).
        if (document.getElementById('root')?.inert) return;
        const t = e.target;
        if (t instanceof Element && t.closest('input, textarea, [contenteditable="true"]')) return;
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  // S4: a swipe down follows the finger (transform only), then dismisses;
  // a short one springs back. A tap on Undo is not a swipe.
  const onSwipeEnd = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const sw = swipe.current;
    swipe.current = null;
    if (!sw) return;
    const el = e.currentTarget;
    if (sw.dy > 24) {
      el.style.setProperty('--undo-drag', `${sw.dy}px`);
      el.style.transition = '';
      leave();
    } else if (sw.dy > 0) {
      el.style.transition = 'transform var(--spring-snappy-dur) var(--spring-snappy)';
    }
    el.style.transform = '';
  };

  return (
    <div
      className={`undo glass glass-spec${leaving ? ' is-leaving' : ''}`}
      role="group"
      aria-label={message}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' || (e.target as Element).closest('button')) return;
        swipe.current = { id: e.pointerId, y: e.clientY, dy: 0 };
      }}
      onPointerMove={(e) => {
        const sw = swipe.current;
        if (!sw || sw.id !== e.pointerId) return;
        sw.dy = Math.max(0, e.clientY - sw.y);
        e.currentTarget.style.transition = 'none';
        e.currentTarget.style.transform = `translateY(${sw.dy}px)`;
      }}
      onPointerUp={onSwipeEnd}
      onPointerCancel={onSwipeEnd}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      data-testid="undo-banner"
    >
      <span className="undo__msg">{message}</span>
      <button type="button" className="btn-plain btn-plain--strong undo__btn" onClick={undo}>
        Undo
      </button>
    </div>
  );
}

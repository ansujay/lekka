// One detected repeating item in the review, editable in place (BRIEF §9.3):
// frequency (rescales the amount), amount, start, end, and for a running
// income item an optional savings split (decisions #8).
import { useId, useState } from 'react';
import type { ImportSeries, ImportSeriesPatch, ImportTag } from '../../core/import';
import type { Frequency, LocalDate } from '../../core/types';
import { Chevron, TagGlyph, UpDownGlyph } from '../../ui/icons';
import {
  FREQUENCY_OPTIONS,
  dateLabel,
  editErrorText,
  moneyExact,
  parseRupees,
  perText,
  plural,
  rupeesText,
  seriesSpanText,
} from './importView';

export function SeriesItem({
  series: s,
  tag,
  symbol,
  defaultEnd,
  onEdit,
  onInvalid,
}: {
  readonly series: ImportSeries;
  /** Offered by "Set end" for a running item: the end of the files' newest month. */
  readonly defaultEnd: LocalDate | null;
  readonly tag: ImportTag | undefined;
  readonly symbol: string;
  /** Applies a patch; returns an error code, or null when applied. */
  readonly onEdit: (id: string, patch: ImportSeriesPatch) => string | null;
  /** A field was left holding something unusable (the review must not be confirmed past it unseen). */
  readonly onInvalid: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [pctDraft, setPctDraft] = useState<string | null>(null);
  const base = useId();
  const name = tag?.name ?? 'Tag';
  const label = s.memo ? `${name}, ${s.memo}` : name;

  const edit = (patch: ImportSeriesPatch): boolean => {
    const e = s && onEdit(s.id, patch);
    setError(e ? editErrorText(e) : null);
    return !e;
  };

  const commitAmount = (): void => {
    if (amountDraft === null) return;
    const p = parseRupees(amountDraft);
    if (p === null) {
      setError(editErrorText('badAmount'));
      onInvalid();
      return;
    }
    setAmountDraft(null);
    if (p !== s.amountMinor) edit({ amountMinor: p });
    else setError(null);
  };

  const commitPct = (): void => {
    if (pctDraft === null) return;
    const t = pctDraft.trim();
    const n = t === '' ? 0 : Number(t);
    if (!Number.isInteger(n) || n < 0 || n > 100) {
      setError(editErrorText('badSavingsPct'));
      onInvalid();
      return;
    }
    setPctDraft(null);
    edit({ savingsPct: n });
  };

  const showSplit = s.kind === 'income' && s.endDate === undefined;

  return (
    <li className={`import-series${open ? ' is-open' : ''}`} data-testid="import-series">
      <button
        type="button"
        className="import-series__head"
        aria-expanded={open}
        aria-controls={`${base}-edit`}
        onClick={() => {
          // Closing takes the fields away without a blur: apply what they hold first.
          if (open) {
            commitAmount();
            commitPct();
          }
          setOpen((o) => !o);
        }}
      >
        <span className="import-series__emoji" aria-hidden="true">
          {tag?.emoji ?? <TagGlyph className="glyph-tag" />}
        </span>
        <span className="import-series__text">
          <span className="import-series__name">
            {name}
            {s.memo && <span className="import-series__memo"> · {s.memo}</span>}
          </span>
          <span className="import-series__sub">
            {seriesSpanText(s)}
            {s.savingsPct ? ` · ${s.savingsPct}% saved` : ''}
          </span>
        </span>
        <span className="import-series__amount">
          <span className={s.kind === 'income' ? 'import-income' : 'import-expense'} data-testid="import-series-amount">
            {moneyExact(s.amountMinor, symbol)}
          </span>
          <span className="import-series__per">{perText(s.frequency)}</span>
        </span>
        <Chevron className="import-series__chev" size={14} />
      </button>
      {s.spread && !open && (
        <p className="import-series__note">
          Exported as {moneyExact(s.monthlyAmountMinor, symbol)} a month, so it was probably not monthly: check how
          often it is due.
        </p>
      )}
      {open && (
        <div className="import-series__edit" id={`${base}-edit`} role="group" aria-label={`Edit ${label}`}>
          {s.spread && (
            <p className="import-series__note import-series__note--inline">
              Exported as {moneyExact(s.monthlyAmountMinor, symbol)} a month. Yearly and quarterly items look the same in
              the export: pick the right one and the amount follows.
            </p>
          )}
          <div className="import-field">
            <label htmlFor={`${base}-freq`}>Repeats</label>
            <span className="select-pill">
              <select
                id={`${base}-freq`}
                className="pill-input"
                value={s.frequency}
                onChange={(e) => {
                  setAmountDraft(null);
                  edit({ frequency: e.target.value as Frequency });
                }}
              >
                {FREQUENCY_OPTIONS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
              <span className="select-pill__chev" aria-hidden="true">
                <UpDownGlyph />
              </span>
            </span>
          </div>
          <div className="import-field">
            <label htmlFor={`${base}-amount`}>Amount ({symbol})</label>
            <input
              id={`${base}-amount`}
              className="pill-input import-field__amount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amountDraft ?? rupeesText(s.amountMinor)}
              onChange={(e) => setAmountDraft(e.target.value)}
              onBlur={commitAmount}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitAmount();
              }}
            />
          </div>
          <div className="import-field">
            <label htmlFor={`${base}-start`}>Starts</label>
            <input
              id={`${base}-start`}
              className="pill-input"
              type="date"
              value={s.startDate}
              required
              onChange={(e) => {
                if (e.target.value) edit({ startDate: e.target.value as LocalDate });
              }}
            />
          </div>
          <div className="import-field">
            {s.endDate === undefined ? <span>Ends</span> : <label htmlFor={`${base}-end`}>Ends</label>}
            {s.endDate === undefined ? (
              <span className="import-field__value">
                Still running
                <button
                  type="button"
                  className="btn-plain"
                  onClick={() => edit({ endDate: s.detected.endDate ?? (defaultEnd && defaultEnd >= s.startDate ? defaultEnd : s.startDate) })}
                  aria-label={`Set an End Date for ${label}`}
                >
                  Set End
                </button>
              </span>
            ) : (
              <span className="import-field__value">
                <input
                  id={`${base}-end`}
                  className="pill-input"
                  type="date"
                  value={s.endDate}
                  min={s.startDate}
                  onChange={(e) => {
                    if (e.target.value) edit({ endDate: e.target.value as LocalDate });
                  }}
                />
                <button
                  type="button"
                  className="btn-plain"
                  onClick={() => edit({ endDate: null })}
                  aria-label={`${label} is still running`}
                >
                  Still Running
                </button>
              </span>
            )}
          </div>
          {showSplit &&
            (splitOpen || s.savingsPct ? (
              <div className="import-field">
                <label htmlFor={`${base}-pct`}>Savings (%)</label>
                <input
                  id={`${base}-pct`}
                  className="pill-input import-field__pct"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  aria-describedby={`${base}-pct-hint`}
                  value={pctDraft ?? (s.savingsPct ? String(s.savingsPct) : '')}
                  onChange={(e) => setPctDraft(e.target.value)}
                  onBlur={commitPct}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitPct();
                  }}
                />
                <span className="sr-only" id={`${base}-pct-hint`}>
                  Share of this income set aside as savings, 0 to 100.
                </span>
              </div>
            ) : (
              <div className="import-field">
                <span>Savings Split</span>
                <button type="button" className="btn-plain" onClick={() => setSplitOpen(true)}>
                  Set Savings Split
                </button>
              </div>
            ))}
          <p className="import-series__meta">
            Detected: {moneyExact(s.detected.amountMinor, symbol)} {perText(s.detected.frequency)} from{' '}
            {dateLabel(s.detected.startDate)}
            {s.detected.endDate ? ` to ${dateLabel(s.detected.endDate)}` : ''} · replaces{' '}
            {plural(s.rowCount, 'row', 'rows')}
          </p>
        </div>
      )}
      {error && (
        <p className="sheet-error import-series__error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

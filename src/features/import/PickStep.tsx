// Step 1: choose the exported files and the time zone. The files are read as
// text on this device (File.text()); nothing is uploaded anywhere.
import { useId, useRef, useState, type ChangeEvent } from 'react';
import type { Kind } from '../../core/types';
import type { PlanState } from './ImportFlow';
import { dataLineCount, plural, sniffKind, type PickedFile } from './importView';
import { ZoneRow } from './ZonePicker';

const KIND_TEXT: Record<Kind, string> = { expense: 'Expenses', income: 'Incomes' };

async function readPicked(list: FileList): Promise<{ files: PickedFile[]; failed: string[] }> {
  const files: PickedFile[] = [];
  const failed: string[] = [];
  for (const f of Array.from(list)) {
    try {
      const text = await f.text();
      files.push({ name: f.name, size: f.size, text, kind: sniffKind(text) });
    } catch {
      failed.push(f.name);
    }
  }
  return { files, failed };
}

export function PickStep({
  files,
  onFiles,
  onRemove,
  tz,
  onTz,
  plan,
  ready,
  onReview,
}: {
  readonly files: readonly PickedFile[];
  readonly onFiles: (f: PickedFile[]) => void;
  readonly onRemove: (name: string, size: number) => void;
  readonly tz: string;
  readonly onTz: (tz: string) => void;
  readonly plan: PlanState;
  readonly ready: boolean;
  readonly onReview: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const anyInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const hintId = useId();

  const onChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    void readPicked(list).then(({ files: read, failed }) => {
      e.target.value = '';
      setError(failed.length ? `Could not read ${failed.join(', ')}.` : '');
      onFiles(read);
    });
  };

  const has = (k: Kind): boolean => files.some((f) => f.kind === k);
  const usable = files.some((f) => f.kind !== null);
  const planning = plan.status === 'planning';
  const canReview = usable && plan.status === 'ready';

  return (
    <>
      <p className="import__lead-text">
        In Nudget, export your expenses and your incomes. Choose both files here (one is fine too). They are read on
        this device and never uploaded.
      </p>

      <input
        ref={input}
        className="sr-only"
        type="file"
        accept=".csv,text/csv,text/plain,text/comma-separated-values"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        data-testid="import-files"
        onChange={onChange}
      />
      <button
        type="button"
        className="btn btn--secondary btn--large"
        onClick={() => input.current?.click()}
        aria-describedby={hintId}
      >
        {files.length ? 'Choose other files…' : 'Choose files…'}
      </button>
      {/* The picker above offers text and CSV files only, which keeps it one tap on iOS. If the
          export has another extension it is greyed out there: this one offers every file. */}
      <input
        ref={anyInput}
        className="sr-only"
        type="file"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        data-testid="import-files-any"
        onChange={onChange}
      />
      <p className="group-footer" id={hintId}>
        You can select both files at once.
      </p>
      <button type="button" className="btn-plain import__any" onClick={() => anyInput.current?.click()}>
        Files greyed out? Browse all files
      </button>

      {files.length > 0 && (
        <ul className="group import-files" aria-label="Chosen files">
          {files.map((f) => (
            <li key={`${f.name}:${f.size}`} className="group__row">
              <span className="row-text">
                <span className="import-files__name">{f.name}</span>
                <span className={`row-text__sub${f.kind === null ? ' import-warn-text' : ''}`}>
                  {f.kind === null
                    ? 'Not a Nudget export: it will be ignored'
                    : `${KIND_TEXT[f.kind]} · ${plural(dataLineCount(f.text), 'row', 'rows')}`}
                </span>
              </span>
              <button
                type="button"
                className="btn-plain"
                aria-label={`Remove ${f.name}`}
                onClick={() => onRemove(f.name, f.size)}
              >
                Remove
              </button>
            </li>
          ))}
          {usable && !has('expense') && (
            <li className="group__row import-files__missing">
              <span className="row-text__sub">No expenses file: only incomes will be imported.</span>
            </li>
          )}
          {usable && !has('income') && (
            <li className="group__row import-files__missing">
              <span className="row-text__sub">No incomes file: only expenses will be imported.</span>
            </li>
          )}
        </ul>
      )}

      <h2 className="sr-only">Time zone</h2>
      <ZoneRow tz={tz} onChange={onTz} />
      <p className="group-footer">
        Nudget saved times in UTC. Choose the zone you were in while using it, usually this device’s.
      </p>

      <p className="status-line" role="status" aria-live="polite">
        {error ||
          (!ready
            ? 'Loading your data…'
            : planning
              ? 'Reading the files…'
              : plan.status === 'error'
                ? `The files could not be read: ${plan.message}`
                : '')}
      </p>

      <div className="import__actions">
        <button
          type="button"
          className="btn btn--primary btn--large"
          disabled={!canReview}
          aria-busy={planning}
          onClick={onReview}
        >
          {planning ? (
            <>
              <span className="import-spinner" aria-hidden="true" /> Reading…
            </>
          ) : (
            'Review import'
          )}
        </button>
      </div>
    </>
  );
}

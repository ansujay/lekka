// Step 2: the review (BRIEF §9.3). Nothing is written until Import is
// pressed. Warnings come first, above everything the user might compare or
// edit: a wrong time zone, skipped lines (negative amounts by name), every
// series looking ended, and the entries worth a second look.
import { useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import {
  editImportSeries,
  editImportTag,
  importMonthlyTotals,
  type ImportIssue,
  type ImportReview,
  type ImportSeriesPatch,
} from '../../core/import';
import { formatMoney } from '../../core/money';
import { Check, Chevron, InfoGlyph, TagGlyph, WarningGlyph } from '../../ui/icons';
import { useAppState, useClock } from '../../state/react';
import {
  allTimeZones,
  commitCounts,
  dateLabel,
  deviceTimeZone,
  emojiFromInput,
  flagText,
  formatOffset,
  issueAmount,
  issueText,
  keptIssues,
  monthEnd,
  monthLabel,
  monthRows,
  moneyExact,
  plural,
  reviewWarnings,
  skippedIssues,
  splitByActive,
  splitTags,
  zoneLabel,
  zoneSampleTimes,
  zonesWithOffset,
  type MonthRow,
  type ReviewWarning,
} from './importView';
import { SeriesItem } from './SeriesItem';
import { ZoneRow } from './ZonePicker';

const FILE_KIND: Record<string, string> = { expense: 'expenses file', income: 'incomes file' };

function fileName(review: ImportReview, file: number): string {
  const k = review.files[file];
  return k ? FILE_KIND[k] ?? `file ${file + 1}` : `file ${file + 1}`;
}

export function ReviewStep({
  review,
  planMs,
  planWhere,
  tz,
  onTz,
  replanning,
  planError,
  onChange,
  onConfirm,
  committing,
  commitError,
}: {
  readonly review: ImportReview;
  readonly planMs: number;
  readonly planWhere: 'worker' | 'main';
  readonly tz: string;
  readonly onTz: (tz: string) => void;
  readonly replanning: boolean;
  readonly planError: string | null;
  readonly onChange: (r: ImportReview) => void;
  readonly onConfirm: () => void;
  readonly committing: boolean;
  readonly commitError: string | null;
}) {
  const symbol = useAppState((s) => s.settings.currencySymbol);
  const warnings = useMemo(() => reviewWarnings(review), [review]);
  const [ack, setAck] = useState(false);
  const ackId = useId();
  const counts = commitCounts(review);
  const tagsById = useMemo(() => new Map(review.tags.map((t) => [t.id, t])), [review.tags]);
  const { active, ended } = useMemo(() => splitByActive(review.series), [review.series]);
  const { created, matched } = useMemo(() => splitTags(review.tags), [review.tags]);
  const rows = useMemo(() => monthRows(review), [review]);
  // Every month of the files, not only the last few: the check that matters
  // before committing is that ALL of them agree with the file.
  const allRows = useMemo(() => monthRows({ monthly: importMonthlyTotals(review) }), [review]);
  const olderRows = allRows.slice(rows.length);
  const offRows = allRows.filter((r) => !r.incomeOk || !r.spendingOk);
  const stale = review.tz !== tz;
  const defaultEnd = review.referenceMonth ? monthEnd(review.referenceMonth) : null;
  const suspect = review.tzCheck.suspect;
  const nothing = review.counts.entries + review.counts.series === 0;
  const blocked = nothing || stale || replanning || committing || (suspect && !ack);

  // Set when an edit is refused or a field is left unusable; see confirmNow.
  const rejected = useRef(false);
  const [fixFirst, setFixFirst] = useState(false);

  const editSeries = (id: string, patch: ImportSeriesPatch): string | null => {
    const r = editImportSeries(review, id, patch);
    if (!r.ok) {
      rejected.current = true;
      return r.errors[0] ?? 'badAmount';
    }
    onChange(r.value);
    return null;
  };

  // Amount and percentage fields apply when they lose focus. On iOS, tapping
  // a button does not take focus from a text field, so a figure just typed
  // would be left out of the import: leave the field first. If what it holds
  // is not usable, nothing is imported until it is put right.
  const confirmNow = (e: MouseEvent<HTMLButtonElement>): void => {
    rejected.current = false;
    const el = document.activeElement;
    if (el instanceof HTMLElement && el !== e.currentTarget) el.blur();
    if (rejected.current) {
      setFixFirst(true);
      return;
    }
    setFixFirst(false);
    onConfirm();
  };

  const setEmoji = (id: string, emoji: string): void => {
    const r = editImportTag(review, id, { emoji });
    if (r.ok) onChange(r.value);
  };

  return (
    <div className="import-review" data-plan-ms={Math.round(planMs)} data-plan-where={planWhere} aria-busy={replanning}>
      {/* Summary */}
      <section aria-labelledby="import-summary" className="import-section">
        <h2 id="import-summary" className="sr-only">
          Summary
        </h2>
        <dl className="import-counts" data-testid="import-counts">
          <div>
            <dt>Entries</dt>
            <dd>{review.counts.entries.toLocaleString('en-IN')}</dd>
          </div>
          <div>
            <dt>Repeating</dt>
            <dd>
              {review.counts.series.toLocaleString('en-IN')}
              <span className="import-counts__sub">{review.counts.activeSeries.toLocaleString('en-IN')} running</span>
            </dd>
          </div>
          <div>
            <dt>Tags</dt>
            <dd>
              {review.counts.tags.toLocaleString('en-IN')}
              <span className="import-counts__sub">{counts.newTags.toLocaleString('en-IN')} new</span>
            </dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd className="import-counts__dates">
              {review.firstDate && review.lastDate
                ? `${monthLabel(review.firstDate)} – ${monthLabel(review.lastDate)}`
                : '—'}
              {review.firstDate && review.lastDate && (
                <span className="import-counts__sub">
                  {dateLabel(review.firstDate)} to {dateLabel(review.lastDate)}
                </span>
              )}
            </dd>
          </div>
        </dl>
        <p className="group-footer">
          From {plural(review.counts.rows, 'row', 'rows')}: {plural(review.counts.entries, 'one-off entry', 'one-off entries')}{' '}
          and {plural(review.counts.series, 'repeating item', 'repeating items')} that stand for the rest.
        </p>
      </section>

      {/* Warnings, above everything else */}
      {warnings.length > 0 && (
        <section aria-labelledby="import-warnings" className="import-section">
          <h2 id="import-warnings" className="group-title">
            Check Before Importing
          </h2>
          <div className="import-warnings" data-testid="import-warnings">
            {warnings.map((w) => (
              <WarningCard key={w.id} warning={w} review={review} symbol={symbol} onTz={onTz} />
            ))}
          </div>
        </section>
      )}

      <h2 className="sr-only">Time Zone</h2>
      <ZoneRow tz={tz} onChange={onTz} disabled={committing} />
      <p className="group-footer" role="status" aria-live="polite">
        {replanning
          ? 'Reading the files again in this zone…'
          : planError
            ? `Could not read the files in this zone: ${planError}`
            : 'Changing the zone reads the files again and resets any edits below.'}
      </p>

      {/* Series */}
      <section aria-labelledby="import-series" className="import-section">
        <h2 id="import-series" className="group-title">
          Repeating Items
        </h2>
        {review.series.length === 0 ? (
          <p className="group-footer">No repeating items were found: every row is imported as a one-off entry.</p>
        ) : (
          <>
            <p className="group-footer import-section__lead">
              Nudget exported each repeating item as one row a month. Check how often each is really due; tap one to
              change it. Changing how often rescales the amount.
            </p>
            {active.length > 0 && (
              <>
                <h3 className="import-subtitle">Still Running ({active.length.toLocaleString('en-IN')})</h3>
                <ul className="group import-series-list" aria-label="Repeating Items Still Running">
                  {active.map((s) => (
                    <SeriesItem key={s.id} series={s} tag={tagsById.get(s.tagId)} symbol={symbol} defaultEnd={defaultEnd} onEdit={editSeries} onInvalid={() => (rejected.current = true)} />
                  ))}
                </ul>
              </>
            )}
            {ended.length > 0 && (
              <details className="import-details" open={active.length === 0}>
                <summary>
                  <span>Ended ({ended.length.toLocaleString('en-IN')})</span>
                  <Chevron className="import-details__chev" />
                </summary>
                <ul className="group import-series-list" aria-label="Repeating Items That Ended">
                  {ended.map((s) => (
                    <SeriesItem key={s.id} series={s} tag={tagsById.get(s.tagId)} symbol={symbol} defaultEnd={defaultEnd} onEdit={editSeries} onInvalid={() => (rejected.current = true)} />
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </section>

      {/* Tags */}
      <section aria-labelledby="import-tags" className="import-section">
        <h2 id="import-tags" className="group-title">
          Tags
        </h2>
        {created.length > 0 && (
          <>
            <p className="group-footer import-section__lead">
              New tags, most used first. Tap an emoji to change it.
            </p>
            <ul className="group import-tags" aria-label="Tags to Create" data-testid="import-new-tags">
              {created.map((t) => (
                <TagRow key={t.id} name={t.name} kind={t.kind} uses={t.uses} emoji={t.emoji ?? ''} onEmoji={(e) => setEmoji(t.id, e)} />
              ))}
            </ul>
          </>
        )}
        {matched.length > 0 && (
          <ul className="group import-tags" aria-label="Tags That Match Existing Ones">
            {matched.map((t) => (
              <li key={t.id} className="group__row">
                <span className="import-tag__emoji" aria-hidden="true">
                  {t.emoji ?? <TagGlyph className="glyph-tag" />}
                </span>
                <span className="row-text import-tag__text">
                  <span>{t.name}</span>
                  <span className="row-text__sub">
                    {t.kind === 'income' ? 'Income' : 'Expense'} · {plural(t.uses, 'use', 'uses')}
                  </span>
                </span>
                <span className="import-tag__match">matches existing</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Monthly totals */}
      {rows.length > 0 && (
        <section aria-labelledby="import-months" className="import-section">
          <h2 id="import-months" className="group-title">
            Monthly Totals
          </h2>
          <p className="group-footer import-section__lead">
            Compare with Nudget’s monthly totals. Lekka’s figure is first; the file’s own sum is under it. <Check className="glyph-inline" />
            <span className="sr-only">A tick</span> means they
            agree to within {symbol}1.
          </p>
          <div className="group import-months">
            <MonthsTable rows={rows} symbol={symbol} testId="import-months" />
          </div>
          <p className="group-footer" data-testid="import-months-all" data-off={offRows.length}>
            {offRows.length === 0
              ? `Across all ${plural(allRows.length, 'month', 'months')} in the files, Lekka’s figures agree with the files’ own sums to within ${symbol}1.`
              : `Lekka differs from the files’ own sums in ${offRows.length.toLocaleString('en-IN')} of ${plural(allRows.length, 'month', 'months')}: ${offRows
                  .slice(0, 6)
                  .map((r) => r.label)
                  .join(', ')}${offRows.length > 6 ? ', …' : ''}. That is expected only if you changed an amount or a date above.`}
          </p>
          {olderRows.length > 0 && (
            <details className="import-details">
              <summary>
                <span>Earlier Months ({olderRows.length.toLocaleString('en-IN')})</span>
                <Chevron className="import-details__chev" />
              </summary>
              <div className="group import-months">
                <MonthsTable rows={olderRows} symbol={symbol} testId="import-months-earlier" />
              </div>
            </details>
          )}
          {review.counts.skippedLines > 0 && (
            <p className="group-footer">
              Skipped lines are in neither figure: Nudget’s own totals include them.
            </p>
          )}
        </section>
      )}

      {/* Confirm */}
      <div className="import__actions import__actions--review">
        {suspect && (
          <label className="import-ack" htmlFor={ackId}>
            <input id={ackId} type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>Import in {zoneLabel(review.tz)} Anyway</span>
          </label>
        )}
        {fixFirst && (
          <p className="sheet-error" role="alert">
            A repeating item above has an amount or percentage that cannot be used. Correct it, then import.
          </p>
        )}
        {commitError && (
          <p className="sheet-error" role="alert">
            {commitError}
          </p>
        )}
        <button
          type="button"
          className="btn btn--primary btn--large"
          disabled={blocked}
          aria-busy={committing}
          onClick={confirmNow}
          data-testid="import-confirm"
        >
          {committing ? (
            <>
              <span className="import-spinner" aria-hidden="true" /> Importing…
            </>
          ) : (
            'Import'
          )}
        </button>
        <p className="group-footer import__confirm-note">
          {nothing
            ? 'There is nothing to import.'
            : `Adds ${plural(counts.entries, 'entry', 'entries')}, ${plural(counts.series, 'repeating item', 'repeating items')} and ${plural(counts.newTags, 'new tag', 'new tags')}. A snapshot is taken first, so it can be undone.`}
        </p>
      </div>
    </div>
  );
}

function MonthsTable({ rows, symbol, testId }: { readonly rows: readonly MonthRow[]; readonly symbol: string; readonly testId: string }) {
  return (
    <table data-testid={testId}>
      <thead>
        <tr>
          <th scope="col">Month</th>
          <th scope="col">Income</th>
          <th scope="col">Spending</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.month} data-month={r.month}>
            <th scope="row">{r.label}</th>
            <MonthCell lekka={r.income} file={r.fileIncome} ok={r.incomeOk} symbol={symbol} kind="income" />
            <MonthCell lekka={r.spending} file={r.fileSpending} ok={r.spendingOk} symbol={symbol} kind="expense" />
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MonthCell({
  lekka,
  file,
  ok,
  symbol,
  kind,
}: {
  readonly lekka: number;
  readonly file: number;
  readonly ok: boolean;
  readonly symbol: string;
  readonly kind: 'income' | 'expense';
}) {
  const diff = Math.abs(lekka - file);
  return (
    <td className={ok ? 'is-ok' : 'is-off'} data-ok={ok}>
      <span className={`import-months__lekka ${kind === 'income' ? 'import-income' : 'import-expense'}`}>
        {formatMoney(lekka, symbol)}
      </span>
      <span className="import-months__file">
        file {formatMoney(file, symbol)}{' '}
        {ok ? (
          <span className="import-ok" role="img" aria-label="matches">
            <Check size={16} />
          </span>
        ) : (
          <span className="import-off">differs by {formatMoney(diff, symbol)}</span>
        )}
      </span>
    </td>
  );
}

function TagRow({
  name,
  kind,
  uses,
  emoji,
  onEmoji,
}: {
  readonly name: string;
  readonly kind: 'income' | 'expense';
  readonly uses: number;
  readonly emoji: string;
  readonly onEmoji: (e: string) => void;
}) {
  const id = useId();
  return (
    <li className="group__row">
      <input
        id={id}
        className="import-tag__emoji-input"
        type="text"
        autoComplete="off"
        spellCheck={false}
        aria-label={`Emoji for ${name}`}
        placeholder="＋"
        value={emoji}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          // Anything that is not an emoji is ignored: the field keeps its value.
          const next = emojiFromInput(e.target.value, emoji);
          if (next !== null && next !== emoji) onEmoji(next);
        }}
      />
      <label className="row-text import-tag__text" htmlFor={id}>
        <span>{name}</span>
        <span className="row-text__sub">
          {kind === 'income' ? 'Income' : 'Expense'} · {plural(uses, 'use', 'uses')}
        </span>
      </label>
      <span className="import-tag__new">new</span>
    </li>
  );
}

function IssueList({ issues, review }: { readonly issues: readonly ImportIssue[]; readonly review: ImportReview }) {
  return (
    <ul className="import-issues">
      {issues.map((i) => {
        const amount = i.code === 'negativeAmount' ? issueAmount(i) : null;
        return (
          <li key={`${i.file}:${i.line}:${i.code}`}>
            <span className="import-issues__where">
              {fileName(review, i.file)}, line {i.line}
            </span>
            <span className="import-issues__why">
              {issueText(i.code)}
              {amount && <strong> ({amount})</strong>}
            </span>
            <code className="import-issues__text">{i.text}</code>
          </li>
        );
      })}
    </ul>
  );
}

/** A warning's title after a drawn mark: info, or a warning triangle when `strong`. */
function WarningTitle({ strong = false, children }: { readonly strong?: boolean; readonly children: ReactNode }) {
  return (
    <p className="import-warning__title">
      {strong ? <WarningGlyph className="import-warning__icon" /> : <InfoGlyph className="import-warning__icon" />}
      {children}
    </p>
  );
}

function WarningCard({
  warning: w,
  review,
  symbol,
  onTz,
}: {
  readonly warning: ReviewWarning;
  readonly review: ImportReview;
  readonly symbol: string;
  readonly onTz: (tz: string) => void;
}) {
  const now = useClock().now();
  switch (w.id) {
    case 'nothing':
      return (
        <div className="import-warning import-warning--strong" role="alert">
          <WarningTitle strong>Nothing to import</WarningTitle>
          <p>No rows could be read from the chosen files. Check that they are the files Nudget exported.</p>
        </div>
      );
    case 'timezone':
      return <ZoneWarning offset={w.offsetMinutes} found={w.found} best={w.best} tz={review.tz} at={zoneSampleTimes(review, now)} onTz={onTz} />;
    case 'ignored':
      return (
        <div className="import-warning" role="note">
          <WarningTitle>
            {w.files.length === 1 ? 'A file was ignored' : `${w.files.length} files were ignored`}
          </WarningTitle>
          <p>
            {review.issues
              .filter((i) => (i.code === 'badHeader' || i.code === 'duplicateFile') && w.files.includes(i.file))
              .map((i) => (i.code === 'duplicateFile' ? 'A second file of the same kind was chosen.' : 'A file is not a Nudget export.'))
              .join(' ')}{' '}
            Only the first expenses file and the first incomes file are read.
          </p>
        </div>
      );
    case 'skipped': {
      const list = skippedIssues(review.issues).filter((i) => i.code !== 'badHeader' && i.code !== 'duplicateFile');
      const negative = list.filter((i) => i.code === 'negativeAmount');
      return (
        <div className="import-warning import-warning--strong" role="note" data-testid="import-skipped">
          <WarningTitle strong>{plural(w.count, 'line', 'lines')} will not be imported</WarningTitle>
          {negative.length > 0 && (
            <p>
              {plural(negative.length, 'line has', 'lines have')} a negative amount (
              {negative
                .slice(0, 5)
                .map((i) => issueAmount(i) ?? '?')
                .join(', ')}
              {negative.length > 5 ? ', …' : ''}). Lekka stores positive amounts only: enter these yourself after the
              import if you need them.
            </p>
          )}
          <p>Monthly totals below leave them out too, so they may differ from Nudget’s by those amounts.</p>
          <details className="import-details import-details--inline">
            <summary>
              <span>Show the Lines</span>
              <Chevron className="import-details__chev" />
            </summary>
            <IssueList issues={list} review={review} />
          </details>
        </div>
      );
    }
    case 'ended':
      return (
        <div className="import-warning" role="note" data-testid="import-ended">
          <WarningTitle>Every repeating item looks ended</WarningTitle>
          <p>
            The newest repeating rows are from{' '}
            {w.newestSeriesMonth ? monthLabel(w.newestSeriesMonth) : 'no month'}, but the files run to{' '}
            {monthLabel(w.referenceMonth)}. If the export was made early in a month, items still running are shown as
            ended: open each one that still runs and tap “Still running”.
          </p>
        </div>
      );
    case 'flagged': {
      const entries = new Map(review.entries.map((e) => [e.id, e]));
      const tags = new Map(review.tags.map((t) => [t.id, t]));
      const kept = keptIssues(review.issues);
      return (
        <div className="import-warning" role="note" data-testid="import-flagged">
          <WarningTitle>{plural(w.count, 'entry', 'entries')} to check</WarningTitle>
          <p>Imported as one-off entries, but they look unusual. You can edit them after the import.</p>
          <details className="import-details import-details--inline">
            <summary>
              <span>Show the Entries</span>
              <Chevron className="import-details__chev" />
            </summary>
            <ul className="import-issues">
              {review.flagged.map((f) => {
                const e = entries.get(f.entryId);
                const t = e ? tags.get(e.tagId) : undefined;
                return (
                  <li key={f.entryId}>
                    <span className="import-issues__where">
                      {fileName(review, f.file)}, line {f.line}
                    </span>
                    {e && (
                      <span className="import-issues__entry">
                        {dateLabel(e.date)} · {t?.name ?? ''}
                        {e.memo ? ` · ${e.memo}` : ''} · {moneyExact(e.amountMinor, symbol)}
                      </span>
                    )}
                    <span className="import-issues__why">{flagText(f.reason)}</span>
                  </li>
                );
              })}
            </ul>
            {kept.length > 0 && (
              <>
                <p className="import-issues__more">Also read with a note:</p>
                <IssueList issues={kept} review={review} />
              </>
            )}
          </details>
        </div>
      );
    }
  }
}

function ZoneWarning({
  offset,
  found,
  best,
  tz,
  at,
  onTz,
}: {
  readonly offset: number;
  readonly found: number;
  readonly best: number;
  readonly tz: string;
  /** Instants in the data's own months: a zone's offset then, not today's, is what counts. */
  readonly at: readonly number[];
  readonly onTz: (tz: string) => void;
}) {
  const [a0, a1] = at;
  const suggestions = useMemo(
    () =>
      zonesWithOffset(
        allTimeZones([deviceTimeZone()]),
        offset,
        [a0, a1].filter((t): t is number => t !== undefined),
        [deviceTimeZone()],
        3,
        [tz],
      ),
    [offset, a0, a1, tz],
  );
  return (
    <div className="import-warning import-warning--strong" role="alert" data-testid="import-tz-warning">
      <WarningTitle strong>The time zone looks wrong</WarningTitle>
      <p>
        In {zoneLabel(tz)}, {plural(found, 'row falls', 'rows fall')} at midnight on the 1st, where Nudget put repeating
        items. At {formatOffset(offset)}, {plural(best, 'row does', 'rows do')}. In the wrong zone repeating items are
        not found and rows land in the wrong month, so every monthly total is off.
      </p>
      {suggestions.length > 0 && (
        <div className="import-warning__actions">
          {suggestions.map((z) => (
            <button key={z} type="button" className="btn btn--secondary" onClick={() => onTz(z)}>
              Use {zoneLabel(z)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

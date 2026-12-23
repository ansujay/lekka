// The Nudget import flow (BRIEF §9): pick the exported files, review what
// will be imported, confirm. A full-screen page over the app, as its own
// lazy chunk. The files are read on this device; nothing leaves it. Nothing
// is written until the user confirms the review.
import { useEffect, useMemo, useRef, useState } from 'react';
import '../../ui/controls.css';
import './import.css';
import { importAdditions, priorImportCount, type ImportReview } from '../../core/import';
import { useApp, useAppState } from '../../state/react';
import { requestTab } from '../../state/nav';
import { closeImport } from './importHost';
import { addPicked, deviceTimeZone, tagsSignature, type PickedFile } from './importView';
import { createPlanner, type PlanResult } from './planner';
import { PickStep } from './PickStep';
import { PriorImport } from './PriorImport';
import { ReviewStep } from './ReviewStep';
import { DoneStep, type DoneSummary } from './DoneStep';

type Step = 'pick' | 'review' | 'done';

export type PlanState =
  | { readonly status: 'idle' }
  | { readonly status: 'planning'; readonly key: string }
  | { readonly status: 'ready'; readonly key: string; readonly result: PlanResult }
  | { readonly status: 'error'; readonly key: string; readonly message: string };

function planKey(files: readonly PickedFile[], tz: string): string {
  return `${tz}\u0000${files.map((f) => `${f.name}:${f.size}`).join('\u0000')}`;
}

const MONTHS_SHOWN = 6;

export default function ImportFlow() {
  const app = useApp();
  const ready = useAppState((s) => s.status === 'ready');
  const prior = useAppState((s) => (s.status === 'ready' ? priorImportCount(s.dataset) : 0));
  const [step, setStep] = useState<Step>('pick');
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [tz, setTz] = useState<string>(deviceTimeZone);
  const [plan, setPlan] = useState<PlanState>({ status: 'idle' });
  // The review being edited; reset whenever a new plan arrives.
  const [review, setReviewState] = useState<ImportReview | null>(null);
  // The newest review, readable in the same event that changed it (an edit
  // applied by leaving a field as Import is pressed must be in what is written).
  const reviewRef = useRef<ImportReview | null>(null);
  const setReview = (r: ImportReview): void => {
    reviewRef.current = r;
    setReviewState(r);
  };
  // The live tags the review was planned against (see confirm).
  const plannedTags = useRef('');
  const [planInfo, setPlanInfo] = useState<{ ms: number; where: PlanResult['where'] } | null>(null);
  const [done, setDone] = useState<DoneSummary | null>(null);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const planner = useMemo(() => createPlanner(), []);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => planner.dispose(), [planner]);

  // The bar's title shows once the large title has scrolled under it (design.md 8.3).
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    const h = titleRef.current;
    if (!h || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setCollapsed(!!e && !e.isIntersecting && e.boundingClientRect.top < 60), {
      rootMargin: '-56px 0px 0px 0px',
    });
    io.observe(h);
    return () => io.disconnect();
  }, []);

  // Start at the top of the page, and move focus to the step's title.
  useEffect(() => {
    window.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, [step]);

  const key = planKey(files, tz);
  const latest = useRef('');

  // Plan as soon as there is something to plan (and again when the zone
  // changes), so Review opens at once. Tags are matched against the app's
  // tags as they are now (docs/core-api.md §14.4). A newer plan wins.
  const runPlan = (nextFiles: readonly PickedFile[], nextTz: string): void => {
    const k = planKey(nextFiles, nextTz);
    latest.current = k;
    if (!nextFiles.some((f) => f.kind !== null)) {
      setPlan({ status: 'idle' });
      return;
    }
    setPlan({ status: 'planning', key: k });
    const existingTags = app.getState().dataset.tags;
    const sig = tagsSignature(existingTags);
    const opts = {
      tz: nextTz,
      existingTags,
      today: app.clock.today(),
      months: MONTHS_SHOWN,
    };
    planner
      .plan(
        nextFiles.map((f) => f.text),
        opts,
      )
      .then(
        (result) => {
          if (latest.current !== k) return;
          setPlan({ status: 'ready', key: k, result });
          plannedTags.current = sig;
          setReview(result.review);
          setPlanInfo({ ms: result.ms, where: result.where });
        },
        (e: unknown) => {
          if (latest.current !== k) return;
          setPlan({ status: 'error', key: k, message: e instanceof Error ? e.message : String(e) });
        },
      );
  };

  const onFiles = (added: PickedFile[]): void => {
    const next = addPicked(files, added);
    setFiles(next);
    runPlan(next, tz);
  };

  const removeFile = (name: string, size: number): void => {
    const next = files.filter((f) => !(f.name === name && f.size === size));
    setFiles(next);
    runPlan(next, tz);
  };

  const changeTz = (z: string): void => {
    setTz(z);
    runPlan(files, z);
  };

  const confirm = (): void => {
    const final = reviewRef.current;
    if (!final || committing) return;
    // Tags are matched by name when the files are read (core-api §14.4). If
    // the app's tags have changed since (another window), what was reviewed
    // no longer describes what would be written: read the files again.
    if (tagsSignature(app.getState().dataset.tags) !== plannedTags.current) {
      setCommitError('Your tags changed while this was open, so nothing was imported. The files have been read again: check the review, then import.');
      runPlan(files, tz);
      return;
    }
    setCommitting(true);
    setCommitError(null);
    app.commitImport((existing, now) => importAdditions(final, existing, now)).then(
      (res) => {
        setCommitting(false);
        if (res.refused) {
          setCommitError(
            'Lekka already holds data from a Nudget import, so nothing was imported. To import again, restore the snapshot taken before the earlier import (Settings → Snapshots), then import.',
          );
          return;
        }
        setDone({
          entries: res.additions.entries.length,
          series: res.additions.series.length,
          tags: res.additions.tags.length,
          firstDate: final.firstDate,
          lastDate: final.lastDate,
        });
        setStep('done');
      },
      () => {
        setCommitting(false);
        setCommitError('The import could not be saved, so nothing was changed. Free up some storage and try again.');
      },
    );
  };

  const finish = (tab: 'transactions' | 'history'): void => {
    requestTab(tab);
    closeImport();
  };

  let body;
  let title: string;
  let leading: { label: string; onClick: () => void } | null = { label: 'Cancel', onClick: closeImport };
  if (step === 'done' && done) {
    title = 'Import complete';
    leading = null;
    body = <DoneStep summary={done} onFinish={finish} />;
  } else if (prior > 0 && !committing) {
    title = 'Import from Nudget';
    body = <PriorImport count={prior} />;
  } else if (step === 'review' && review && planInfo) {
    title = 'Review import';
    leading = { label: 'Back', onClick: () => setStep('pick') };
    body = (
      <ReviewStep
        key={review.tz}
        review={review}
        planMs={planInfo.ms}
        planWhere={planInfo.where}
        tz={tz}
        onTz={changeTz}
        replanning={plan.status === 'planning'}
        planError={plan.status === 'error' ? plan.message : null}
        onChange={setReview}
        onConfirm={confirm}
        committing={committing}
        commitError={commitError}
      />
    );
  } else {
    title = 'Import from Nudget';
    body = (
      <PickStep
        files={files}
        onFiles={onFiles}
        onRemove={removeFile}
        tz={tz}
        onTz={changeTz}
        plan={plan.status !== 'idle' && plan.key === key ? plan : { status: 'idle' }}
        ready={ready}
        onReview={() => setStep('review')}
      />
    );
  }

  return (
    <div className="import" data-step={step}>
      <div className="import__bar glass glass--flat">
        {leading ? (
          <button type="button" className="btn-plain import__lead" onClick={leading.onClick} disabled={committing}>
            {leading.label}
          </button>
        ) : (
          <span />
        )}
        <span className={`import__bar-title${collapsed ? ' is-shown' : ''}`} aria-hidden="true">
          {title}
        </span>
        <span />
      </div>
      <main className={`import__body${step === 'review' && prior === 0 ? ' import__body--wide' : ''}`} aria-labelledby="import-title">
        <h1 id="import-title" className="import__title" ref={titleRef} tabIndex={-1}>
          {title}
        </h1>
        {body}
      </main>
    </div>
  );
}

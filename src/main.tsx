import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReceiptDetails } from './fields.tsx';
import { CounterItems, DeliveryItems, ItemHeading, type ConfirmRemoval, type ItemView } from './items.tsx';
import { receiptCsv } from './receipt-csv.ts';
import { Brand, OwnerAccess } from './owner-access.tsx';
import { receiptClient, ReceiptRequestError } from './receipt-client.ts';
import { createDraft, createDrafts, hasEdits, reviewDraft, validateDetails, type Draft, type Issues, type ReceiptType } from './receipts.ts';
import { ReceiptReview } from './review.tsx';
import { ReceiptHistory, SavedPdf } from './saved-receipts.tsx';
import type { ReceiptExport } from './server/issuance.ts';
import './styles.css';

const steps = ['Details', 'Items', 'Review'] as const;
type Step = (typeof steps)[number];
type Confirmation = { heading: string; action: string; run: () => void };
type Access = { workspaceId: string; active: boolean; expire: () => void; signOut: () => Promise<void> };

function useItemView() {
  const [choice, setChoice] = useState<ItemView>();
  const [wide, setWide] = useState(() => matchMedia('(min-width: 768px)').matches);
  useEffect(() => {
    const query = matchMedia('(min-width: 768px)');
    const resize = () => setWide(query.matches);
    query.addEventListener('change', resize);
    return () => query.removeEventListener('change', resize);
  }, []);
  return [choice ?? (wide ? 'grid' : 'cards'), setChoice] as const;
}

function useKeyboardSpace() {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => setCompact(viewport.height + 120 < window.innerHeight);
    resize();
    viewport.addEventListener('resize', resize);
    return () => viewport.removeEventListener('resize', resize);
  }, []);
  return compact;
}

function ConfirmDialog({ confirmation, onClose }: { confirmation: Confirmation; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const safeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    const element = dialog.current!;
    element.showModal();
    safeButton.current?.focus();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
      else document.getElementById('step-heading')?.focus();
    };
  }, []);
  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-heading" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id="confirm-heading">{confirmation.heading}</h2>
      <div className="dialog-actions">
        <button type="button" className="button" ref={safeButton} onClick={onClose}>Keep editing</button>
        <button type="button" className="button danger" onClick={() => { onClose(); confirmation.run(); }}>{confirmation.action}</button>
      </div>
    </dialog>
  );
}

function App({ access }: { access?: Access }) {
  const [drafts, setDrafts] = useState(createDrafts);
  const [originalDetails, setOriginalDetails] = useState(() => ({ delivery: drafts.delivery.details, counter: drafts.counter.details }));
  const [type, setType] = useState<ReceiptType>('delivery');
  const [step, setStep] = useState<Step>('Details');
  const [attempted, setAttempted] = useState(false);
  const [invalidField, setInvalidField] = useState<{ id: string }>();
  const [confirm, setConfirm] = useState<Confirmation>();
  const [status, setStatus] = useState('');
  const [history, setHistory] = useState(false);
  const [viewer, setViewer] = useState<{ entry: ReceiptExport; print?: boolean }>();
  const [saving, setSaving] = useState(false);
  const [issueError, setIssueError] = useState<{ field?: string; message: string }>();
  const issued = useRef(new Map<string, { key: string; export?: ReceiptExport }>());
  const closeHistory = useCallback(() => setHistory(false), []);
  const [view, setView] = useItemView();
  const keyboardSpace = useKeyboardSpace();
  const draft = drafts[type];
  const activeIndex = steps.indexOf(step);
  const hasMounted = useRef(false);

  useLayoutEffect(() => {
    if (!hasMounted.current) { hasMounted.current = true; return; }
    if (invalidField) {
      document.getElementById(invalidField.id)?.focus();
      return;
    }
    const heading = document.getElementById('step-heading');
    heading?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step, invalidField]);

  function saveDraft(value: Draft) {
    setIssueError(undefined);
    setDrafts((current) => value.type === 'delivery' ? { ...current, delivery: value } : { ...current, counter: value });
  }

  function goTo(next: Step) {
    setAttempted(false);
    setInvalidField(undefined);
    setStatus('');
    setStep(next);
  }

  function showErrors(issues: Issues) {
    const firstInvalid = Object.keys(issues)[0];
    if (!firstInvalid) return false;
    setAttempted(true);
    setInvalidField({ id: firstInvalid });
    return true;
  }

  function continueTo(next: 'Items' | 'Review') {
    const detailIssues = validateDetails(draft.details);
    if (Object.keys(detailIssues).length) {
      setStep('Details');
      showErrors(detailIssues);
      return;
    }
    if (next === 'Review' && showErrors(reviewDraft(draft).issues)) return;
    goTo(next);
  }

  const requestConfirmation: ConfirmRemoval = (populated, heading, action, run) => {
    if (populated) setConfirm({ heading, action, run });
    else run();
  };

  function restart() {
    requestConfirmation(hasEdits(draft, originalDetails[type]), 'Discard this draft?', 'Discard draft', () => {
      const emptyDraft = type === 'delivery' ? createDraft('delivery') : createDraft('counter');
      saveDraft(emptyDraft);
      setOriginalDetails((previous) => ({ ...previous, [type]: emptyDraft.details }));
      goTo('Details');
    });
  }

  function downloadCsv() {
    const blob = new Blob([receiptCsv(draft)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ResiBilis-${type}-${draft.details.date}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus('CSV download started.');
  }

  async function viewPdf() {
    if (!access || saving) return;
    const revision = JSON.stringify(draft);
    let operation = issued.current.get(revision);
    if (operation?.export) { setViewer({ entry: operation.export }); return; }
    if (!operation) {
      operation = { key: crypto.randomUUID() };
      issued.current.set(revision, operation);
    }
    setSaving(true);
    setIssueError(undefined);
    setStatus('Generating and saving PDF…');
    try {
      operation.export = await receiptClient.issue(draft, operation.key, access.workspaceId);
      setViewer({ entry: operation.export });
    } catch (error) {
      if (error instanceof ReceiptRequestError && error.status === 401) access.expire();
      else if (error instanceof ReceiptRequestError && error.field) {
        setIssueError({ field: error.field, message: error.message });
        if (['company', 'from', 'date', 'received-by'].includes(error.field)) { setStep('Details'); setInvalidField({ id: error.field }); }
        if (/^(stock|size|item)-/.test(error.field)) { setStep('Items'); setInvalidField({ id: error.field }); }
      } else {
        const message = error instanceof ReceiptRequestError && error.status < 500 ? error.message : 'We couldn’t finish saving the PDF.';
        setIssueError({ message });
      }
    } finally {
      setSaving(false);
      setStatus('');
    }
  }

  async function signOut() {
    try { await access?.signOut(); }
    catch { setStatus('Couldn’t sign out. Try again.'); }
  }

  const issues = !attempted ? {} : step === 'Details' ? validateDetails(draft.details) : reviewDraft(draft).issues;
  if (issueError?.field) issues[issueError.field] = issueError.message;
  const issueCount = Object.keys(issues).length;

  if (viewer && access) return <SavedPdf entry={viewer.entry} workspaceId={access.workspaceId} printOnOpen={viewer.print} onBack={() => setViewer(undefined)} onExpire={access.expire} />;

  return (
    <>
      <header className="app-header"><div className="layout brand"><Brand />
        {access && <button type="button" className="button link-button" disabled={saving} onClick={signOut}>Sign out</button>}
      </div></header>
      <main className="layout workspace">
        <div className="workspace-heading"><h1>New receipt</h1>{access && <button id="history-trigger" type="button" className="button utility" disabled={saving} onClick={() => setHistory(true)}>History</button>}</div>
        <nav aria-label="Receipt steps">
          <ol className="stepper">
            {steps.map((entry, index) => (
              <li key={entry}>
                <button type="button" className="step" aria-current={entry === step ? 'step' : undefined} disabled={saving || index > activeIndex}
                  onClick={() => { if (entry !== step) goTo(entry); }}>
                  <span>{index + 1} · {index === activeIndex ? 'In progress' : index < activeIndex ? 'Done' : 'Pending'}</span>
                  <strong>{entry}</strong>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <form noValidate onSubmit={(event) => { event.preventDefault(); if (step === 'Details') continueTo('Items'); else if (step === 'Items') continueTo('Review'); }}>
          {issueError && <p className="error-summary" role="alert">{issueError.message}</p>}
          {issueCount > 0 && !issueError && <p className="error-summary" role="alert">Check {issueCount === 1 ? 'the highlighted field' : `${issueCount} highlighted fields`}.</p>}
          {step === 'Details' && <ReceiptDetails type={type} details={draft.details} issues={issues}
            onType={(value) => { setType(value); goTo('Details'); }} onDetails={(details) => saveDraft({ ...draft, details })} />}
          {step === 'Items' && <section className="surface items-panel" aria-labelledby="step-heading">
            <ItemHeading delivery={draft.type === 'delivery'} view={view} onView={setView} />
            {draft.type === 'delivery'
              ? <DeliveryItems draft={draft} view={view} issues={issues} onChange={saveDraft} confirm={requestConfirmation} />
              : <CounterItems draft={draft} view={view} issues={issues} onChange={saveDraft} confirm={requestConfirmation} />}
          </section>}
          {step === 'Review' && <ReceiptReview draft={draft} locked={saving} onEditDetails={() => goTo('Details')} onEditItems={() => goTo('Items')} />}

          <footer className={`action-bar${keyboardSpace ? ' action-in-flow' : ''}`}>
            {step !== 'Details' && <button type="button" className="button" disabled={saving} onClick={() => goTo(step === 'Items' ? 'Details' : 'Items')}>Back</button>}
            {step === 'Review' && <button type="button" className="button" disabled={saving} onClick={restart}>New receipt</button>}
            {step === 'Details' && <button type="submit" className="button primary">Continue to items</button>}
            {step === 'Items' && <button type="submit" className="button primary">Review receipt</button>}
            {step === 'Review' && <button type="button" className={`button${access ? '' : ' primary'}`} disabled={saving} onClick={downloadCsv}>Save CSV</button>}
            {step === 'Review' && access && <button type="button" className="button primary" disabled={saving} onClick={viewPdf}>
              {saving ? 'Saving PDF…' : issueError && !issueError.field ? 'Retry' : 'View PDF'}
            </button>}
          </footer>
          <p className="status" role="status">{status}</p>
        </form>
      </main>
      {confirm && (!access || access.active) && <ConfirmDialog confirmation={confirm} onClose={() => setConfirm(undefined)} />}
      {history && access?.active && <ReceiptHistory workspaceId={access.workspaceId} onClose={closeHistory} onOpen={(entry, print) => setViewer({ entry, print })} onExpire={access.expire} />}
    </>
  );
}

const manualPreview = import.meta.env.DEV && import.meta.env.VITE_RESIBILIS_API !== 'enabled';
createRoot(document.getElementById('root')!).render(manualPreview ? <App /> : <OwnerAccess>{(access) => <App access={access} />}</OwnerAccess>);

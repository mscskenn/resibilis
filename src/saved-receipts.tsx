import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Brand } from './owner-access.tsx';
import { displayDate } from './receipts.ts';
import { pdfUrl, receiptClient, ReceiptRequestError } from './receipt-client.ts';
import type { ReceiptExport } from './server/issuance.ts';

function typeLabel(type: ReceiptExport['type']) {
  return type === 'delivery' ? 'Delivery Receipt' : 'Counter Receipt';
}

function savedTime(instant: string) {
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(instant));
}

export function ReceiptHistory({ workspaceId, onClose, onOpen, onExpire }: {
  workspaceId: string;
  onClose: () => void;
  onOpen: (entry: ReceiptExport, print?: boolean) => void;
  onExpire: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<ReceiptExport[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const trigger = document.activeElement;
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
      else document.getElementById('history-trigger')?.focus();
    };
  }, []);

  useEffect(() => {
    let active = true;
    receiptClient.history(workspaceId).then((result) => { if (active) setEntries(result); }).catch((error) => {
      if (!active) return;
      if (error instanceof ReceiptRequestError && error.status === 401) { onClose(); onExpire(); }
      else setFailed(true);
    });
    return () => { active = false; };
  }, [attempt, onClose, onExpire, workspaceId]);

  return (
    <dialog className="history-dialog" ref={dialog} aria-labelledby="history-heading" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="section-header history-header"><h2 id="history-heading">Receipt history</h2><button type="button" className="button utility" onClick={onClose}>Done</button></header>
      <div className="history-content">
        {failed && <><p role="alert">Couldn’t load receipt history.</p><button type="button" className="button" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Retry</button></>}
        {!failed && entries === undefined && <p role="status">Loading receipt history…</p>}
        {entries?.length === 0 && <div className="history-empty"><h3>No receipts yet.</h3><p>Your generated PDFs will appear here.</p></div>}
        {!!entries?.length && <ul className="history-list">
          {entries.map((entry) => <li key={entry.id}>
            <div className="history-details"><h3>{entry.receiptNumbers.join(', ')}</h3><p>{typeLabel(entry.type)} · {entry.company}</p>
              <p className="muted">Receipt date {displayDate(entry.receiptDate)} · Saved {savedTime(entry.savedAt)}</p></div>
            <div className="history-actions"><button type="button" className="button utility" onClick={() => onOpen(entry)}>Open</button>
              <button type="button" className="button utility" onClick={() => onOpen(entry, true)}>Print</button>
              <a className="button utility" href={pdfUrl(entry.id, true)} download={entry.filename}>Download</a></div>
          </li>)}
        </ul>}
      </div>
    </dialog>
  );
}

export function SavedPdf({ entry, workspaceId, onBack, onExpire, printOnOpen }: {
  entry: ReceiptExport;
  workspaceId: string;
  onBack: () => void;
  onExpire: () => void;
  printOnOpen?: boolean;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const pendingPrint = useRef(printOnOpen);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    const abort = new AbortController();
    let objectUrl = '';
    receiptClient.pdf(entry.id, abort.signal, workspaceId).then((blob) => {
      if (abort.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch((cause) => {
      if (abort.signal.aborted) return;
      if (cause instanceof ReceiptRequestError && cause.status === 401) onExpire();
      else setError('Couldn’t open the PDF.');
    });
    return () => { abort.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [entry.id, attempt, onExpire, workspaceId]);

  function print() {
    try {
      const window = frame.current?.contentWindow;
      if (!window) return;
      window.focus();
      window.print();
    } catch {
      setError('Couldn’t print the PDF. Open it in your browser to print.');
    }
  }

  return (
    <>
      <header className="app-header"><div className="layout brand"><Brand /></div></header>
      <main className="layout workspace saved-viewer">
        <div className="section-header"><h1 ref={heading} tabIndex={-1}>Receipt PDF</h1><button className="button utility" type="button" onClick={onBack}>Back</button></div>
        <div className="surface saved-details">
          <div><h2>{entry.receiptNumbers.join(', ')}</h2><p className="muted">{typeLabel(entry.type)} · {entry.pageCount} {entry.pageCount === 1 ? 'sheet' : 'sheets'} · A4</p></div>
          <span className="saved-status">Saved to History</span>
        </div>
        {!url && !error && <p role="status">Opening saved PDF…</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
        {url && <iframe ref={frame} className="pdf-frame" title="Saved receipt PDF" src={`${url}#view=FitH`} onLoad={() => {
          if (pendingPrint.current) { pendingPrint.current = false; print(); }
        }} />}
        <div className="viewer-actions">
          <button type="button" className="button" disabled={!url} onClick={print}>Print</button>
          <a className="button primary" href={pdfUrl(entry.id, true)} download={entry.filename}>Download</a>
          <a className="button utility" href={pdfUrl(entry.id)} target="_blank" rel="noopener">Open PDF</a>
          {error && !url && <button type="button" className="button utility" onClick={() => { setError(''); setAttempt((value) => value + 1); }}>Retry</button>}
        </div>
      </main>
    </>
  );
}

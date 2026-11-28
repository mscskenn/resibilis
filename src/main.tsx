import { useLayoutEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { OwnerAccess, type WorkspaceAccess } from './owner-access.tsx';
import { pdfUrl, receiptClient, ReceiptRequestError } from './receipt-client.ts';
import { mountWorkspace } from './v31/app.mjs';
import { prepareWorkspaceDraft } from './v31/draft.ts';
import markup from './v31/workspace.html?raw';
import './access.css';
import './v31/counter-sizes.css';

const localDemo = import.meta.env.DEV && import.meta.env.VITE_RESIBILIS_API !== 'enabled';
const workspaceMarkup = { __html: markup };

function Workspace({ access }: { access: WorkspaceAccess }) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(access);
  const mounted = useRef<ReturnType<typeof mountWorkspace>>(null);
  const { workspaceId } = access;

  useLayoutEffect(() => { latest.current = access; }, [access]);

  useLayoutEffect(() => {
    const element = root.current!;
    const requireActive = () => {
      if (latest.current.locked) throw new ReceiptRequestError(401, 'Sign in to access your receipt workspace.');
    };
    const workspace = mountWorkspace(element, {
      active: () => latest.current.active,
      senderName: () => latest.current.senderName,
      expire: () => {
        if (!latest.current.locked) latest.current.expire();
        workspace.suspend();
      },
      hasRememberedAccount: () => latest.current.hasRememberedAccount(),
      openOverview: () => latest.current.openOverview(),
      signOut: localDemo ? undefined : (forgetAccount) => latest.current.signOut(forgetAccount),
      prepare: prepareWorkspaceDraft,
      issue: async (draft, key) => {
        requireActive();
        return receiptClient.issue(draft, key, workspaceId);
      },
      history: async (after, filters, signal) => {
        requireActive();
        return receiptClient.historyPage(workspaceId, after, filters, signal);
      },
      pdf: async (id, signal) => {
        requireActive();
        return receiptClient.pdf(id, signal, workspaceId);
      },
      pdfUrl,
    });
    mounted.current = workspace;
    return () => {
      mounted.current = null;
      workspace.dispose();
    };
  }, [workspaceId]);

  useLayoutEffect(() => {
    if (access.locked) mounted.current?.suspend();
    else if (access.active) mounted.current?.resume();
  }, [access.active, access.locked]);

  return <div ref={root} dangerouslySetInnerHTML={workspaceMarkup} />;
}

createRoot(document.getElementById('root')!).render(<OwnerAccess>{(access) => <Workspace access={access} />}</OwnerAccess>);

import type { ReceiptType, Draft, ReceiptHistoryFilters } from '../receipts.ts';
import type { ReceiptExport } from '../server/issuance.ts';
import type { prepareWorkspaceDraft, WorkspaceDraft } from './draft.ts';

export type WorkspaceServices = {
  active: () => boolean;
  senderName: () => string | undefined;
  expire: () => void;
  signOut?: (forgetAccount: boolean) => Promise<void>;
  hasRememberedAccount?: () => boolean;
  openOverview?: () => void;
  prepare: (type: ReceiptType, draft: WorkspaceDraft, id: (row: object) => string) => ReturnType<typeof prepareWorkspaceDraft>;
  issue: (draft: Draft, key: string) => Promise<ReceiptExport>;
  history: (after: string | null, filters: ReceiptHistoryFilters, signal: AbortSignal) => Promise<{ entries: ReceiptExport[]; next: string | null }>;
  pdf: (id: string, signal: AbortSignal) => Promise<Blob>;
  pdfUrl: (id: string, download?: boolean) => string;
};

export function mountWorkspace(root: HTMLElement, services: WorkspaceServices): { resume: () => void; suspend: () => void; dispose: () => void };

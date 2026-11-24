import type { Draft, ReceiptHistoryFilters } from './receipts.ts';
import type { ReceiptExport } from './server/issuance.ts';
import { workspaceHeader, type AuthenticatedWorkspaceSession, type WorkspaceSession } from './workspace-access.ts';

export class ReceiptRequestError extends Error {
  readonly status: number;
  readonly field?: string;

  constructor(status: number, message: string, field?: string) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, { ...init, cache: 'no-store', credentials: 'same-origin' });
  if (response.ok) return response;
  const body = await response.json().catch(() => ({})) as { message?: string; field?: string };
  throw new ReceiptRequestError(response.status, body.message || 'The request didn’t finish. Try again.', body.field);
}

function post(body: object, headers: Record<string, string> = {}): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) };
}

export const receiptClient = {
  async session(): Promise<WorkspaceSession> { return (await request('/api/session')).json(); },
  async challenge(): Promise<{ clientId: string; nonce: string }> { return (await request('/api/challenge', { method: 'POST' })).json(); },
  async signIn(credential: string, options: { inviteToken?: string; staySignedIn: boolean }): Promise<AuthenticatedWorkspaceSession> {
    return (await request('/api/session', post({ credential, ...options }))).json();
  },
  async signOut(workspaceId: string) { await request('/api/session', { method: 'DELETE', headers: { [workspaceHeader]: workspaceId } }); },
  async issue(draft: Draft, issueKey: string, workspaceId: string): Promise<ReceiptExport> {
    return (await request('/api/receipts', post({ draft, issueKey }, { [workspaceHeader]: workspaceId }))).json();
  },
  async history(workspaceId: string): Promise<ReceiptExport[]> {
    return (await request('/api/receipts', { headers: { [workspaceHeader]: workspaceId } })).json();
  },
  async historyPage(workspaceId: string, after: string | null, filters: ReceiptHistoryFilters, signal: AbortSignal): Promise<{ entries: ReceiptExport[]; next: string | null }> {
    const query = new URLSearchParams({ page: '1' });
    if (after) query.set('after', after);
    if (filters.date) query.set('date', filters.date);
    if (filters.type) query.set('type', filters.type);
    return (await request(`/api/receipts?${query}`, { signal, headers: { [workspaceHeader]: workspaceId } })).json();
  },
  async pdf(id: string, signal: AbortSignal, workspaceId: string) {
    return (await request(pdfUrl(id), { signal, headers: { [workspaceHeader]: workspaceId } })).blob();
  },
};

export function pdfUrl(id: string, download = false) {
  const path = `/api/pdf/${encodeURIComponent(id)}`;
  return download ? `${path}?download=1` : path;
}

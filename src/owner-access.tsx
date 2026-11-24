import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { receiptClient, ReceiptRequestError } from './receipt-client.ts';
import type { AuthenticatedWorkspaceSession } from './workspace-access.ts';

type GoogleButton = {
  initialize(config: { client_id: string; nonce: string; callback: (response: { credential: string }) => void }): void;
  renderButton(target: HTMLElement, config: { theme: string; size: string; text: string; width: number }): void;
  disableAutoSelect(): void;
};

function googleIdentity() {
  return (window as Window & { google?: { accounts?: { id?: GoogleButton } } }).google?.accounts?.id;
}

let googleScript: Promise<GoogleButton> | undefined;

function loadGoogle() {
  const loaded = googleIdentity();
  if (loaded) return Promise.resolve(loaded);
  googleScript ??= new Promise<GoogleButton>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      const google = googleIdentity();
      if (google) resolve(google);
      else reject(new Error('Google Sign-In is unavailable.'));
    };
    script.onerror = () => { script.remove(); reject(new Error('Google Sign-In is unavailable.')); };
    document.head.append(script);
  }).catch((error) => { googleScript = undefined; throw error; });
  return googleScript;
}

export function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true">
    <svg className="icon" viewBox="0 0 24 24"><path d="M6 3h9l3 3v15H6zM14 3v4h4M9 11h6m-6 4h6m-6 3h4" /></svg>
  </span>ResiBilis</span>;
}

function invitationFromUrl() {
  return new URLSearchParams(window.location.hash.slice(1)).get('invite') ?? undefined;
}

function SignIn({ onSuccess, expired, inviteToken }: { onSuccess: (session: AuthenticatedWorkspaceSession) => void; expired: boolean; inviteToken?: string }) {
  const button = useRef<HTMLDivElement>(null);
  const submitted = useRef(false);
  const [state, setState] = useState<'loading' | 'ready' | 'signing' | 'failed'>('loading');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let resize: ResizeObserver | undefined;
    const target = button.current!;
    setState('loading');
    submitted.current = false;
    target.replaceChildren();

    Promise.all([loadGoogle(), receiptClient.challenge()]).then(([google, challenge]) => {
      if (!active) return;
      google.initialize({ client_id: challenge.clientId, nonce: challenge.nonce, callback: async ({ credential }) => {
        if (!active || submitted.current) return;
        submitted.current = true;
        setState('signing');
        setMessage('');
        try {
          const session = await receiptClient.signIn(credential, inviteToken);
          if (active) onSuccess(session);
        } catch (error) {
          if (!active) return;
          setState('failed');
          setMessage(error instanceof Error ? error.message : 'Sign-in didn’t finish. Try again.');
        }
      } });
      let previousWidth = 0;
      const renderButton = () => {
        if (!active || submitted.current) return;
        const width = Math.max(200, Math.min(400, target.clientWidth));
        if (width === previousWidth) return;
        previousWidth = width;
        target.replaceChildren();
        google.renderButton(target, { theme: 'outline', size: 'large', text: 'signin_with', width });
      };
      renderButton();
      resize = new ResizeObserver(renderButton);
      resize.observe(target);
      setState('ready');
    }).catch(() => {
      if (active) { setState('failed'); setMessage('Sign-in didn’t finish. Try again.'); }
    });
    return () => { active = false; resize?.disconnect(); };
  }, [attempt, inviteToken, onSuccess]);

  return (
    <main className="login-layout">
      <div className="login-art" aria-hidden="true">
        <div className="login-illustration"><span className="login-receipt">
          <svg className="icon" viewBox="0 0 24 24"><path d="M6 3h9l3 3v15H6zM14 3v4h4M9 11h6m-6 4h6m-6 3h4" /></svg>
          <strong>Delivery receipt</strong><small>D001</small><i /><i /><i />
        </span></div>
        <div className="login-art-copy"><strong>Your receipts, organized.</strong><p>Create Delivery and Counter receipts and find saved PDFs in History.</p></div>
      </div>
      <section className="login-panel" aria-labelledby="login-heading">
        <Brand />
        <h1 id="login-heading">Sign in</h1>
        <p>{inviteToken === undefined ? 'Sign in with Google to open your private workspace.' : 'Sign in with the Google account that received the invitation.'}</p>
        {expired && <p className="info-note">Your session expired. Sign in to continue.</p>}
        <div className="google-button" ref={button} aria-hidden={state !== 'ready'} inert={state !== 'ready'} />
        {(state === 'loading' || state === 'signing') && <p className="muted" role="status">{state === 'signing' ? 'Signing in…' : 'Loading Google sign-in…'}</p>}
        {state === 'failed' && <><p className="field-error" role="alert">{message}</p><button type="button" className="button secondary" onClick={() => { setMessage(''); setAttempt((value) => value + 1); }}>Try again</button></>}
      </section>
    </main>
  );
}

type SessionState = { status: 'checking' | 'ready' | 'locked' | 'expired' | 'failed'; workspaceId?: string; senderName?: string };
type SessionChange = 'signed-in' | 'signed-out';
const sessionChannel = 'resibilis-session-change';

export type WorkspaceAccess = { workspaceId: string; senderName?: string; active: boolean; locked: boolean; expire: () => void; signOut: () => Promise<void> };

export function OwnerAccess({ children }: { children: (access: WorkspaceAccess) => ReactNode }) {
  const [{ status, workspaceId, senderName }, setSession] = useState<SessionState>({ status: 'checking' });
  const [inviteToken, setInviteToken] = useState(invitationFromUrl);
  const sessionRequest = useRef(0);
  const peers = useRef<BroadcastChannel>(null);

  const refreshSession = useCallback(async (clearWorkspace = false) => {
    const request = ++sessionRequest.current;
    setSession((current) => clearWorkspace ? { status: 'checking' } : { ...current, status: 'checking' });
    try {
      const session = await receiptClient.session();
      if (request !== sessionRequest.current) return;
      if (invitationFromUrl() !== undefined) setSession((current) => ({ ...current, status: 'locked' }));
      else if (session.authenticated) setSession({ status: 'ready', workspaceId: session.workspaceId, senderName: session.senderName });
      else setSession((current) => ({ ...current, status: current.workspaceId ? 'expired' : 'locked' }));
    } catch {
      if (request === sessionRequest.current) setSession((current) => ({ ...current, status: 'failed' }));
    }
  }, []);

  useEffect(() => {
    function invitationChanged() {
      const token = invitationFromUrl();
      setInviteToken(token);
      if (token === undefined) void refreshSession();
      else {
        ++sessionRequest.current;
        setSession((current) => ({ ...current, status: 'locked' }));
      }
    }

    function peerChanged(change: unknown) {
      if (change !== 'signed-in' && change !== 'signed-out') return;
      if (invitationFromUrl() === undefined) void refreshSession(change === 'signed-out');
      else if (change === 'signed-out') setSession((current) => ({ status: current.status }));
    }

    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(sessionChannel);
    peers.current = channel;
    const broadcast = (event: MessageEvent<unknown>) => peerChanged(event.data);
    const storage = (event: StorageEvent) => {
      if (event.key === sessionChannel) peerChanged(event.newValue?.split(':')[0]);
    };
    channel?.addEventListener('message', broadcast);
    window.addEventListener('storage', storage);
    window.addEventListener('hashchange', invitationChanged);
    invitationChanged();
    return () => {
      ++sessionRequest.current;
      channel?.close();
      peers.current = null;
      window.removeEventListener('storage', storage);
      window.removeEventListener('hashchange', invitationChanged);
    };
  }, [refreshSession]);

  useEffect(() => {
    if (status !== 'ready') return;
    const refreshWhenVisible = () => { if (document.visibilityState === 'visible') void refreshSession(); };
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('pageshow', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('pageshow', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refreshSession, status]);

  const notifyPeers = useCallback((change: SessionChange) => {
    if (peers.current) peers.current.postMessage(change);
    else {
      try { localStorage.setItem(sessionChannel, `${change}:${crypto.randomUUID()}`); } catch { /* Focus still checks the session. */ }
    }
  }, []);

  const onSuccess = useCallback(({ workspaceId, senderName }: AuthenticatedWorkspaceSession) => {
    ++sessionRequest.current;
    if (invitationFromUrl() !== undefined) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setInviteToken(undefined);
    setSession({ status: 'ready', workspaceId, senderName });
    notifyPeers('signed-in');
  }, [notifyPeers]);

  async function signOut() {
    if (!workspaceId) return;
    try {
      await receiptClient.signOut(workspaceId);
    } catch (error) {
      if (error instanceof ReceiptRequestError && error.status === 401) { await refreshSession(); return; }
      throw error;
    }
    ++sessionRequest.current;
    googleIdentity()?.disableAutoSelect();
    setSession({ status: 'locked' });
    notifyPeers('signed-out');
  }

  return (
    <>
      {workspaceId && <div key={workspaceId} hidden={status !== 'ready'}>{children({
        workspaceId, senderName, active: status === 'ready', locked: status !== 'ready' && status !== 'checking',
        expire: () => setSession((current) => current.workspaceId === workspaceId && current.status === 'ready' ? { ...current, status: 'expired' } : current),
        signOut,
      })}</div>}
      {(status === 'locked' || status === 'expired') && <SignIn expired={status === 'expired'} inviteToken={inviteToken} onSuccess={onSuccess} />}
      {status === 'checking' && <main className="wrap access-state"><Brand /><p role="status">Checking sign-in…</p></main>}
      {status === 'failed' && <main className="wrap access-state"><Brand /><p role="alert">ResiBilis sign-in is unavailable.</p>
        <button className="button secondary" type="button" onClick={() => { void refreshSession(); }}>Try again</button></main>}
    </>
  );
}

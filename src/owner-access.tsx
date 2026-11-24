import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { receiptClient, ReceiptRequestError } from './receipt-client.ts';
import type { AuthenticatedWorkspaceSession } from './workspace-access.ts';

type GoogleButton = {
  initialize(config: { client_id: string; nonce: string; login_hint?: string; callback: (response: { credential: string }) => void }): void;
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

const rememberedAccountKey = 'resibilis-remembered-google-account';

function readRememberedAccount() {
  try { return localStorage.getItem(rememberedAccountKey) || undefined; }
  catch { return undefined; }
}

function forgetRememberedAccount() {
  try { localStorage.removeItem(rememberedAccountKey); }
  catch { /* Sign-in and sign-out still work when browser storage is unavailable. */ }
}

function SignIn({ onSuccess, expired, inviteToken }: { onSuccess: (session: AuthenticatedWorkspaceSession) => void; expired: boolean; inviteToken?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const button = useRef<HTMLDivElement>(null);
  const staySignedIn = useRef<HTMLInputElement>(null);
  const challengeRequest = useRef<ReturnType<typeof receiptClient.challenge>>(null);
  const submitted = useRef(false);
  const [state, setState] = useState<'loading' | 'ready' | 'signing' | 'failed'>('loading');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [rememberedEmail, setRememberedEmail] = useState(readRememberedAccount);
  const [useAnotherAccount, setUseAnotherAccount] = useState(false);
  const savedAccount = inviteToken === undefined ? rememberedEmail : undefined;
  const loginHint = useAnotherAccount ? undefined : savedAccount;

  useEffect(() => {
    function syncRememberedAccount(event: StorageEvent) {
      if (event.key === rememberedAccountKey || event.key === null) setRememberedEmail(readRememberedAccount());
    }
    window.addEventListener('storage', syncRememberedAccount);
    return () => window.removeEventListener('storage', syncRememberedAccount);
  }, []);

  useEffect(() => {
    let active = true;
    let resize: ResizeObserver | undefined;
    const target = button.current!;
    setState('loading');
    submitted.current = false;
    target.replaceChildren();

    challengeRequest.current ??= receiptClient.challenge();
    Promise.all([loadGoogle(), challengeRequest.current]).then(([google, challenge]) => {
      if (!active) return;
      google.initialize({ client_id: challenge.clientId, nonce: challenge.nonce, login_hint: loginHint, callback: async ({ credential }) => {
        if (!active || submitted.current) return;
        submitted.current = true;
        setState('signing');
        setMessage('');
        try {
          const session = await receiptClient.signIn(credential, {
            inviteToken,
            staySignedIn: staySignedIn.current?.checked === true,
          });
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
        const width = Math.min(400, target.clientWidth);
        if (width <= 0) return;
        if (width === previousWidth) return;
        previousWidth = width;
        target.replaceChildren();
        // The medium Google button does not display account details.
        google.renderButton(target, { theme: 'outline', size: 'medium', text: 'continue_with', width });
      };
      renderButton();
      resize = new ResizeObserver(renderButton);
      resize.observe(target);
      setState('ready');
    }).catch(() => {
      if (active) { setState('failed'); setMessage('Sign-in didn’t finish. Try again.'); }
    });
    return () => { active = false; resize?.disconnect(); };
  }, [attempt, inviteToken, loginHint, onSuccess]);

  return (
    <main className="login-layout">
      <section className="login-panel" aria-labelledby="login-heading">
        <header className="login-header">
          <Brand />
          <h1 ref={heading} id="login-heading" tabIndex={-1}>{inviteToken === undefined ? 'Sign in to your workspace' : 'Accept your invitation'}</h1>
          <p>{inviteToken === undefined ? 'Use Google to access your receipts and history.' : 'Use the Google account that received the invitation.'}</p>
        </header>
        {expired && <p className="info-note">Your session expired. Sign in to continue.</p>}
        {loginHint && <div className="remembered-account" id="remembered-google-account">
          <span className="remembered-avatar" aria-hidden="true">{Array.from(loginHint)[0].toUpperCase()}</span>
          <div className="remembered-identity"><span>Saved on this browser</span><strong>{loginHint}</strong></div>
          <button id="forget-saved-google-account" type="button" className="account-action" disabled={state === 'signing'}
            aria-label="Forget saved Google account" onClick={() => {
              forgetRememberedAccount();
              setRememberedEmail(undefined);
              heading.current?.focus();
            }}>Forget</button>
        </div>}
        <div className="login-provider">
          <div className="google-button" ref={button} aria-hidden={state !== 'ready'} inert={state !== 'ready'} />
          {(state === 'loading' || state === 'signing') && <p className="muted" role="status">{state === 'signing' ? 'Signing in…' : 'Loading Google sign-in…'}</p>}
          {state === 'failed' && <><p className="field-error" role="alert">{message}</p><button type="button" className="button secondary" onClick={() => {
            challengeRequest.current = null;
            setMessage('');
            setAttempt((value) => value + 1);
          }}>Try again</button></>}
          {savedAccount && <button id="use-another-google-account" type="button" className="account-action" disabled={state === 'signing'}
            onClick={() => setUseAnotherAccount((current) => !current)}>{loginHint ? 'Use another account' : 'Use saved account'}</button>}
        </div>
        <fieldset className="login-options" aria-label="Sign-in preferences" disabled={state === 'signing'}>
          <div className="access-option">
            <input id="stay-signed-in" type="checkbox" ref={staySignedIn} aria-describedby="stay-signed-in-help" />
            <div><label htmlFor="stay-signed-in">Stay signed in</label><small id="stay-signed-in-help">For up to 30 days on this browser.</small></div>
          </div>
        </fieldset>
      </section>
    </main>
  );
}

type SessionState = { status: 'checking' | 'ready' | 'locked' | 'expired' | 'failed'; workspaceId?: string; senderName?: string };
type SessionChange = 'signed-in' | 'signed-out';
type SessionCheck = 'foreground' | 'background' | 'signed-out';
const sessionChannel = 'resibilis-session-change';

export type WorkspaceAccess = { workspaceId: string; senderName?: string; active: boolean; locked: boolean; expire: () => void; hasRememberedAccount: () => boolean; signOut: (forgetAccount: boolean) => Promise<void> };

export function OwnerAccess({ children }: { children: (access: WorkspaceAccess) => ReactNode }) {
  const [{ status, workspaceId, senderName }, setSession] = useState<SessionState>({ status: 'checking' });
  const [inviteToken, setInviteToken] = useState(invitationFromUrl);
  const appliedInvitation = useRef(inviteToken);
  const sessionRequest = useRef<symbol | null>(null);
  const peers = useRef<BroadcastChannel>(null);

  const refreshSession = useCallback(async (check: SessionCheck = 'foreground') => {
    const background = check === 'background';
    if (background && sessionRequest.current !== null) return;
    const request = Symbol();
    sessionRequest.current = request;
    if (!background) {
      setSession((current) => check === 'signed-out' ? { status: 'checking' } : { ...current, status: 'checking' });
    }
    try {
      const session = await receiptClient.session();
      if (request !== sessionRequest.current) return;
      const hasInvitation = invitationFromUrl() !== undefined;
      setSession((current) => {
        // A protected request can report expiry while the background check is in flight.
        if (background && current.status !== 'ready') return current;
        if (hasInvitation) return { ...current, status: 'locked' };
        if (session.authenticated) return { status: 'ready', workspaceId: session.workspaceId, senderName: session.senderName };
        return { ...current, status: current.workspaceId ? 'expired' : 'locked' };
      });
    } catch {
      if (!background && request === sessionRequest.current) setSession((current) => ({ ...current, status: 'failed' }));
    } finally {
      if (request === sessionRequest.current) sessionRequest.current = null;
    }
  }, []);

  useEffect(() => {
    function invitationChanged(event?: HashChangeEvent) {
      const token = invitationFromUrl();
      if (event && token === appliedInvitation.current) return;
      appliedInvitation.current = token;
      setInviteToken(token);
      if (token === undefined) void refreshSession();
      else {
        sessionRequest.current = null;
        setSession((current) => ({ ...current, status: 'locked' }));
      }
    }

    function peerChanged(change: unknown) {
      if (change !== 'signed-in' && change !== 'signed-out') return;
      if (invitationFromUrl() === undefined) void refreshSession(change === 'signed-out' ? 'signed-out' : 'foreground');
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
      sessionRequest.current = null;
      channel?.close();
      peers.current = null;
      window.removeEventListener('storage', storage);
      window.removeEventListener('hashchange', invitationChanged);
    };
  }, [refreshSession]);

  useEffect(() => {
    if (status !== 'ready') return;
    const refreshWhenVisible = () => { if (document.visibilityState === 'visible') void refreshSession('background'); };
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
    sessionRequest.current = null;
    if (invitationFromUrl() !== undefined) window.history.replaceState(null, '', window.location.pathname + window.location.search);
    appliedInvitation.current = undefined;
    setInviteToken(undefined);
    setSession({ status: 'ready', workspaceId, senderName });
    notifyPeers('signed-in');
  }, [notifyPeers]);

  async function signOut(forgetAccount: boolean) {
    if (!workspaceId) return;
    try {
      await receiptClient.signOut(workspaceId);
    } catch (error) {
      if (error instanceof ReceiptRequestError && error.status === 401) { await refreshSession(); return; }
      throw error;
    }
    sessionRequest.current = null;
    if (forgetAccount) forgetRememberedAccount();
    googleIdentity()?.disableAutoSelect();
    setSession({ status: 'locked' });
    notifyPeers('signed-out');
  }

  return (
    <>
      {workspaceId && <div key={workspaceId} hidden={status !== 'ready'}>{children({
        workspaceId, senderName, active: status === 'ready', locked: status !== 'ready' && status !== 'checking',
        expire: () => setSession((current) => current.workspaceId === workspaceId && current.status === 'ready' ? { ...current, status: 'expired' } : current),
        hasRememberedAccount: () => Boolean(readRememberedAccount()),
        signOut,
      })}</div>}
      {(status === 'locked' || status === 'expired') && <SignIn key={inviteToken} expired={status === 'expired'} inviteToken={inviteToken} onSuccess={onSuccess} />}
      {status === 'checking' && <main className="wrap access-state"><Brand /><p role="status">Checking sign-in…</p></main>}
      {status === 'failed' && <main className="wrap access-state"><Brand /><p role="alert">ResiBilis sign-in is unavailable.</p>
        <button className="button secondary" type="button" onClick={() => { void refreshSession(); }}>Try again</button></main>}
    </>
  );
}

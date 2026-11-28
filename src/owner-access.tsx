import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { parseRoute, resolveAccessScreen, routePath, type PublicRoute, type SessionStatus } from './access-route.ts';
import { Brand } from './brand.tsx';
import { receiptClient, ReceiptRequestError } from './receipt-client.ts';
import type { AuthenticatedWorkspaceSession } from './workspace-access.ts';

export { Brand };

const LandingPage = lazy(() => import('./landing/LandingPage.tsx'));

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

function invitationFromUrl() {
  return new URLSearchParams(window.location.hash.slice(1)).get('invite') ?? undefined;
}

function readRouteFromWindow(): PublicRoute {
  return parseRoute(window.location.pathname, window.location.search);
}

function readDevPreviewOverride(): 'sign-in' | 'signed-out' | undefined {
  if (!import.meta.env.DEV) return undefined;
  const preview = new URLSearchParams(window.location.search).get('preview');
  return preview === 'sign-in' || preview === 'signed-out' ? preview : undefined;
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

function SignIn({
  onSuccess,
  onBackToLanding,
  expired,
  inviteToken,
}: {
  onSuccess: (session: AuthenticatedWorkspaceSession) => void;
  onBackToLanding?: () => void;
  expired: boolean;
  inviteToken?: string;
}) {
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
    <main className="auth-split">
      <aside className="auth-theater" aria-label="ResiBilis workspace overview">
        <div className="auth-theater-top">
          <Brand />
          {!expired && onBackToLanding && (
            <button type="button" className="auth-back-link" onClick={onBackToLanding}>
              ← Back to overview
            </button>
          )}
        </div>

        <div className="auth-theater-content">
          <span className="auth-theater-kicker">
            {inviteToken === undefined ? 'Private Desk · Per Google Account' : 'Workspace Invitation'}
          </span>
          <h2 className="auth-theater-title">
            {inviteToken === undefined ? 'Your own numbered receipt desk.' : 'Step into your invited workspace.'}
          </h2>
          <p className="auth-theater-lead">
            {inviteToken === undefined
              ? 'Signing in opens a private workspace with its own Delivery and Counter numbering, ready to create and archive A4 receipts.'
              : 'Use the invited Google account to continue the existing Delivery and Counter number sequences and saved receipt archive.'}
          </p>

          <div className="auth-desk-slip" aria-label="Included in your workspace">
            <div className="auth-desk-row">
              <div>
                <strong>Delivery Series</strong>
                <span>Two numbered stock receipts per A4 sheet</span>
              </div>
              <span className="auth-desk-tag">{inviteToken === undefined ? 'D001 →' : 'Series D'}</span>
            </div>
            <div className="auth-desk-row">
              <div>
                <strong>Counter Series</strong>
                <span>Line pricing, totals, and continuation pages</span>
              </div>
              <span className="auth-desk-tag">{inviteToken === undefined ? 'C001 →' : 'Series C'}</span>
            </div>
            <div className="auth-desk-row">
              <div>
                <strong>Saved PDF History</strong>
                <span>Reopen or reprint exact originals anytime</span>
              </div>
              <span className="auth-desk-tag">Private</span>
            </div>

            <div className="slip-perforation auth-desk-perforation" aria-hidden="true">
              <span />
              <small>CONNECTED TO SILOED</small>
              <span />
            </div>

            <p className="auth-desk-siloed">
              Finished receipts carry their date and totals straight into <strong>Siloed</strong> (one-tap sharing on Android phones).
            </p>
          </div>
        </div>

        <div className="auth-theater-foot">
          <strong>Bespoke for one client · Safe to explore.</strong>
          <p>
            {inviteToken === undefined
              ? 'Built around one garment client’s exact layouts. Visiting from a portfolio? Your test receipts stay isolated in your own account.'
              : 'Only the invited Google account can claim this link.'}
          </p>
        </div>
      </aside>

      <section className="auth-form-col" aria-labelledby="login-heading">
        <div className="login-panel">
          <header className="login-header">
            <span className="auth-kicker">{inviteToken === undefined ? 'Workspace Access' : 'Workspace Invitation'}</span>
            <h1 ref={heading} id="login-heading" tabIndex={-1}>
              {inviteToken === undefined ? 'Sign in to ResiBilis' : 'Accept your invitation'}
            </h1>
            <p>
              {inviteToken === undefined
                ? 'Continue with Google to open your receipts and history.'
                : 'Use the Google account that received the invitation.'}
            </p>
          </header>

          {expired && <p className="info-note">Your session expired. Sign in to pick up right where you left off.</p>}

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
        </div>
      </section>
    </main>
  );
}

function SignedOutScreen({
  forgotAccount,
  onSignIn,
  onBackToLanding,
}: {
  forgotAccount: boolean;
  onSignIn: () => void;
  onBackToLanding: () => void;
}) {
  return (
    <main className="theater-screen signed-out-layout">
      <header className="theater-screen-bar">
        <Brand />
      </header>

      <section className="signed-out-slip" aria-labelledby="signed-out-heading">
        <div className="signed-out-body">
          <span className="session-pill">SESSION CLOSED</span>
          <h1 id="signed-out-heading">You’re signed out</h1>
          <p>
            Your issued receipts and numbering sequences remain safely stored in your workspace for next time.
          </p>
          {forgotAccount && (
            <p className="signed-out-note">Your saved Google account hint was also removed from this browser.</p>
          )}
        </div>

        <div className="slip-perforation" aria-hidden="true">
          <span />
          <small>SAFE ON THIS DEVICE</small>
          <span />
        </div>

        <div className="signed-out-actions">
          <button type="button" className="button primary" onClick={onSignIn}>
            Sign back in
          </button>
          <button type="button" className="button secondary" onClick={onBackToLanding}>
            Back to landing
          </button>
        </div>
      </section>

      <p className="theater-footnote">
        Need to pick up another batch later? Sign back in anytime with your Google account.
      </p>
    </main>
  );
}

type SessionState = { status: SessionStatus; workspaceId?: string; senderName?: string };
type SessionChange = 'signed-in' | 'signed-out';
type SessionCheck = 'foreground' | 'background' | 'signed-out';
const sessionChannel = 'resibilis-session-change';

export type WorkspaceAccess = { workspaceId: string; senderName?: string; active: boolean; locked: boolean; expire: () => void; hasRememberedAccount: () => boolean; openOverview: () => void; signOut: (forgetAccount: boolean) => Promise<void> };

export function OwnerAccess({ children }: { children: (access: WorkspaceAccess) => ReactNode }) {
  const [{ status, workspaceId, senderName }, setSession] = useState<SessionState>({ status: 'checking' });
  const [route, setRoute] = useState<PublicRoute>(readRouteFromWindow);
  const [devPreview, setDevPreview] = useState<'sign-in' | 'signed-out' | undefined>(readDevPreviewOverride);
  const [forgotOnSignOut, setForgotOnSignOut] = useState(false);
  const [inviteToken, setInviteToken] = useState(invitationFromUrl);
  const appliedInvitation = useRef(inviteToken);
  const sessionRequest = useRef<symbol | null>(null);
  const peers = useRef<BroadcastChannel>(null);

  const navigate = useCallback((nextRoute: PublicRoute, replace = false) => {
    const nextPath = routePath(nextRoute);
    if (window.location.pathname !== nextPath || window.location.search || window.location.hash) {
      if (replace) window.history.replaceState(null, '', nextPath);
      else window.history.pushState(null, '', nextPath);
    }
    if (nextRoute !== 'sign-in' && appliedInvitation.current !== undefined) {
      appliedInvitation.current = undefined;
      setInviteToken(undefined);
    }
    setDevPreview(undefined);
    setRoute(nextRoute);
  }, []);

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
        if (check === 'signed-out') return { status: 'signed-out' };
        return { ...current, status: current.workspaceId ? 'expired' : 'locked' };
      });
      if (check === 'signed-out' && !session.authenticated && invitationFromUrl() === undefined) {
        navigate('signed-out', true);
      }
    } catch {
      if (!background && request === sessionRequest.current) setSession((current) => ({ ...current, status: 'failed' }));
    } finally {
      if (request === sessionRequest.current) sessionRequest.current = null;
    }
  }, [navigate]);

  useEffect(() => {
    function syncLocation() {
      setRoute(readRouteFromWindow());
      setDevPreview(readDevPreviewOverride());
    }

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
    window.addEventListener('popstate', syncLocation);
    invitationChanged();
    return () => {
      sessionRequest.current = null;
      channel?.close();
      peers.current = null;
      window.removeEventListener('storage', storage);
      window.removeEventListener('hashchange', invitationChanged);
      window.removeEventListener('popstate', syncLocation);
    };
  }, [refreshSession]);

  useEffect(() => {
    if (status !== 'ready') return;
    if (route === 'sign-in' || route === 'signed-out') {
      navigate('landing', true);
    }
  }, [navigate, route, status]);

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
    if (invitationFromUrl() !== undefined || window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    appliedInvitation.current = undefined;
    setInviteToken(undefined);
    setForgotOnSignOut(false);
    setRoute('landing');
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
    setForgotOnSignOut(forgetAccount);
    googleIdentity()?.disableAutoSelect();
    setSession({ status: 'signed-out' });
    navigate('signed-out');
    notifyPeers('signed-out');
  }

  const screen = devPreview ?? resolveAccessScreen({
    status,
    route,
    hasInvite: inviteToken !== undefined,
  });

  useEffect(() => {
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = screen === 'workspace' ? '#fffdfa' : '#171124';
  }, [screen]);

  return (
    <>
      {workspaceId && <div key={workspaceId} hidden={screen !== 'workspace'}>{children({
        workspaceId, senderName, active: screen === 'workspace', locked: status !== 'ready' && status !== 'checking',
        expire: () => setSession((current) => current.workspaceId === workspaceId && current.status === 'ready' ? { ...current, status: 'expired' } : current),
        hasRememberedAccount: () => Boolean(readRememberedAccount()),
        openOverview: () => navigate('welcome'),
        signOut,
      })}</div>}

      {screen === 'landing' && (
        <Suspense fallback={<main className="theater-screen access-state"><Brand /><p role="status">Loading ResiBilis…</p></main>}>
          <LandingPage
            isSignedIn={status === 'ready'}
            onSignIn={() => navigate('sign-in')}
            onReturnToWorkspace={() => navigate('landing')}
          />
        </Suspense>
      )}

      {screen === 'sign-in' && (
        <SignIn
          key={inviteToken}
          expired={status === 'expired'}
          inviteToken={inviteToken}
          onSuccess={onSuccess}
          onBackToLanding={() => navigate('landing')}
        />
      )}

      {screen === 'signed-out' && (
        <SignedOutScreen
          forgotAccount={forgotOnSignOut}
          onSignIn={() => navigate('sign-in')}
          onBackToLanding={() => navigate('landing')}
        />
      )}

      {screen === 'checking' && (
        <main className="theater-screen access-state">
          <Brand />
          <p role="status">Checking sign-in…</p>
        </main>
      )}

      {screen === 'failed' && (
        <main className="theater-screen access-state">
          <div className="signed-out-slip failed-slip">
            <div className="signed-out-body">
              <Brand />
              <p role="alert" className="failed-copy">ResiBilis sign-in is currently unavailable.</p>
            </div>
            <div className="signed-out-actions">
              <button className="button primary" type="button" onClick={() => { void refreshSession(); }}>Try again</button>
              <button className="button secondary" type="button" onClick={() => navigate('welcome')}>View overview</button>
            </div>
          </div>
        </main>
      )}
    </>
  );
}

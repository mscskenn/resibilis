import { useEffect, useRef, useState, type ReactNode } from 'react';
import { receiptClient } from './receipt-client.ts';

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
  return <span className="brand-text"><span className="brand-icon" aria-hidden="true"><i /></span>ResiBilis</span>;
}

function SignIn({ onSuccess, expired }: { onSuccess: () => void; expired: boolean }) {
  const button = useRef<HTMLDivElement>(null);
  const submitted = useRef(false);
  const [state, setState] = useState<'loading' | 'ready' | 'signing' | 'failed'>('loading');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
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
          await receiptClient.signIn(credential);
          if (active) onSuccess();
        } catch (error) {
          if (!active) return;
          setState('failed');
          setMessage(error instanceof Error ? error.message : 'Sign-in didn’t finish. Try again.');
        }
      } });
      google.renderButton(target, { theme: 'outline', size: 'large', text: 'signin_with', width: Math.max(200, Math.min(400, target.clientWidth)) });
      setState('ready');
    }).catch(() => {
      if (active) { setState('failed'); setMessage('Sign-in didn’t finish. Try again.'); }
    });
    return () => { active = false; };
  }, [attempt, onSuccess]);

  return (
    <main className="login-layout">
      <div className="login-art" aria-hidden="true"><span className="login-receipt"><i /><i /><i /></span></div>
      <section className="surface login-panel" aria-labelledby="login-heading">
        <Brand />
        <h1 id="login-heading">Sign in</h1>
        <p>Use your Google account to access ResiBilis.</p>
        {expired && <p className="info-note">Your session expired. Sign in to continue.</p>}
        <div className="google-button" ref={button} aria-hidden={state !== 'ready'} inert={state !== 'ready'} />
        {(state === 'loading' || state === 'signing') && <p className="muted" role="status">{state === 'signing' ? 'Signing in…' : 'Loading Google sign-in…'}</p>}
        {state === 'failed' && <><p className="field-error" role="alert">{message}</p><button type="button" className="button" onClick={() => { setMessage(''); setAttempt((value) => value + 1); }}>Try again</button></>}
      </section>
    </main>
  );
}

export function OwnerAccess({ children }: { children: (access: { expire: () => void; signOut: () => Promise<void> }) => ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'ready' | 'locked' | 'expired' | 'failed'>('checking');
  const [keepEditor, setKeepEditor] = useState(false);
  const [check, setCheck] = useState(0);
  const onSuccess = useRef(() => { setKeepEditor(true); setStatus('ready'); }).current;
  useEffect(() => {
    let active = true;
    receiptClient.session().then(({ authenticated }) => {
      if (!active) return;
      if (authenticated) onSuccess();
      else setStatus('locked');
    }).catch(() => { if (active) setStatus('failed'); });
    return () => { active = false; };
  }, [check, onSuccess]);

  async function signOut() {
    await receiptClient.signOut();
    googleIdentity()?.disableAutoSelect();
    setKeepEditor(false);
    setStatus('locked');
  }

  return (
    <>
      {keepEditor && <div hidden={status !== 'ready'}>{children({ expire: () => setStatus('expired'), signOut })}</div>}
      {(status === 'locked' || status === 'expired') && <SignIn expired={status === 'expired'} onSuccess={onSuccess} />}
      {status === 'checking' && <main className="layout workspace"><Brand /><p role="status">Checking sign-in…</p></main>}
      {status === 'failed' && <main className="layout workspace"><Brand /><p role="alert">ResiBilis sign-in is unavailable.</p>
        <button className="button" type="button" onClick={() => { setStatus('checking'); setCheck((value) => value + 1); }}>Try again</button></main>}
    </>
  );
}

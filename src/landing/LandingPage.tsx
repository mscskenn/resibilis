import { useState } from 'react';
import { Brand } from '../brand.tsx';
import { ReceiptStage3D } from './ReceiptStage3D.tsx';
import { WorkflowStory } from './WorkflowStory.tsx';
import { SILOED_URL, type ReceiptSheetKind } from './story-data.ts';
import './landing.css';

interface LandingPageProps {
  onSignIn: () => void;
  onReturnToWorkspace?: () => void;
  isSignedIn?: boolean;
}

export default function LandingPage({ onSignIn, onReturnToWorkspace, isSignedIn = false }: LandingPageProps) {
  const [activeSheet, setActiveSheet] = useState<ReceiptSheetKind>('delivery');

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const primaryAction = isSignedIn && onReturnToWorkspace ? onReturnToWorkspace : onSignIn;

  return (
    <div className="landing-page">
      {/* Hero Theater */}
      <header className="hero-theater">
        <nav className="landing-wrap hero-nav" aria-label="Primary">
          <Brand className="landing-brand" />
          <div className="hero-nav-links">
            <button type="button" className="nav-link" onClick={() => scrollTo('how-it-works')}>
              How it works
            </button>
            <button type="button" className="nav-link" onClick={() => scrollTo('print-layouts')}>
              Print layouts
            </button>
            <button type="button" className="nav-link" onClick={() => scrollTo('siloed')}>
              Siloed
            </button>
          </div>
          {isSignedIn ? (
            <button type="button" className="nav-link" onClick={primaryAction}>
              Return to Workspace →
            </button>
          ) : (
            <button type="button" className="button hero-nav-cta" onClick={primaryAction}>
              Sign in
            </button>
          )}
        </nav>

        <div className="landing-wrap hero-grid">
          <div className="hero-copy">
            <p className="hero-eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Bespoke Client Commission · Garment Workshop
            </p>
            <h1>Paper-crisp receipts, tailored for one garment business.</h1>
            <p className="hero-lead">
              ResiBilis was custom-built for a single client’s daily workflow—matching their exact Delivery and Counter layouts, presets, and two-up A4 print sheets down to the cut line.
            </p>
            <div className="hero-actions">
              <button type="button" className="button primary hero-primary-cta" onClick={primaryAction}>
                {isSignedIn ? 'Return to workspace' : 'Try the Workspace'}
              </button>
              <button type="button" className="button hero-secondary-cta" onClick={() => scrollTo('how-it-works')}>
                Watch how it flows →
              </button>
            </div>
            <p className="hero-hint">Move over the receipts to tilt, or click either sheet to switch layouts.</p>
          </div>

          <div className="hero-stage-col">
            <ReceiptStage3D activeSheet={activeSheet} onSelectSheet={setActiveSheet} />
            <div className="sheet-toggle" role="group" aria-label="Preview receipt print layout">
              <button
                type="button"
                aria-pressed={activeSheet === 'delivery'}
                className={activeSheet === 'delivery' ? 'is-active' : ''}
                onClick={() => setActiveSheet('delivery')}
              >
                Delivery Receipt
              </button>
              <button
                type="button"
                aria-pressed={activeSheet === 'counter'}
                className={activeSheet === 'counter' ? 'is-active' : ''}
                onClick={() => setActiveSheet('counter')}
              >
                Counter Receipt
              </button>
            </div>
          </div>
        </div>

        <div className="landing-wrap perforation-divider" aria-hidden="true">
          <span className="perforation-line" />
          <span className="perforation-label">CUT HERE · ACTUAL SIZE A4</span>
          <span className="perforation-line" />
        </div>
      </header>

      <main>
        {/* Motion Story Section */}
        <WorkflowStory />

        {/* Bespoke Single-Client Context & Editorial Details */}
        <section id="print-layouts" className="editorial-band" aria-labelledby="specific-heading">
          <div className="landing-wrap">
            <div className="specific-intro">
              <div>
                <p className="kicker">Why it looks so specific</p>
                <h2 id="specific-heading">Built for one client, not everyone.</h2>
              </div>
              <p className="specific-body">
                ResiBilis was commissioned for a single garment workshop—not as a generic template app. That’s why, inside the workspace, you’ll see tailored presets, size catalogs, sack and unfinished counts, and exact two-per-page A4 print dimensions designed around one real team’s daily paper routine. Client names and private records are kept off this public preview.
              </p>
            </div>

            <div className="editorial-columns">
              <article className="editorial-col is-ink">
                <p className="col-kicker">DELIVERY · SERIES D</p>
                <h3>Two stock receipts on every page</h3>
                <p>
                  Sizes stay grouped neatly under each stock number, with sack counts and unfinished tallies printed cleanly—two sequentially numbered slips per A4 sheet ready to slice along the cut line.
                </p>
              </article>

              <article className="editorial-col is-brand">
                <p className="col-kicker">COUNTER · SERIES C</p>
                <h3>Pricing, totals, and automatic history</h3>
                <p>
                  Quantities multiply cleanly to the centavo, longer orders flow onto neat continuation pages, and every issued PDF stays archived in History so the original can always be reopened or reprinted.
                </p>
              </article>

              <article id="siloed" className="editorial-col is-siloed">
                <p className="col-kicker">CONNECTED · SILOED</p>
                <h3>Flows straight into Siloed</h3>
                <p>
                  ResiBilis connects directly to{' '}
                  <a href={SILOED_URL} target="_blank" rel="noopener noreferrer" className="siloed-link">
                    Siloed
                  </a>
                  —so receipts created here can be directed right into Siloed with their file, date, and totals already in place, with no double entry needed.{' '}
                  <span className="android-note">Direct one-tap sharing into Siloed is available on Android phones.</span>
                </p>
              </article>
            </div>

            <aside className="closing-callout" aria-labelledby="try-heading">
              <div>
                <h2 id="try-heading">Curious to try it yourself?</h2>
                <p>
                  Sign in with Google to open your own isolated workspace—your test receipts and numbering never mix with the client’s live records.
                </p>
              </div>
              <button type="button" className="button primary" onClick={primaryAction}>
                {isSignedIn ? 'Open workspace' : 'Sign in with Google'}
              </button>
            </aside>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-wrap landing-footer-in">
          <Brand className="landing-brand" />
          <div className="landing-footer-links">
            <a href={SILOED_URL} target="_blank" rel="noopener noreferrer">
              Siloed companion app ↗
            </a>
            <button type="button" className="footer-action" onClick={primaryAction}>
              {isSignedIn ? 'Return to Workspace' : 'Sign in'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

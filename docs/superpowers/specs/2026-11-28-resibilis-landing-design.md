# ResiBilis Portfolio Landing, Sign-In & Signed-Out Experience — Design Spec

**Date:** 2026-11-28  
**Selected Direction:** Approach B — *Ink & Paper Theater*  
**Status:** Draft (pending approval)

---

## 1. Intent & Why

ResiBilis is a bespoke receipt web app built for a single garment workshop client. Today, visiting `/` while signed out drops visitors directly onto a minimal Google Sign-In card, giving portfolio reviewers no visual context for what the product does or why its receipt formats look the way they do.

This project replaces that cold sign-in wall with a tactile, visual portfolio landing page and upgrades the surrounding authentication screens (**Sign-In**, **Signed-Out**, and the in-workspace **Sign-Out confirmation modal**). The experience should make non-technical visitors enjoy exploring the product visually, understand immediately that ResiBilis was custom-crafted for one real client's daily paper workflow, and see how finished receipts connect directly into **Siloed**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Visual-first portfolio showcase:** Lead with an interactive 3D receipt stage (Three.js) and a smooth motion-graphics workflow story (Remotion `<Player>`) so visitors grasp ResiBilis visually in seconds.
- **Honest bespoke positioning:** Clearly communicate that ResiBilis was custom-built for a single garment client—explaining why the workspace contains tailored presets, size catalogs, sack/unfinished columns, and exact 2-up A4 print dimensions.
- **Siloed integration story:** Clearly explain, in plain language, that ResiBilis connects directly to its companion app [**Siloed**](https://siloed-app.pages.dev) so receipts created here can be directed straight into Siloed with their date and totals carried along—linking to `https://siloed-app.pages.dev` (`target="_blank" rel="noopener noreferrer"`) and subtly noting that direct one-tap sharing works on Android phones.
- **Cohesive auth experience:** Redesign the **Sign-In** screen, add a dedicated **Signed-Out** farewell screen, and refine the in-workspace **Sign-Out confirmation modal** to share the exact Ink & Paper Theater visual language.
- **Zero disruption to the receipt workspace:** Preserve every existing workspace capability, DOM hook, Google OAuth flow, invitation link (`#invite=...`), remembered account behavior, cross-tab session sync, and existing test suite.

### Non-Goals
- Rebuilding or redesigning the authenticated receipt editor workspace (`src/v31/workspace.html` / `src/v31/app.mjs`) beyond updating `#sign-out-dialog` styling/copy and ensuring smooth sign-out transitions.
- Creating an unauthenticated backend sandbox or bypassing Google Sign-In (visitors who want to try the real app sign in with Google and receive their own isolated workspace).
- Redesigning `/honor-x9c` (it embeds `/` in a 408 × 900 phone frame and automatically inherits the updated landing/auth views).

### Anti-Goals (Hard Rules — Failure Even If Code Works)
1. **Zero client names or private data on public surfaces:** Never include real client company names, real stock prefixes tied to client initials, personal emails, or private business details anywhere on the landing page, 3D receipt textures, Remotion motion scenes, sign-in screen, or signed-out screen. Use only neutral garment placeholders (e.g., *Garment Buyer*, *Wholesale Partner*, *ST-204*, *Cotton Polo*, *Twill Short*).
2. **Zero technical or tool-name copy for visitors:** Never mention Three.js, Remotion, Impeccable, React, Vite, PostgreSQL, WebGL, PDF metadata internals, or any implementation stack in visitor-facing copy. Keep all copy warm, plain, and non-technical.
3. **Zero "AI slop" visual patterns (Impeccable discipline):**
   - No generic neon purple-to-blue gradients, dark glowing card halos, or gradient-clipped display text.
   - No uniform 3-column icon-in-rounded-square card grids ("cardocalypse").
   - No gratuitous bounce/elastic easings or competing looping animations.
   - No low-contrast neutral gray text on colored surfaces (derive muted tones from the surface's plum/ink hue).

---

## 3. Approaches Considered

| Approach | Summary | Trade-offs |
| --- | --- | --- |
| **A. Tactile Print Studio** | Warm archival paper (`#fffdfa`) throughout the hero, story, and auth screens with 3D floating A4 sheets and Remotion workflow reel. | Seamless light-to-light handoff into the workspace, but softer visual drama for a portfolio landing hero. |
| **B. Ink & Paper Theater *(Selected)*** | Deep ink-plum hero theater (`#171124`) where illuminated crisp white 3D A4 receipts stand out dramatically, transitioning across a dotted `CUT HERE` perforation divider into warm archival paper (`#fffdfa` / `#f7f5f9`) for the Remotion motion story and editorial sections; matching deep-plum stage on Sign-In and Signed-Out screens. | Strong immediate portfolio spotlight and unmistakable visual contrast for the 3D paper sheets; requires an intentional warm-paper transition across the cut line and into the light receipt workspace. |
| **C. Full-Page Scroll-Choreographed 3D** | Single pinned Three.js canvas scrubbed by scroll across the whole page, with auth as floating overlays. | High mobile GPU cost and scroll-jacking/accessibility risks that conflict with Impeccable motion principles. |

**Decision:** **Approach B — Ink & Paper Theater**, chosen for maximum portfolio visual impact while staying rooted in ResiBilis's genuine plum-ink and warm-paper brand world.

---

## 4. Visual System & Impeccable Discipline

- **Surface Modes:**
  - *Landing Page:* **Persuade + Experience** — committed editorial contrast, generous whitespace, asymmetric hero composition, purposeful focal motion.
  - *Sign-In, Signed-Out & Sign-Out Modal:* **Operate** — calm, clear, predictable actions with fast transitions and zero choreography blocking task completion.
- **Color Palette (Extended from ResiBilis tokens):**
  - Theater ink ground: `#171124` (elevated surface `#221936`, subtle border `rgba(255, 253, 250, 0.12)`)
  - Theater foreground: `#fffdfa` (secondary `#c9c0d8`, accent tint `#c6b5f5` — plum-tinted, never washed-out neutral gray)
  - Warm archival paper: `#fffdfa` (soft studio tint `#f7f5f9`, wash `#f1ebfc`, hairline rule `#dfd9e4`)
  - Paper ink: `#201a2c` (secondary `#5b5368`)
  - Primary brand indigo: `#4e30a4` (hover `#3c237f`, focus `#7243d5`) — reserved strictly for primary actions, active toggles, and receipt badges.
- **Typography:** Continue using ResiBilis's bundled **DM Sans** (`public/receipt-design/assets/dm-sans.woff2`) with monospace accents for receipt numbers (`D042`, `C019`) and perforation labels (`CUT HERE · ACTUAL SIZE A4`). Tight display tracking (`-0.04em`), comfortable body measure (`45–68ch`), minimum `16px` body copy.
- **Signature Visual Motif:** The horizontal dotted `CUT HERE` perforation line from ResiBilis's actual 2-up A4 receipts serves as the transition between the dark theater hero and warm paper story, and as the divider inside the Signed-Out slip.
- **Reduced Motion (`prefers-reduced-motion: reduce`):**
  - Three.js canvas renders a crisp static posed composition (no ambient float, no pointer sway) while still allowing instant layout swaps.
  - Sheet shuffle transitions switch cleanly without spatial arcs.
  - Remotion `<Player>` starts paused on frame 0 (or shows interactive step controls without auto-playing continuous motion).

---

## 5. User Flows, Routing & State Machine

### Routes & URL Behavior
Support clean SPA paths while preserving existing root and invitation URLs:
- `/` — When **signed out**: renders the **Landing Page**. When **signed in**: renders the authenticated **Receipt Workspace** (unchanged default for returning users).
- `/sign-in` — Renders the **Split Sign-In Screen** (when signed out). If already signed in, navigates cleanly to `/` (workspace).
- `/signed-out` — Renders the **Dedicated Signed-Out Screen** after an explicit sign-out action (or direct visit while signed out). If already signed in, navigates cleanly to `/` (workspace).
- `/welcome` (or `/?preview=landing`) — Allows an authenticated user (or local dev with `local-receipts.ts` auto-session) to intentionally view the Landing Page without signing out; includes a quiet "Return to Workspace" link in the top bar when signed in.
- `/#invite=<token>` — Regardless of current route, routes directly into the **Split Sign-In Screen** in invitation-acceptance mode ("Accept your invitation"), matching existing `OwnerAccess` behavior.

### Session & Auth Transitions (`OwnerAccess`)
Extend `SessionState` in `src/owner-access.tsx` cleanly:
- `checking` — Calm branded loading state on `#171124` theater backdrop (matching the new visual world, preventing bright white flash).
- `ready` — Authenticated receipt workspace mounted and visible (unless user explicitly navigated to `/welcome`).
- `locked` — Signed-out visitor: renders **Landing Page** on `/`, **Sign-In Screen** on `/sign-in` (or whenever `inviteToken` is present), or **Signed-Out Screen** on `/signed-out`.
- `signed-out` — Entered immediately upon successful `signOut(forgetAccount)` from the workspace; updates URL to `/signed-out` (via `history.pushState` / `replaceState`) and renders the **Dedicated Signed-Out Screen**. Cross-tab `BroadcastChannel` `'signed-out'` events also transition sibling tabs cleanly out of the workspace to `/signed-out`.
- `expired` — Preserves existing behavior: keeps mounted `<Workspace hidden>` so unsaved drafts survive, and displays the **Split Sign-In Screen** with a clear session-expired banner above Google Sign-In.
- `failed` — Branded retry state when `/api/session` cannot be reached, with a "Try again" action and link to browse the landing overview.

### Deployment Routing (`vercel.json`)
- Add SPA rewrites for `/sign-in`, `/signed-out`, and `/welcome` -> `/index.html`.
- Apply the existing `Cross-Origin-Opener-Policy: same-origin-allow-popups` header to `/`, `/sign-in`, `/signed-out`, and `/welcome` so Google Identity Services popups work reliably on every entry path.

---

## 6. Screen-by-Screen Specification

### Screen 1: Landing Page (`/`)
1. **Hero Theater (`#171124` background):**
   - **Minimal Editorial Nav:** ResiBilis mark + wordmark on left; smooth-scroll links (`How it works`, `Print layouts`, `Siloed`) in center; crisp high-contrast `Sign in` button (`#fffdfa` paper fill with `#171124` ink text) on right.
   - **Left Column (Editorial Copy):**
     - Eyebrow: `Bespoke Client Commission · Garment Workshop`
     - Display Headline: *"Paper-crisp receipts, tailored for one garment business."*
     - Subcopy: Explains in plain language that ResiBilis was custom-built for a single client's daily workflow—matching their exact Delivery and Counter layouts, presets, and 2-up A4 print sheets down to the cut line.
     - Primary CTA: **Try the Workspace** (opens `/sign-in`). Secondary CTA: **Watch how it flows →** (smooth-scrolls to the motion story section).
     - Subtle interaction cue: *"Move over the receipts to tilt, or click either sheet to switch layouts."*
   - **Right Column (Interactive Three.js 3D Receipt Stage):**
     - Renders two realistic textured A4 paper receipt planes in Three.js (**Delivery Receipt #D042** and **Counter Receipt #C019**), using high-resolution canvas-generated textures styled faithfully after ResiBilis's actual 2-up perforated A4 templates with **strictly neutral placeholder garment data** (no client names).
     - Studio-lit against the deep `#171124` theater with soft directional key light, warm paper fill, subtle rim highlight, and soft depth shadow separation between front and back sheets.
     - **Interactions:**
       - Smooth pointer-tracked 3D tilt (damped interpolation via `requestAnimationFrame`).
       - Clicking either receipt sheet (raycasted) OR clicking the **Delivery Receipt / Counter Receipt** pill switcher below triggers a **smooth two-phase physical paper-shuffle animation**: the incoming sheet fans outward, arcs cleanly forward in Z-depth, and settles into the hero front position while the outgoing sheet tucks neatly behind it (smooth ease-out deceleration, zero bounce).
     - **WebGL fallback:** If WebGL context creation fails or is unavailable, gracefully falls back to a CSS 3D interactive paper stack with the exact same two-phase shuffle animation and toggle pills so the hero never looks broken.
   - **Perforation Divider:** Full-width subtle dotted line with centered `CUT HERE · ACTUAL SIZE A4` transitioning from `#171124` into `#f7f5f9`.

2. **How It Flows — Embedded Motion Story (`#f7f5f9` background):**
   - Left column: Section kicker `How It Flows`, headline *"From rough stock notes to cut-ready sheets."*, concise non-technical copy, and 3 clickable scene tabs synced with the player:
     1. `01 · Start anywhere` — Drop in an existing file or type by hand.
     2. `02 · Automatic totals` — Every size, sack, and centavo lined up.
     3. `03 · Print, keep & send to Siloed` — Two receipts per sheet—and straight into Siloed.
   - Right column: An embedded **Remotion `<Player>`** composition (16:10 or 16:9 responsive stage, looping smoothly with play/pause + clicking any scene tab seeks directly to that beat).
     - Choreographs clean typographic and paper-motion scenes inside Remotion: animated spreadsheet/note rows organizing into structured garment sizes → live Counter pricing totals rolling up cleanly → a numbered 2-up A4 sheet sliding into place, saving to History, and directing its receipt record straight into a clean mobile companion handoff card for **Siloed** (carrying date and total automatically).
     - Zero technical jargon, zero client company names, smooth non-bouncy spring/ease curves.

3. **Why It Looks So Specific & Three-Column Editorial Band (`#fffdfa` background):**
   - **Single-client callout row:** *"Built for one client, not everyone."* Explains warmly why visitors who open the workspace will see tailored presets, size catalogs, sack/unfinished columns, and exact two-per-page A4 dimensions designed around one real team's paper workflow—and notes that client details are kept off this public preview.
   - **Three editorial top-ruled columns (no generic icon-tile boxes):**
     - `DELIVERY · SERIES D` — Two stock receipts on every page.
     - `COUNTER · SERIES C` — Pricing, totals, and automatic history.
     - `CONNECTED · SILOED` — Flows straight into [**Siloed**](https://siloed-app.pages.dev) (`https://siloed-app.pages.dev`, external link) so finished receipts carry their file, date, and totals straight over without double entry; includes a subtle inline note that direct one-tap sharing into Siloed is available on Android phones.
   - **Closing Callout Band (`#f1ebfc` wash):** *"Curious to try it yourself?"* — explains that signing in with Google opens an isolated personal workspace that never mixes with the client's live records, with a primary **Sign in with Google** button that navigates to `/sign-in` *(builder call: keeps the landing page free of `gsi/client` script loading and `/api/challenge` requests on initial page load)*.

### Screen 2: Redesigned Sign-In Screen (`/sign-in` & `#invite=...` & `expired`)
- **Split-Stage Editorial Layout** (stacks cleanly on mobile, keeping sign-in immediately reachable):
  - **Left Visual Stage (`#171124` theater):** ResiBilis brand mark + `← Back to overview` button (hidden when locked by an expired in-progress session so users know signing in restores their open draft), a calm floating interactive 3D/tactile Delivery receipt preview (neutral sample data), and quiet footer caption: *"Bespoke for one client · Private per Google account."*
  - **Right Sign-In Panel (`#fffdfa` paper):** Preserves 100% of existing `SignIn` functionality from `src/owner-access.tsx`:
    - Dynamic heading/subcopy for normal sign-in vs invitation acceptance (`#invite=...`).
    - Session-expired notice banner when `expired === true`.
    - Remembered Google account card (`#remembered-google-account`) with avatar initial, email, and `#forget-saved-google-account` button (synced across tabs via `storage` event).
    - Official Google Identity Services rendered button (`ResizeObserver`-fitted), loading/signing status, error alert + retry button, and `#use-another-google-account` toggle.
    - `#stay-signed-in` 30-day checkbox preference.

### Screen 3: Dedicated Signed-Out Screen (`/signed-out`)
- Centered over the calm `#171124` Ink Theater backdrop with top-left ResiBilis brand mark.
- **Paper-Slip Farewell Card (`#fffdfa`):**
  - Top section: Monospace badge `SESSION CLOSED`, heading *"You're signed out"*, and reassuring note that saved receipts and number sequences remain safely stored in the workspace for next time (plus subtle confirmation if the saved browser account hint was forgotten).
  - Middle signature divider: Dotted perforation line with `SAFE ON THIS DEVICE`.
  - Bottom action strip (`#faf8fd`): Primary **Sign back in** button (navigates to `/sign-in`) and secondary **Back to landing** button (navigates to `/`).

### Screen 4: Redesigned In-Workspace Sign-Out Prompt (`#sign-out-dialog`)
- Refines `#sign-out-dialog` in `src/v31/workspace.html` and `src/access.css` to match the tactile paper-slip aesthetic (clean monospace `CONFIRM` kicker, crisp spacing, soft `#faf7ff` remembered-account checkbox block, calm `#f7f5f9` footer with `Stay here` and `Sign out` buttons).
- **Strict compatibility:** Preserves every existing ID (`#sign-out-dialog`, `#sign-out-form`, `#sign-out-title`, `#sign-out-description`, `#sign-out-account-option`, `#forget-google-account`, `#sign-out-error`, `#cancel-sign-out`, `#confirm-sign-out`) so `src/v31/app.mjs` works with zero regressions.

---

## 7. Performance, Dependencies & Code-Splitting

- **New Dependencies (installed during implementation):**
  - `three` + `@types/three` (Three.js 3D receipt stage)
  - `remotion` + `@remotion/player` (motion-graphics story reel)
- **Bundle Isolation:** Lazy-load the Landing Page (Three.js canvas + Remotion player) via `React.lazy` / dynamic `import()` so authenticated workspace users opening `/` directly never download Three.js or Remotion chunks.
- **Resource Cleanup:** Properly dispose Three.js WebGLRenderer, geometries, materials, canvas textures, `ResizeObserver`, and `requestAnimationFrame` loops on unmount.
- **Verification:** Run `npm run typecheck`, `npm test`, `npm run build`, visual inspection across desktop and mobile viewports in a real browser, and check with `npx impeccable detect src/` (if available via npm) to catch any design anti-patterns.

---

## 8. Left to the Builder

The following implementation details are intentionally left to the engineering plan and implementer:
- Exact Three.js camera FOV, lighting intensities, texture resolution (`devicePixelRatio` capping, e.g., `Math.min(dpr, 2)`), and shader/material roughness values.
- Exact Remotion composition frame rate, duration, scene frame boundaries, and React component breakdown inside `src/landing/`.
- Exact CSS class structure and module organization (`src/landing/`, `src/auth/`, shared brand header component), as long as workspace CSS (`public/receipt-design/style.css`, `mobile.css`) is not broken by landing styles.
- Exact local-dev preview ergonomics (e.g., ensuring `/welcome`, `/sign-in`, `/signed-out` can be visited and tested cleanly even when `local-receipts.ts` provides a default local dev session).

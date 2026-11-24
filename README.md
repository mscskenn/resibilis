# ResiBilis

ResiBilis is a private workspace for Delivery and Counter receipts. The v31 design includes the receipt editor, file import, CSV export, A4 PDF preview, and History.

## Run locally

Use Node.js 22.18 or later.

```sh
npm ci
npm run dev
```

Open the loopback address printed by Vite. Add `/honor-x9c` for the interactive 408 × 900 demo. Local development starts with empty, in-memory History and local D001/C001 sequences. Those records reset when Vite restarts. Set `VITE_RESIBILIS_API=enabled` when testing with another same-origin API.

`npm test` checks drafts, PDF rendering, numbering, original-file storage, and the protected API. `npm run build` type-checks the application and builds the browser assets into `dist/`.

## Manual entry rules

- Drafts are kept in the open page. Switching receipt types, steps, or the item layout preserves the corresponding draft.
- Company and date are required, and From is set to Joel Moscosa. Blank optional fields stay blank on paper. Entered quantities must be non-negative with up to three decimal places. Sacks and unfinished counts are optional non-negative whole numbers.
- Fung's Garments uses its product and size catalog. CTG Garments uses free-text product and size fields.
- A Counter Amount defaults to Quantity × Price, rounded half up to the centavo. An entered Amount overrides it. Confirm these defaults with approved completed receipts before production issuance.
- CSV uses UTF-8, quoted fields, and a leading apostrophe on potentially executable text cells. Identifier digits are emitted as entered. Set identifier columns to Text when opening a CSV in an app that automatically converts numeric-looking cells.

## Preview configuration

- GitHub pushes to `preview` trigger Vercel Preview builds after the repository is connected. Automatic deployments from `main` are disabled during preview setup.
- Create a separate PostgreSQL database for Vercel Preview and apply the files under `migrations/` in order. Set `DATABASE_URL`, `RESIBILIS_ORIGIN`, `RESIBILIS_GOOGLE_CLIENT_ID`, and `RESIBILIS_SESSION_SECRET` in the preview environment. Use the full HTTPS origin and a separate random session secret of at least 32 characters.
- Register that origin as an authorized JavaScript origin on the Google OAuth Web Client. If Google restricts the test audience, include the invited Google accounts in the OAuth test audience. Vercel Deployment Protection is a separate access check for Preview URLs.
- With the intended database configured locally, use `npm run invite:workspace -- <Google email> <app origin>`. Share the generated seven-day link privately with the recipient. They must sign in with the matching verified Google email. First sign-in creates a private workspace with independent D and C number sequences starting at 1. Returning users sign in with Google from the app URL.
- To seed a workspace for someone with existing receipt records, use `npm run setup:owner -- <next-delivery-number> <next-counter-number>` with their verified Google subject in `RESIBILIS_GOOGLE_SUBJECT` and their database configured locally. Seed both values before they first sign in. Re-running provisioning preserves its counters.
- Use the Vercel environment to test Google sign-in, importing approved samples, generating and reopening a PDF, and retrieving the same saved file after a new login. Print at 100% on A4.

# ResiBilis

ResiBilis is a receipt workspace for Delivery stocks and Counter items. The first local milestone covers manual Details, Items, and Review, with a CSV download from Review.

## Run locally

Use Node.js 22.18 or later.

```sh
npm ci
npm run dev
```

Open the localhost address printed by Vite for the manual-entry preview. `npm test` checks draft handling, PDF rendering, numbering, original-file storage, and the protected API. `npm run build` type-checks the application and builds the browser assets into `dist/`.

## Manual entry rules

- Drafts are kept in the open page. Switching receipt types, steps, or the item layout preserves the corresponding draft.
- C# and DR# are optional in this milestone. Quantities must be positive with up to three decimal places. Sacks and unfinished counts are optional non-negative whole numbers.
- A Counter Amount defaults to Quantity × Price, rounded half up to the centavo. An entered Amount overrides it and is identified in the editor and Review. Confirm these defaults with approved completed receipts before production issuance.
- CSV uses UTF-8, quoted fields, and a leading apostrophe on potentially executable text cells. Identifier digits are emitted as entered. Set identifier columns to Text when opening a CSV in an app that automatically converts numeric-looking cells.

## Preview configuration

- GitHub pushes to `preview` trigger Vercel Preview builds after the repository is connected. Automatic deployments from `main` are disabled during preview setup.
- Create a separate PostgreSQL database for Vercel Preview and apply the files under `migrations/` in order. Set the five server-side environment variables listed in `.env.example` for the preview environment. Use the full HTTPS origin and a separate random session secret of at least 32 characters.
- Register that origin as an authorized JavaScript origin on the Google OAuth Web Client. Set `RESIBILIS_GOOGLE_SUBJECT` to the verified stable subject of the intended owner's Google account.
- Provision the owner with `npm run setup:owner -- <next-delivery-number> <next-counter-number>` after configuring the database and subject in `.env.local`. For a fresh installation use `1 1`. Set both values from the owner's existing records before any live issuance. Re-running provisioning leaves existing counters intact.
- Use the Vercel environment to test Google sign-in, generating and reopening a PDF, and getting the same file in History after a new login. Print at 100% on A4. File imports are outside the manual-entry milestone.

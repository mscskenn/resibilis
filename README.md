# ResiBilis

ResiBilis is a responsive web app for creating Delivery and Counter receipts. Enter receipt details or import an existing document, review the result, and generate a numbered A4 PDF. Saved receipts are available in History for reopening and printing.

## Features

- **Delivery receipts** group sizes under each stock and print up to two numbered receipts per A4 sheet.
- **Counter receipts** group products and sizes under one receipt number, with calculated totals and continuation pages for longer receipts.
- **File import and CSV export.** Import CSV, TSV, TXT, XLSX, DOC, DOCX, or a PDF with selectable text. Review the imported values before generating a receipt.
- **A4 PDF generation** with separate Delivery (`D`) and Counter (`C`) number sequences. Print the downloaded PDF at actual size (100%).
- **Receipt History** with date and receipt-type filters. Reopen or download the original PDF without issuing a new receipt number.
- **Google sign-in** with a private workspace and independent receipt numbering for each verified account on the deployed app.

## Run locally

Requires [Node.js](https://nodejs.org/) 22.18 or later and npm.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Use the root page for the responsive application or add `/honor-x9c` to see the same workspace inside the interactive 408 × 900 phone demo.

The default development server uses an in-memory API with empty History and receipt numbers starting at `D001` and `C001`. Restarting Vite resets the local records. Set `VITE_RESIBILIS_API=enabled` when testing against a separate API served from the same origin.

## Receipt workflow

1. Choose Delivery or Counter and enter the company, date, and sender.
2. Add the receipt items and sizes, or use **Import file** to fill the draft from a supported document.
3. Review the details and totals, then generate the PDF. Use **Save CSV** if you need an editable copy of the draft data.
4. Open **History** to find the saved original when you need to print or download it again.

### Data entry and export

- Drafts stay in the open page. Changing receipt types, steps, or Cards/Grid views preserves the corresponding draft.
- The sender defaults to the signed-in Google account's display name and can be edited per draft. Blank optional fields stay blank in the PDF.
- Fung's Garments uses its product and size catalog. CTG Garments accepts free-text products and sizes.
- Quantities are non-negative and accept up to three decimal places. Sacks and unfinished counts are optional non-negative whole numbers.
- A Counter amount defaults to quantity × price, rounded half up to the centavo. An entered amount overrides the calculated amount. Confirm these rules with approved completed receipts before production issuance.
- CSV export uses UTF-8, quotes fields, and prefixes potentially executable text with an apostrophe. Configure identifier columns as **Text** in spreadsheet apps to preserve leading zeros.

## Tech stack

| Layer | Technology |
| --- | --- |
| Web app | React, TypeScript, and Vite |
| Server | Node.js and Vercel Functions |
| Storage | PostgreSQL for receipt numbers, saved PDFs, and workspace data |
| Sign-in | Google Identity Services and `google-auth-library` |
| PDF generation | `pdf-lib` with `@pdf-lib/fontkit` for font embedding |

## Deploy on Vercel

Use `main` for Production and `preview` for Preview. Give Preview and Production separate PostgreSQL databases and session secrets. Apply the SQL files in [`migrations/`](migrations/) in numeric order to each database before the app uses it.

Set the following variables in the matching Vercel environment. See [`.env.example`](.env.example) for the names used by the project.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for that environment |
| `RESIBILIS_ORIGIN` | Exact HTTPS site origin, such as `https://example.vercel.app` |
| `RESIBILIS_GOOGLE_CLIENT_ID` | Google OAuth Web Client ID |
| `RESIBILIS_SESSION_SECRET` | Random session secret of at least 32 characters |

Add each app origin under **Authorized JavaScript origins** on the Google OAuth Web Client. Vercel Deployment Protection can require a separate sign-in to reach a Preview URL.

A verified Google account gets a private workspace on first sign-in. If an invitation link is used, sign in with the invited Google email. For a workshop continuing an existing receipt sequence, configure `DATABASE_URL` and the verified `RESIBILIS_GOOGLE_SUBJECT` locally and run this before the account's first sign-in:

```sh
npm run setup:owner -- <next-delivery-number> <next-counter-number>
```

Pass the next unused integer for each sequence. Running provisioning again preserves existing counter values.

On the deployed Preview, test Google sign-in, import an approved sample, generate a PDF, and verify you can retrieve the same saved original after signing in again. Check an actual-size print on A4.

## Development checks

| Command | Purpose |
| --- | --- |
| `npm test` | Runs tests for draft behavior, imports, numbering, PDF rendering, original-file storage, and the protected API. |
| `npm run typecheck` | Checks TypeScript without emitting files. |
| `npm run build` | Runs type checks and builds the browser assets into `dist/`. |

## Repository layout

| Path | Contents |
| --- | --- |
| [`src/`](src/) | App entry point, receipt workspace, and receipt rules |
| [`src/server/`](src/server/) | Receipt API, number issuance, PDF rendering, and PostgreSQL integration |
| [`api/`](api/) | Vercel API entry point |
| [`migrations/`](migrations/) | Database schema migrations |
| [`tests/`](tests/) | Automated tests |

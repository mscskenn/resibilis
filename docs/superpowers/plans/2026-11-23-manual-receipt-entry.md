# Manual receipt entry implementation plan

**Goal** Build a local, responsive Delivery and Counter editor with Details, Items, and Review.

**Architecture** Use a shared TypeScript model for drafts, validation, and exact calculations. Render the editor in React with Vite and apply the supplied ResiBilis mockups to the layout.

**Spec** ResiBilis build specification, sections 3, 4, 9 step 2, and 13, with manual entry as the first milestone.

## Tasks

- [x] Define receipt drafts, stable row identities, local calendar dates, and validation. Test blank and partial rows, text identifiers, and exact Counter calculations.
- [x] Build responsive Details, Items, and Review screens. Exercise both types, isolated draft state, confirmation dialogs, Cards and Grid, and field errors.
- [x] Implement Review CSV download with proper quoting and text-cell formula protection. Test text identifiers, embedded delimiters, and multiline input.
- [x] Run the tests, type checking, production build, and browser workflows at desktop and compact widths.

Browser verification exercised the ten viewport profiles from the spec in Chromium. It covered automatic and explicit layout selection, draft retention, error focus, confirmation and focus restoration, and the downloaded CSV. At 320 CSS px, the Grid keeps horizontal scrolling inside its own region. Native Safari and Android Chrome are part of release verification.

The numbered PDF, Google sign-in, History, and import belong to subsequent milestones. Keep drafts in memory and keep the receipt number read-only.

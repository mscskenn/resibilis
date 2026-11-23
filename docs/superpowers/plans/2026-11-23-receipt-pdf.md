# Receipt PDF renderer plan

Use the supplied A4 Delivery and Counter PDFs as versioned backgrounds. Prepare each validated draft by measuring its values against the template before a future issuance transaction allocates numbers. Render the prepared batch with numbers provided by the caller.

- [x] Cover receipt count, separate series, non-repeating numbers, overflow, and stable prepared data with tests.
- [x] Add a server-side renderer with Unicode font embedding, the approved field coordinates, and two receipt slots per page.
- [x] Reopen and render sample PDFs to verify page geometry, distinct slot contents, the cut guide, field order, margins, and the blank lower slot.

PDFium rendered both templates with the full Noto Sans font, including accented names, numbered receipts, leading-zero IDs, and monetary values. Single and odd batches have an empty lower slot below the cut guide. A physical A4 print remains a release check.

The manual editor keeps its current workflow until protected issuance and History are available. The rendering tests use synthetic receipts.

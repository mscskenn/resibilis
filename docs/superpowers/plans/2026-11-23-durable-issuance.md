# Durable receipt issuance plan

**Goal** Save the original A4 PDF, its assigned numbers, the next sequence, and immutable receipt details in PostgreSQL.

- [x] Add and exercise the schema, explicit owner and starting-series provisioning, and owner-scoped read operations.
- [x] Validate and measure the PDF before taking locks. In one transaction, resolve retries, allocate the correct series, render and save the original PDF, and advance the series.
- [x] Exercise overlapping requests, retries, rollback, resumed numbering, and original bytes with a local PostgreSQL test runtime.

Local tests use PGlite. Verify transaction behavior across separate managed PostgreSQL connections in Vercel Preview before release. The development editor can continue to work with drafts without a configured API.

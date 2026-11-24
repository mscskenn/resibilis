import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createDraft, createItem } from '../src/receipts.ts';
import { getSavedPdf, issueReceiptBatch, listReceiptHistory, provisionReceiptOwner, type ReceiptDatabase } from '../src/server/issuance.ts';

let pg: PGlite;
let database: ReceiptDatabase;

before(async () => {
  pg = await PGlite.create();
  database = pg;
  await pg.exec(await readFile(new URL('../migrations/001_receipt_issuance.sql', import.meta.url), 'utf8'));
});

after(async () => { await pg?.close(); });

function delivery() {
  const draft = createDraft('delivery', new Date(2026, 10, 23));
  draft.details.company = 'CTG Garments';
  Object.assign(draft.stocks[0], { stock: '00042', c: '00123' });
  Object.assign(draft.stocks[0].sizes[0], { size: 'M', quantity: '12' });
  return draft;
}

function counter() {
  const draft = createDraft('counter', new Date(2026, 10, 23));
  draft.details.company = 'CTG Garments';
  draft.items = ['Office polo', 'Plain shirt'].map((description) => ({ ...createItem(), description, size: 'M', quantity: '2', price: '2.50', amount: '4.99' }));
  return draft;
}

test('seeds each series explicitly and preserves the original bytes and accepted values', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-a', { delivery: 42n, counter: 1n });
  assert.deepEqual(await listReceiptHistory(database, owner), []);
  const deliveryExport = await issueReceiptBatch(database, owner, delivery(), randomUUID());
  const counterExport = await issueReceiptBatch(database, owner, counter(), randomUUID());
  assert.deepEqual(deliveryExport.receiptNumbers, ['D042']);
  assert.deepEqual(counterExport.receiptNumbers, ['C001', 'C002']);
  assert.deepEqual((await listReceiptHistory(database, owner)).map(({ id }) => id), [counterExport.id, deliveryExport.id]);
  assert.equal(deliveryExport.receiptDate, '2026-11-23');
  const saved = await getSavedPdf(database, owner, counterExport.id);
  assert.ok(saved);
  assert.equal(createHash('sha256').update(saved.bytes).digest('hex'), counterExport.checksum);
  assert.deepEqual((await getSavedPdf(database, owner, counterExport.id))?.bytes, saved.bytes);
  const snapshot = await pg.query<{ amount: string }>('SELECT snapshot->>\'amount\' AS amount FROM issued_receipts WHERE export_id = $1 ORDER BY position', [counterExport.id]);
  assert.deepEqual(snapshot.rows, [{ amount: '4.99' }, { amount: '4.99' }]);
  assert.equal(await provisionReceiptOwner(database, 'test-owner-a', { delivery: 1n, counter: 1n }), owner);
  assert.deepEqual((await issueReceiptBatch(database, owner, delivery(), randomUUID())).receiptNumbers, ['D043']);
});

test('retries with the same input return the original export and conflicting keys fail', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-b', { delivery: 1n, counter: 1n });
  const key = randomUUID();
  const [first, retry] = await Promise.all([issueReceiptBatch(database, owner, delivery(), key), issueReceiptBatch(database, owner, delivery(), key)]);
  assert.deepEqual(first, retry);
  await assert.rejects(issueReceiptBatch(database, owner, counter(), key), /different draft/);
  assert.equal((await listReceiptHistory(database, owner)).length, 1);
  const later = await Promise.all([issueReceiptBatch(database, owner, delivery(), randomUUID()), issueReceiptBatch(database, owner, delivery(), randomUUID())]);
  assert.deepEqual(later.flatMap((entry) => entry.receiptNumbers).sort(), ['D002', 'D003']);
});

test('receipt writes and counters roll back together when a save fails', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-c', { delivery: 1n, counter: 9n });
  const key = randomUUID();
  await pg.exec(`CREATE FUNCTION reject_receipt_for_test() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'test receipt storage failure'; END $$;
    CREATE TRIGGER reject_receipt BEFORE INSERT ON issued_receipts FOR EACH ROW EXECUTE FUNCTION reject_receipt_for_test();`);
  try {
    await assert.rejects(issueReceiptBatch(database, owner, counter(), key), /test receipt storage failure/);
    assert.deepEqual(await listReceiptHistory(database, owner), []);
    assert.deepEqual((await pg.query('SELECT id FROM receipt_exports WHERE owner_id = $1', [owner])).rows, []);
  } finally {
    await pg.exec('DROP TRIGGER reject_receipt ON issued_receipts; DROP FUNCTION reject_receipt_for_test();');
  }
  assert.deepEqual((await issueReceiptBatch(database, owner, counter(), key)).receiptNumbers, ['C009', 'C010']);
});

test('an issuance key detects changes to printed Counter formatting', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-formatting', { delivery: 1n, counter: 1n });
  const draft = counter();
  const key = randomUUID();
  Object.assign(draft.items[0], { price: '4', amount: '8' });
  await issueReceiptBatch(database, owner, draft, key);
  Object.assign(draft.items[0], { price: '4.00', amount: '8.00' });
  await assert.rejects(issueReceiptBatch(database, owner, draft, key), /different draft/);
  assert.equal((await listReceiptHistory(database, owner)).length, 1);
});

test('History and direct PDF retrieval are owner-scoped and checksums detect changed bytes', async () => {
  const primary = await provisionReceiptOwner(database, 'test-owner-d', { delivery: 1n, counter: 1n });
  const secondary = await provisionReceiptOwner(database, 'test-owner-e', { delivery: 1n, counter: 1n });
  const entry = await issueReceiptBatch(database, primary, delivery(), randomUUID());
  assert.deepEqual(await listReceiptHistory(database, secondary), []);
  assert.equal(await getSavedPdf(database, secondary, entry.id), undefined);
  await pg.query("UPDATE receipt_exports SET pdf = decode('00', 'hex') WHERE id = $1", [entry.id]);
  await assert.rejects(getSavedPdf(database, primary, entry.id), /checksum/i);
});

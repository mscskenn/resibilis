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
  Object.assign(draft.stocks[0], { stock: '00042', c: '00123', dr: '00456' });
  Object.assign(draft.stocks[0].sizes[0], { size: 'M', quantity: '12', sacks: '2' });
  return draft;
}

function counter() {
  const draft = createDraft('counter', new Date(2026, 10, 23));
  draft.details.company = 'CTG Garments';
  draft.items = ['Office polo', 'Plain shirt'].map((description) => ({ ...createItem(), description, size: 'M', c: '00111', dr: '00222', quantity: '2', price: '2.50', amount: '4.99' }));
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

test('added Counter sizes are stored under the same number and included in retries', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-counter-sizes', { delivery: 1n, counter: 15n });
  const draft = counter();
  const key = randomUUID();
  const lines = [{ id: randomUUID(), size: 'L', quantity: '3', price: '2.50', amount: '' }];
  Object.assign(draft.items[0], { sizes: lines });
  const issued = await issueReceiptBatch(database, owner, draft, key);
  assert.deepEqual(issued.receiptNumbers, ['C015', 'C016']);
  const snapshot = await pg.query<{ sizes: object; total: string }>(`SELECT snapshot->'sizes' AS sizes, snapshot->>'amountTotal' AS total
    FROM issued_receipts WHERE export_id = $1 AND receipt_number = 'C015'`, [issued.id]);
  assert.deepEqual(snapshot.rows, [{
    sizes: [{ size: 'L', quantity: '3', price: '2.50', amount: '7.50', calculatedAmount: '7.50' }], total: '12.49',
  }]);
  lines.push({ id: randomUUID(), size: ' ', quantity: '', price: '', amount: '' });
  assert.deepEqual(await issueReceiptBatch(database, owner, draft, key), issued);
  lines[0].size = 'XL';
  await assert.rejects(issueReceiptBatch(database, owner, draft, key), /different draft/);
  assert.deepEqual((await issueReceiptBatch(database, owner, draft, randomUUID())).receiptNumbers, ['C017', 'C018']);
});

test('moving a single Counter size to an added field replays a previously saved flat receipt', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-flat-counter', { delivery: 1n, counter: 1n });
  const draft = counter();
  draft.items.length = 1;
  const key = randomUUID();
  const item = draft.items[0];
  item.price = '2.5';

  const issued = await issueReceiptBatch(database, owner, draft, key);
  const oldUnit = {
    details: { company: 'CTG Garments', from: 'Joel Moscosa', date: '2026-11-23', receivedBy: '' },
    description: 'Office polo', size: 'M', c: '00111', dr: '00222', quantity: '2', price: '2.5', amount: '4.99', calculatedAmount: '5.00',
  };
  const oldChecksum = (price: string) => createHash('sha256')
    .update(JSON.stringify({ type: 'counter', units: [{ ...oldUnit, price }] })).digest('hex');
  const { rows: [{ input_checksum }] } = await pg.query<{ input_checksum: string }>(
    'SELECT input_checksum FROM receipt_exports WHERE id = $1', [issued.id]);
  assert.equal(input_checksum, oldChecksum('2.5'));

  const { size, quantity, price, amount } = item;
  Object.assign(item, { size: '', quantity: '', price: '', amount: '', sizes: [{ id: randomUUID(), size, quantity, price, amount }] });
  assert.deepEqual(await issueReceiptBatch(database, owner, draft, key), issued);
  await pg.query("UPDATE receipt_exports SET template_version = 'a4-v1', input_checksum = $2 WHERE id = $1", [issued.id, oldChecksum('2.50')]);
  assert.deepEqual(await issueReceiptBatch(database, owner, draft, key), { ...issued, templateVersion: 'a4-v1' });
  const saved = await getSavedPdf(database, owner, issued.id);
  assert.equal(saved?.checksum, issued.checksum);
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

test('a Counter draft with ten products issues and stores one number across continuation pages', async () => {
  const owner = await provisionReceiptOwner(database, 'test-owner-counter-contents', { delivery: 1n, counter: 12n });
  const draft = { ...counter(), singleReceipt: true as const };
  draft.items = Array.from({ length: 10 }, (_, index) => ({
    ...createItem(), description: `Product ${index + 1}`, size: 'S', c: '00111', dr: '00222', quantity: '1', price: '10',
    sizes: Array.from({ length: 6 }, (_, line) => ({ id: randomUUID(), size: `Size ${line + 2}`, quantity: '1', price: '10', amount: '' })),
  }));
  const key = randomUUID();
  const result = await issueReceiptBatch(database, owner, draft, key);
  assert.deepEqual(result.receiptNumbers, ['C012']);
  assert.equal(result.pageCount, 4);
  assert.deepEqual(await issueReceiptBatch(database, owner, draft, key), result);
  const { rows } = await pg.query<{ total: string; products: number }>(`SELECT snapshot->>'amountTotal' AS total,
    jsonb_array_length(snapshot->'items') AS products FROM issued_receipts WHERE export_id = $1`, [result.id]);
  assert.deepEqual(rows, [{ total: '700.00', products: 10 }]);
  draft.items.push({ ...createItem(), description: 'Over the limit', size: 'S', c: '00111', dr: '00222', quantity: '1', price: '10' });
  await assert.rejects(issueReceiptBatch(database, owner, draft, randomUUID()), /10 products/);
  draft.items = draft.items.slice(0, 1);
  const next = await issueReceiptBatch(database, owner, draft, randomUUID());
  assert.deepEqual(next.receiptNumbers, ['C013']);
});

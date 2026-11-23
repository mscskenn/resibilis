import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { createDraft, createItem, createSize, type Draft } from '../src/receipts.ts';
import { prepareReceiptPdf, PdfLayoutError } from '../src/server/receipt-pdf.ts';

function sampleDelivery() {
  const draft = createDraft('delivery', new Date(2026, 10, 23));
  draft.details.company = 'CTG Garments';
  draft.details.from = 'Joël Moscosa';
  draft.details.receivedBy = 'María Peña';
  Object.assign(draft.stocks[0], { stock: '00042', c: '00123', dr: '004567' });
  Object.assign(draft.stocks[0].sizes[0], { size: 'M', quantity: '12', sacks: '4', unfinished: '2' });
  draft.stocks[0].sizes.push({ ...createSize(), size: 'L', quantity: '8', sacks: '0' });
  return draft;
}

function sampleCounter(count: number) {
  const draft = createDraft('counter', new Date(2026, 10, 23));
  draft.details.company = 'CTG Garments';
  draft.items = Array.from({ length: count }, (_, index) => ({
    ...createItem(), description: `Sample Counter item ${index + 1}`, size: 'XL', c: '00221',
    quantity: '12', price: '35.00', amount: '419.00',
  }));
  return draft;
}

test('one, two, and three units produce the correct count of A4 portrait sheets', async () => {
  const cases: [Draft, string[], number][] = [
    [sampleDelivery(), ['D001'], 1],
    [sampleCounter(2), ['C001', 'C002'], 1],
    [sampleCounter(3), ['C001', 'C002', 'C003'], 2],
  ];
  for (const [draft, numbers, pageCount] of cases) {
    const prepared = await prepareReceiptPdf(draft);
    assert.equal(prepared.receiptCount, numbers.length);
    const doc = await PDFDocument.load(await prepared.render(numbers));
    assert.equal(doc.getPageCount(), pageCount);
    for (const page of doc.getPages()) {
      assert.ok(Math.abs(page.getWidth() - 595.2756) < 0.01);
      assert.ok(Math.abs(page.getHeight() - 841.8898) < 0.01);
      assert.equal(page.getRotation().angle, 0);
    }
  }
});

test('a prepared batch requires one distinct number from its series per receipt', async () => {
  const prepared = await prepareReceiptPdf(sampleCounter(2));
  for (const numbers of [['C001'], ['D001', 'D002'], ['C001', 'C001'], ['C000', 'C002']]) {
    await assert.rejects(prepared.render(numbers), /receipt number/i);
  }
});

test('the receipt values embed the complete font from the pinned v31 design', async () => {
  const prepared = await prepareReceiptPdf(sampleDelivery());
  const doc = await PDFDocument.load(await prepared.render(['D901']));
  const resources = doc.getPage(0).node.Resources();
  assert.ok(resources);
  const fonts = resources.lookup(PDFName.of('Font'), PDFDict);
  const valueFont = fonts.lookup(fonts.keys()[0], PDFDict);
  const descendants = valueFont.lookup(PDFName.of('DescendantFonts'), PDFArray);
  const descriptor = descendants.lookup(0, PDFDict).lookup(PDFName.of('FontDescriptor'), PDFDict);
  const embedded = descriptor.lookup(PDFName.of('FontFile2'), PDFRawStream);
  const digest = createHash('sha256').update(decodePDFRawStream(embedded).decode()).digest('hex');
  assert.equal(digest, '89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d');
});

test('an eighth size row is rejected during preparation with the stock field identified', async () => {
  const draft = sampleDelivery();
  const stock = draft.stocks[0];
  stock.sizes.push(...Array.from({ length: 6 }, () => ({ ...createSize(), size: 'XL', quantity: '1' })));
  await assert.rejects(prepareReceiptPdf(draft), (error: unknown) => {
    assert.ok(error instanceof PdfLayoutError);
    assert.equal(error.field, `stock-${stock.id}-stock`);
    assert.match(error.message, /7 size rows/);
    return true;
  });
});

test('a description exceeding the printable area produces a field-level error', async () => {
  const draft = sampleCounter(1);
  draft.items[0].description = 'Garment with long description '.repeat(12);
  await assert.rejects(prepareReceiptPdf(draft), (error: unknown) => {
    assert.ok(error instanceof PdfLayoutError);
    assert.equal(error.field, `item-${draft.items[0].id}-description`);
    return true;
  });
});

test('a long unbroken description that fits across two lines can be printed', async () => {
  const draft = sampleCounter(1);
  draft.items[0].description = 'W'.repeat(24);
  const prepared = await prepareReceiptPdf(draft);
  const doc = await PDFDocument.load(await prepared.render(['C001']));
  assert.equal(doc.getPageCount(), 1);
});

test('editing the original draft after preparation cannot change the prepared receipt count', async () => {
  const draft = sampleCounter(2);
  const prepared = await prepareReceiptPdf(draft);
  draft.items.push({ ...createItem(), description: 'New item', size: 'M', quantity: '1', price: '1.00' });
  assert.equal(prepared.receiptCount, 2);
  const doc = await PDFDocument.load(await prepared.render(['C041', 'C042']));
  assert.equal(doc.getPageCount(), 1);
});

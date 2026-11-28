import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import fontkit from '@pdf-lib/fontkit';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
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
    ...createItem(), description: `Sample Counter item ${index + 1}`, size: 'XL', c: '00221', dr: '004567',
    quantity: '12', price: '35.00', amount: '419.00',
  }));
  return draft;
}

async function firstPageCommands(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  return pageCommands(doc, 0);
}

function pageCommands(doc: PDFDocument, index: number) {
  const contents = doc.getPage(index).node.lookup(PDFName.of('Contents'), PDFArray);
  return new TextDecoder().decode(decodePDFRawStream(contents.lookup(0, PDFRawStream)).decode());
}

async function receiptFont() {
  const measurements = await PDFDocument.create();
  measurements.registerFontkit(fontkit);
  return measurements.embedFont(await readFile(new URL('../src/server/templates/NotoSans-Regular.ttf', import.meta.url)));
}

test('one adaptive Counter table shows only the reviewed rows under a single number', async () => {
  const draft = sampleCounter(3);
  draft.singleReceipt = true;
  draft.items[0].sizes = [{ id: 'small', size: 'S', quantity: '3', price: '2.50', amount: '' }];
  Object.assign(draft.items[2], { size: 'M', quantity: '0', price: '0', amount: '' });
  draft.details.receivedBy = 'María Peña';

  const prepared = await prepareReceiptPdf(draft);
  assert.equal(prepared.receiptCount, 1);
  assert.equal(prepared.pageCount, 1);
  await assert.rejects(prepared.render(['C001', 'C002']), /receipt number/i);
  const doc = await PDFDocument.load(await prepared.render(['C001']));
  assert.equal(doc.getPageCount(), 1);
  assert.equal(doc.getSubject(), 'ResiBilis Counter Rows v1:[[2,1,1]]');

  const page = doc.getPage(0);
  const objects = page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
  assert.equal(objects.keys().length, 1);
  const header = objects.lookup(objects.keys()[0], PDFRawStream);
  const headerBounds = header.dict.lookup(PDFName.of('BBox'), PDFArray);
  assert.equal(headerBounds.lookup(3, PDFNumber).asNumber() - headerBounds.lookup(1, PDFNumber).asNumber(), 148);
  const headerCommands = new TextDecoder().decode(decodePDFRawStream(header).decode());
  assert.equal([...headerCommands.matchAll(/\(COUNTER RECEIPT\) Tj/g)].length, 1);
  assert.doesNotMatch(headerCommands, /\((?:CUT HERE|TOTAL|RECEIVED BY)\) Tj/);

  const commands = pageCommands(doc, 0);
  const horizontalRules = [...commands.matchAll(/^([\d.]+) ([\d.]+) m\n([\d.]+) \2 l$/gm)]
    .map(([, left, y, right]) => [Number(left), Number(right), Number((page.getHeight() - Number(y)).toFixed(3))]);
  const bodyRules = horizontalRules.filter(([, , top]) => top > 148 && top <= 238);
  assert.deepEqual(bodyRules, [[164, 214, 170.5], [333, 563.28, 170.5], [32, 563.28, 193], [32, 563.28, 215.5], [32, 563.28, 238]]);
  assert.equal(horizontalRules.filter(([left, right, top]) => left === 32 && right === 563.28 && top > 238).length, 0);
  const font = await receiptFont();
  const positions = (value: string) => [...commands.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+(<[A-F0-9]+>) Tj/g)]
    .filter(([, , , text]) => text === String(font.encodeText(value)))
    .map(([, x, y]) => [Number(x), Number((page.getHeight() - Number(y)).toFixed(3))]);
  for (const value of ['C001', 'Sample Counter item 1', 'Sample Counter item 2', 'Sample Counter item 3', 'TOTAL', '845.50', 'María Peña']) {
    assert.equal(positions(value).length, 1, value);
  }
  assert.equal(positions('426.50').length, 0);
  assert.equal(positions('845.50')[0][1], 254);
  assert.equal(positions('María Peña')[0][1], 291);
  const [description] = positions('Sample Counter item 1');
  assert.equal(description[1], 173.5);
  assert.ok(Math.abs(description[0] + font.widthOfTextAtSize('Sample Counter item 1', 8.5) / 2 - 98) < 0.001);
});

test('adaptive Counter pagination keeps product groups together and signs only the final page', async () => {
  const draft = sampleCounter(9);
  draft.singleReceipt = true;
  draft.details.receivedBy = 'María Peña';
  for (const [index, lineCount] of [7, 7, 7, 6, 7, 7, 7, 7, 1].entries()) {
    const item = draft.items[index];
    Object.assign(item, { quantity: '1', price: '1.00', amount: index === 0 ? '1.50' : '' });
    item.sizes = Array.from({ length: lineCount - 1 }, (_, size) => ({
      id: `extra-${index}-${size}`, size: `S-${size}`, quantity: '1', price: '1.00', amount: '',
    }));
  }

  const prepared = await prepareReceiptPdf(draft);
  assert.equal(prepared.receiptCount, 1);
  assert.equal(prepared.pageCount, 3);
  const doc = await PDFDocument.load(await prepared.render(['C934']));
  assert.equal(doc.getPageCount(), 3);
  assert.equal(doc.getSubject(), 'ResiBilis Counter Rows v1:[[7,7,7,6],[7,7,7],[7,1]]');
  const font = await receiptFont();
  for (const [index, items] of [[1, 2, 3, 4], [5, 6, 7], [8, 9]].entries()) {
    const page = doc.getPage(index);
    assert.ok(Math.abs(page.getWidth() - 595.2756) < 0.01);
    assert.ok(Math.abs(page.getHeight() - 841.8898) < 0.01);
    const commands = pageCommands(doc, index);
    const prints = (value: string) => commands.includes(`${font.encodeText(value)} Tj`);
    assert.ok(prints('C934'));
    assert.ok(prints(index === 0 ? 'Page 1 of 3' : `Continuation - page ${index + 1} of 3`));
    assert.equal(prints('TOTAL'), index === 2);
    assert.equal(prints('56.50'), index === 2);
    assert.equal(prints('María Peña'), index === 2);
    for (let product = 1; product <= 9; product += 1) {
      assert.equal(prints(`Sample Counter item ${product}`), items.includes(product));
    }
  }
});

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

test('Counter prints added size lines and their total in the first numbered slot', async () => {
  const draft = sampleCounter(1);
  Object.assign(draft.items[0], {
    description: 'Office polo', dr: '004567', sizes: [
      { id: 'second', size: 'M', quantity: '3', price: '2.50', amount: '' },
      { id: 'blank', size: ' ', quantity: '', price: '', amount: '' },
      { id: 'third', size: 'S', quantity: '4', price: '1', amount: '4.25' },
    ],
  });
  const prepared = await prepareReceiptPdf(draft);
  assert.equal(prepared.receiptCount, 1);

  const commands = await firstPageCommands(await prepared.render(['C001']));
  const printed = [...commands.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+(<[A-F0-9]+>) Tj/g)]
    .map(([, x, y, text]) => ({ x: Number(x), y: Number(y), text }));
  const font = await receiptFont();
  const positions = (value: string) => printed.filter(({ text }) => text === String(font.encodeText(value))).map(({ y }) => y);

  for (const shared of ['C001', 'Office polo', '00221', '004567']) assert.equal(positions(shared).length, 1, shared);
  const [primaryY] = positions('XL');
  const [secondY] = positions('M');
  const [thirdY] = positions('S');
  assert.equal(primaryY - secondY, 22.5);
  assert.equal(secondY - thirdY, 22.5);
  for (const [value, center, size] of [['Office polo', 98, 8.5], ['00221', 243, 9], ['004567', 302.5, 9]] as const) {
    const [placement] = printed.filter(({ text }) => text === String(font.encodeText(value)));
    assert.ok(Math.abs(placement.y - (primaryY + thirdY) / 2) < 0.001, value);
    assert.ok(Math.abs(placement.x + font.widthOfTextAtSize(value, size) / 2 - center) < 0.001, value);
  }
  assert.deepEqual(positions('7.50'), [secondY]);
  assert.deepEqual(positions('4.25'), [thirdY]);
  assert.equal(positions('430.75').length, 1);
  assert.ok(positions('430.75')[0] < thirdY);
});

test('Counter clears only the shared cells between populated sizes in each receipt slot', async () => {
  const draft = sampleCounter(2);
  const addedSize = { id: 'second', size: 'M', quantity: '3', price: '2.50', amount: '' };
  draft.items[0].sizes = [
    addedSize,
    { ...addedSize, id: 'blank', size: ' ', quantity: '', price: '' },
    { ...addedSize, id: 'third', size: 'S' },
  ];
  draft.items[1].sizes = [{ ...addedSize, id: 'lower-second' }];

  const numbers = ['C001', 'C002'];
  const prepared = await prepareReceiptPdf(draft);
  const commands = await firstPageCommands(await prepared.render(numbers));
  const coveredDividers = (stream: string) => [...stream.matchAll(
    /1 1 1 RG\n[\d.]+ w\n\[\] 0 d\n(?:[\d.]+ [\d.]+ m\n)?([\d.]+) ([\d.]+) m\n([\d.]+) ([\d.]+) l\nS/g,
  )].map(([, left, yStart, right, yEnd]) => {
    assert.equal(yStart, yEnd);
    return [Number(left), Number(right), Number(Number(yStart).toFixed(3))];
  });
  const sharedCells = [[32.375, 163.675], [214.325, 271.675], [272.325, 332.675]];
  assert.deepEqual(coveredDividers(commands), [671.39, 648.89, 263.445]
    .flatMap((divider) => sharedCells.map(([left, right]) => [left, right, divider])));

  const singleSizes = await prepareReceiptPdf(sampleCounter(2));
  assert.deepEqual(coveredDividers(await firstPageCommands(await singleSizes.render(numbers))), []);
});

test('an added Counter size fills the first line when the original size fields are blank', async () => {
  const draft = sampleCounter(1);
  const original = await prepareReceiptPdf(draft);
  const { size, quantity, price, amount } = draft.items[0];
  Object.assign(draft.items[0], {
    size: '', quantity: '', price: '', amount: '', sizes: [{ id: 'added', size, quantity, price, amount }],
  });
  const promoted = await prepareReceiptPdf(draft);
  assert.equal(await firstPageCommands(await promoted.render(['C001'])), await firstPageCommands(await original.render(['C001'])));
  draft.items[0].sizes![0].size = 'W'.repeat(60);
  await assert.rejects(prepareReceiptPdf(draft), { field: 'counter-size-added-size' });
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
  stock.sizes.push(...Array.from({ length: 6 }, () => ({ ...createSize(), size: 'XL', quantity: '1', sacks: '1' })));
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

test('generated PDFs embed siloed:v1 metadata in /Keywords across Delivery, adaptive Counter, and two-up Counter receipts', async () => {
  const delivery = sampleDelivery();
  delivery.details.company = 'Fung’s Garments';
  delivery.stocks[0].stock = 'A5 Kids Body Basic T-Shirt White';
  delivery.stocks[0].sizes = [{ ...createSize(), size: '#8', quantity: '12', sacks: '1', unfinished: '0' }];
  const deliveryBytes = await (await prepareReceiptPdf(delivery)).render(['D101']);
  const deliveryDoc = await PDFDocument.load(deliveryBytes);
  assert.equal(
    deliveryDoc.getKeywords(),
    'siloed:v1 {"source":"Fung’s Garments","date":"2026-11-23","category":"receipt"}',
  );

  const adaptive = sampleCounter(2);
  adaptive.singleReceipt = true;
  adaptive.items[0].sizes = [{ id: 'extra', size: 'S', quantity: '2', price: '10.00', amount: '' }];
  const adaptiveBytes = await (await prepareReceiptPdf(adaptive)).render(['C101']);
  const adaptiveDoc = await PDFDocument.load(adaptiveBytes);
  assert.equal(
    adaptiveDoc.getKeywords(),
    'siloed:v1 {"source":"CTG Garments","date":"2026-11-23","total":"858.00","category":"receipt"}',
  );

  const twoUp = sampleCounter(2);
  const twoUpBytes = await (await prepareReceiptPdf(twoUp)).render(['C102', 'C103']);
  const twoUpDoc = await PDFDocument.load(twoUpBytes);
  assert.equal(
    twoUpDoc.getKeywords(),
    'siloed:v1 {"source":"CTG Garments","date":"2026-11-23","total":"838.00","category":"receipt"}',
  );

  const calculatedCounter = createDraft('counter', new Date(2026, 10, 23));
  calculatedCounter.details.company = 'CTG Garments';
  calculatedCounter.singleReceipt = true;
  Object.assign(calculatedCounter.items[0], { description: 'Auto calculated item', size: 'M', c: '001', dr: '002', quantity: '3', price: '25.00', amount: '' });
  const calculatedBytes = await (await prepareReceiptPdf(calculatedCounter)).render(['C104']);
  const calculatedDoc = await PDFDocument.load(calculatedBytes);
  assert.equal(
    calculatedDoc.getKeywords(),
    'siloed:v1 {"source":"CTG Garments","date":"2026-11-23","total":"75.00","category":"receipt"}',
  );
});

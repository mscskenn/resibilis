import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDraft, createSize, createStock, reviewDraft, type CounterDraft, type DeliveryDraft } from '../src/receipts.ts';
import { receiptCsv } from '../src/receipt-csv.ts';

test('keeps the selected calendar date local and starts each draft with its own rows', () => {
  const delivery = createDraft('delivery', new Date(2026, 10, 23, 0, 15));
  const counter = createDraft('counter', new Date(2026, 10, 23, 0, 15));
  assert.equal(delivery.details.date, '2026-11-23');
  assert.equal(delivery.details.from, 'Joel Moscosa');
  assert.equal(delivery.details.company, '');
  assert.notEqual(delivery.stocks[0].id, counter.items[0].id);
});

test('Delivery groups size rows by stock and ignores wholly blank placeholders', () => {
  const draft = createDraft('delivery');
  draft.details.company = 'CTG Garments';
  draft.stocks[0].stock = '00042';
  draft.stocks[0].c = '00123';
  Object.assign(draft.stocks[0].sizes[0], { size: 'M', quantity: '0.1', sacks: '1', unfinished: '0' });
  draft.stocks[0].sizes.push({ ...createSize(), size: 'L', quantity: '0.2' }, createSize());
  draft.stocks.push({ ...createStock(), stock: 'X-1', sizes: [{ ...createSize(), size: 'XL', quantity: '4' }] }, createStock());

  const review = reviewDraft(draft);
  assert.deepEqual(review.issues, {});
  assert.deepEqual(review.units.map(({ stock, quantityTotal, sizes }) => [stock.stock, quantityTotal, sizes.length]), [
    ['00042', 300n, 2], ['X-1', 4000n, 1],
  ]);
  assert.equal(review.units[0].stock.c, '00123');
  assert.equal(review.units[0].sizes[0].unfinished, '0');
  assert.equal(review.units[0].sizes[1].unfinished, '');
});

test('flags invalid values while allowing blank fields for handwriting', () => {
  const draft: DeliveryDraft = createDraft('delivery');
  const stock = draft.stocks[0];
  stock.sizes[0].quantity = '-2';
  const issues = reviewDraft(draft).issues;
  assert.ok(issues.company);
  assert.ok(issues[`size-${stock.sizes[0].id}-quantity`]);
  draft.details.company = 'CTG Garments';
  stock.sizes[0].quantity = '';
  stock.dr = '00100';
  assert.deepEqual(reviewDraft(draft).issues, {});
  assert.equal(reviewDraft(draft).units.length, 1);
  draft.details.date = '0000-01-01';
  assert.ok(reviewDraft(draft).issues.date);
});

test('resolves Fung catalog spellings and kids sizes while rejecting unknown choices', () => {
  const draft = createDraft('counter');
  draft.details.company = 'Fung’s Garments';
  Object.assign(draft.items[0], { description: 'a5 kids body basic t-shirt white', size: '8', amount: '0' });
  const review = reviewDraft(draft);
  assert.deepEqual(review.issues, {});
  assert.equal(review.units[0].item.description, 'A5 Kids Body Basic T-Shirt White');
  assert.equal(review.units[0].item.size, '#8');
  assert.equal(review.units[0].accepted, 0n);
  draft.items[0].size = 'XS';
  assert.ok(reviewDraft(draft).issues[`item-${draft.items[0].id}-size`]);
  draft.items[0].description = 'Unknown';
  assert.ok(reviewDraft(draft).issues[`item-${draft.items[0].id}-description`]);
});

test('Counter rounds half a cent up and counts the accepted override once', () => {
  const draft: CounterDraft = createDraft('counter');
  draft.details.company = 'CTG Garments';
  Object.assign(draft.items[0], { description: 'Test garment', size: 'M', quantity: '0.5', price: '0.01' });
  draft.items.push({ ...draft.items[0], id: 'second', amount: '0.04' });
  const review = reviewDraft(draft);
  assert.deepEqual(review.units.map(({ calculated, accepted, overridden }) => [calculated, accepted, overridden]), [
    [1n, 1n, false], [1n, 4n, true],
  ]);
  assert.equal(review.amountTotal, 5n);
});

test('Counter totals accepted amounts across the sizes on each receipt', () => {
  const draft = createDraft('counter');
  draft.details.company = 'Fung’s Garments';
  Object.assign(draft.items[0], {
    description: 'a5 kids body basic t-shirt white', size: '8', quantity: '0.5', price: '0.01',
    sizes: [
      { id: 'second', size: '10', quantity: '2', price: '0.05', amount: '0.09' },
      { id: 'blank', size: ' ', quantity: '', price: '', amount: '' },
      { id: 'third', size: '12', quantity: '', price: '', amount: '0' },
    ],
  });

  const review = reviewDraft(draft);
  assert.deepEqual(review.issues, {});
  assert.equal(review.units.length, 1);
  const [receipt] = review.units;
  assert.equal(receipt.accepted, 1n);
  assert.deepEqual(receipt.sizes.map(({ id, size, accepted, overridden }) => [id, size, accepted, overridden]), [
    ['second', '#10', 9n, true], ['third', '#12', 0n, false],
  ]);
  assert.equal(receipt.amountTotal, 10n);
  assert.equal(review.amountTotal, 10n);
});

test('Counter identifies catalog and decimal issues by added size', () => {
  const draft = createDraft('counter');
  draft.details.company = 'Fung’s Garments';
  Object.assign(draft.items[0], {
    description: 'A5 Kids Body Basic T-Shirt White',
    sizes: [{ id: 'second', size: 'XS', quantity: '-2', price: '0.001', amount: 'bad' }],
  });
  assert.deepEqual(Object.keys(reviewDraft(draft).issues), [
    'counter-size-second-size', 'counter-size-second-quantity', 'counter-size-second-price', 'counter-size-second-amount',
  ]);
});

test('CSV escapes descriptions and formulas while preserving the source ID digits', () => {
  const draft = createDraft('counter');
  draft.details.company = 'CTG Garments';
  Object.assign(draft.items[0], {
    description: 'Shirt, "Blue"\nLong sleeve', size: ' =A1', c: '00123', quantity: '2', price: '1.05',
  });

  const csv = receiptCsv(draft);
  assert.ok(csv.includes('"Shirt, ""Blue""\nLong sleeve","\' =A1","00123"'));
  assert.ok(csv.includes('"2","1.05","2.10"'));
});

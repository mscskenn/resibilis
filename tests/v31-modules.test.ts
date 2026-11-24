import assert from 'node:assert/strict';
import test from 'node:test';
import { activeReceipts, amountFor, counterSizeLines, groupCounterRows, groupDeliveryRows, makeCSV, money, parseDelimited, quantityTotal, totalFor } from '../src/v31/core.mjs';
import { importReceipt } from '../src/v31/import.mjs';

test('Counter calculations preserve exact cents above the safe integer range', () => {
  const calculated = { quantity: '0.005', price: '1,801,439,850,948,198,600.00' };
  const override = { quantity: '1', price: '200', amount: '₱1,000.01' };

  assert.equal(amountFor(calculated), '9007199254740993.00');
  assert.equal(amountFor(override), '₱1,000.01');
  assert.equal(money(totalFor([calculated, override])), '9,007,199,254,741,993.01');
});

test('Counter totals handle explicit negative zero in imported values', () => {
  assert.equal(totalFor([{ amount: '-.000' }, { amount: '1.01' }]), '1.01');
});

test('Counter receipts with populated extras count once and include all amounts in the batch total', () => {
  const rows = activeReceipts('counter', [
    { description: '', sizes: [{ size: '', quantity: '0.005', price: '1.00', amount: '' }] },
    { description: 'Shirt', size: 'S', quantity: '1', price: '25', sizes: [
      { size: 'M', quantity: '2', price: '15', amount: '₱20.50' },
      { size: '', quantity: '', price: '', amount: '' },
    ] },
    { sizes: [{ size: ' ', quantity: '', price: '', amount: '' }] },
  ]);

  assert.equal(rows.length, 2);
  assert.equal(totalFor(rows), '45.51');
});

test('Delivery quantity sums can exceed the range of a floating point number', () => {
  const quantity = `1${'0'.repeat(309)}`;
  assert.equal(quantityTotal([{ quantity }, { quantity: '0.005' }]), `${quantity}.005`);
});

test('CSV output guards formula-looking text and retains leading zero identifiers', () => {
  const [headers, row] = parseDelimited(makeCSV('counter', { from: '\t@Name' }, [{
    description: ' ="Example"', cut: '0007', dr: '0008', quantity: '0.005', price: '1.00',
  }]));
  const cells = Object.fromEntries(headers.map((heading, index) => [heading, row[index]]));

  assert.equal(cells.From, "'\t@Name");
  assert.equal(cells.Description, "' =\"Example\"");
  assert.equal(cells['C#'], '0007');
  assert.equal(cells['DR#'], '0008');
  assert.equal(cells.Amount, '0.01');
});

test('CSV import keeps separate Delivery groups for identical stock identifiers', async () => {
  const file = new File([
    'Receipt Type,Company,Stock#,Size,Quantity,No. of Sacks,No. of Unfinished,C#,DR#,Receipt Group\n',
    'Delivery Receipt,CTG Garments,S-1,#8,2,1,0,001,002,1\n',
    'Delivery Receipt,CTG Garments,S-1,#10,3,1,1,001,002,1\n',
    'Delivery Receipt,CTG Garments,S-1,#12,1,,,001,002,2',
  ], 'stock.csv');
  const imported = await importReceipt(file);
  const stocks = groupDeliveryRows(imported.items);

  assert.equal(imported.type, 'delivery');
  assert.equal(imported.details.to, 'CTG Garments');
  assert.deepEqual(stocks.map(stock => stock.sizes.map(row => row.size)), [['#8', '#10'], ['#12']]);
  assert.equal(stocks[0].cut, '001');
  assert.equal(stocks[0].dr, '002');
  assert.deepEqual(stocks[0].sizes[1], { size: '#10', quantity: '3', sack: '1', unfinished: '1' });
});

test('Counter CSV round trips sizes in their original groups with leading zero identifiers', async () => {
  const item = { description: 'Polo', cut: '0007', dr: '0008', size: 'S', quantity: '1', price: '2.005' };
  const csv = makeCSV('counter', { to: 'CTG Garments' }, [
    { ...item, receiptNo: 'C001', sizes: [{ size: 'XL', quantity: '5', price: '1.01', amount: '' }] },
    { ...item, receiptNo: 'C002' },
  ]);
  const imported = await importReceipt(new File([csv], 'counter.csv'));

  assert.equal(imported.type, 'counter');
  assert.equal(imported.details.to, 'CTG Garments');
  assert.deepEqual(imported.items.map(row => [row.sourceReceiptNo, row.receiptGroup]), [
    ['C001', '1'], ['C001', '1'], ['C002', '2'],
  ]);
  const groups = groupCounterRows(imported.items);
  assert.deepEqual(groups.map(({ description, cut, dr, size }) => [description, cut, dr, size]), [
    ['Polo', '0007', '0008', 'S'], ['Polo', '0007', '0008', 'S'],
  ]);
  assert.deepEqual(groups[0].sizes, [{ size: 'XL', quantity: '5', price: '1.01', amount: '5.05' }]);
  assert.equal(groups[1].sizes?.length ?? 0, 0);
});

test('Counter import keeps identical flat rows independent without an explicit group or receipt number', async () => {
  const imported = await importReceipt(new File([
    'Description,Size,C#,DR#,Quantity,Price,Receipt No.,Receipt Group\n',
    'Polo,S,0007,0008,2,1,,\n',
    'Polo,M,0007,0008,3,1,,\n',
    'Polo,L,0007,0008,4,1,0009,\n',
    'Polo,XL,0007,0008,5,1,0009,\n',
    'Jacket,L,0007,0008,2,1,0009,\n',
    'Smock,S,0007,0008,1,1,,12\n',
    ',M,,,1,1,,12',
  ], 'counter.csv'));
  const groups = groupCounterRows(imported.items);

  assert.deepEqual(groups.map(row => [row.description, ...counterSizeLines(row).map(line => line.size)]), [
    ['Polo', 'S'], ['Polo', 'M'], ['Polo', 'L', 'XL'], ['Jacket', 'L'], ['Smock', 'S', 'M'],
  ]);
  assert.equal(groups[2].sourceReceiptNo, '0009');
});

test('Counter import rejects a group that exceeds the seven printable sizes', () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({ description: 'Polo', receiptGroup: '1', size: String(index + 1) }));

  assert.throws(() => groupCounterRows(rows), /more than 7 sizes/);
});

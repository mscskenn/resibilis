import assert from 'node:assert/strict';
import test from 'node:test';
import { amountFor, groupDeliveryRows, makeCSV, money, parseDelimited, quantityTotal, totalFor } from '../src/v31/core.mjs';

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
  const { importReceipt } = await import('../src/v31/import.mjs');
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

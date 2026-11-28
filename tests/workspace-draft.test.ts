import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { prepareWorkspaceDraft, type WorkspaceDraft } from '../src/v31/draft.ts';

test('blank placeholder rows preserve a saved draft revision and API input', () => {
  const ids = new WeakMap<object, string>();
  const id = (row: object) => {
    const previous = ids.get(row);
    if (previous) return previous;
    const next = randomUUID();
    ids.set(row, next);
    return next;
  };
  const blank = { description: '', size: '', cut: '', dr: '', quantity: '', price: '', amount: '' };
  const row = { ...blank, description: 'T-shirt', size: 'M', cut: '007', dr: '009', quantity: '1', price: '10' };
  const draft: WorkspaceDraft = {
    details: { to: 'CTG Garments', from: 'Joel Moscosa', date: '2026-11-24', receivedBy: '' },
    items: [row],
  };
  const issued = prepareWorkspaceDraft('counter', draft, id);
  draft.items.unshift({ ...blank });
  const openedAgain = prepareWorkspaceDraft('counter', draft, id);
  assert.equal(openedAgain.revision, issued.revision);
  assert.deepEqual(openedAgain.draft, issued.draft);

  row.price = '11';
  assert.notEqual(prepareWorkspaceDraft('counter', draft, id).revision, issued.revision);
  row.price = '-1';
  const invalid = prepareWorkspaceDraft('counter', draft, id);
  assert.ok(invalid.error);
  assert.equal(invalid.errors.length, 1);
  assert.deepEqual(invalid.targets.get(invalid.error.field), { row: 1, field: 'price' });

  row.cut = '';
  row.dr = '';
  const multipleInvalid = prepareWorkspaceDraft('counter', draft, id);
  assert.equal(multipleInvalid.errors.length, 3);
  assert.deepEqual(multipleInvalid.errors.map(({ field }) => multipleInvalid.targets.get(field)), [
    { row: 1, field: 'cut' },
    { row: 1, field: 'dr' },
    { row: 1, field: 'price' },
  ]);
});

test('keeps Counter sizes with their item and ignores blank size placeholders', () => {
  const ids = new WeakMap<object, string>();
  const id = (row: object) => {
    const value = ids.get(row) ?? randomUUID();
    ids.set(row, value);
    return value;
  };
  const extra = { size: 'L', quantity: '3', price: '10.25', amount: '29.00' };
  const row = { description: 'T-shirt', cut: '007', dr: '009', size: 'M', quantity: '2', price: '10.25', amount: '', sizes: [extra] };
  const source = { details: { to: 'CTG Garments' as const, from: 'Joel Moscosa', date: '2026-11-24', receivedBy: '' }, items: [row] };
  const result = prepareWorkspaceDraft('counter', source, id);
  assert.equal(result.draft.type, 'counter');
  if (result.draft.type !== 'counter') throw new Error('Expected a Counter draft');
  assert.equal(result.draft.singleReceipt, true);
  assert.deepEqual(result.draft.items[0].sizes, [{ ...extra, id: id(extra) }]);
  row.sizes.push({ size: '', quantity: '', price: '', amount: '' });
  assert.equal(prepareWorkspaceDraft('counter', source, id).revision, result.revision);
  assert.deepEqual(result.targets.get(`counter-size-${id(extra)}-price`), { row: 0, field: 'price', size: 1 });
  const firstBlank = { ...row, size: '', quantity: '', price: '', amount: '' };
  const promoted = { ...row, ...extra, sizes: [] };
  assert.equal(
    prepareWorkspaceDraft('counter', { ...source, items: [firstBlank] }, id).revision,
    prepareWorkspaceDraft('counter', { ...source, items: [promoted] }, id).revision,
  );
});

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
  const row = { ...blank, description: 'T-shirt', cut: '007', quantity: '1', price: '10' };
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
  assert.deepEqual(invalid.targets.get(invalid.error.field), { row: 1, field: 'price' });
});

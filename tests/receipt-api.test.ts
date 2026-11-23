import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createDraft } from '../src/receipts.ts';
import { createReceiptApi } from '../src/server/receipt-api.ts';
import { provisionReceiptOwner } from '../src/server/issuance.ts';

test('protects issue, History, and original PDFs with the configured owner session', async () => {
  const db = await PGlite.create();
  try {
    for (const migration of ['001_receipt_issuance.sql', '002_owner_sessions.sql']) {
      await db.exec(await readFile(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'));
    }
    await provisionReceiptOwner(db, 'test-owner', { delivery: 31n, counter: 1n });
    await provisionReceiptOwner(db, 'other-owner', { delivery: 1n, counter: 1n });
    const origin = 'https://receipts.test';
    let nonce = '';
    const api = createReceiptApi(db, { origin, clientId: 'test-client', googleSubject: 'test-owner', secret: 'integration-test-secret-with-at-least-32-characters' },
      async (credential) => ({ sub: credential === 'valid-owner' ? 'test-owner' : 'other-owner', nonce }));
    const send = (path: string, method = 'GET', body?: object, cookie?: string, requestOrigin = origin) => api(new Request(`${origin}/api/${path}`, {
      method, headers: { Origin: requestOrigin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const key = randomUUID();
    const draft = createDraft('delivery');
    draft.details.company = 'CTG Garments';
    Object.assign(draft.stocks[0], { stock: '00042' });
    Object.assign(draft.stocks[0].sizes[0], { size: 'M', quantity: '10' });

    assert.equal((await send('receipts')).status, 401);
    assert.equal((await send('receipts', 'POST', { draft, issueKey: key })).status, 401);
    assert.equal((await send(`pdf/${randomUUID()}`)).status, 401);
    assert.equal((await send('challenge', 'POST', undefined, undefined, 'https://another.test')).status, 403);

    const challenge = await send('challenge', 'POST');
    assert.equal(challenge.status, 200);
    const challengeCookie = challenge.headers.get('Set-Cookie')!.split(';')[0];
    nonce = (await challenge.json()).nonce;
    assert.equal((await send('session', 'POST', { credential: 'valid-owner' })).status, 403);
    assert.equal((await send('session', 'POST', { credential: 'other-owner' }, challengeCookie)).status, 403);

    const signIn = await send('session', 'POST', { credential: 'valid-owner' }, challengeCookie);
    assert.equal(signIn.status, 200);
    const sessionHeader = signIn.headers.getSetCookie().find((cookie) => cookie.startsWith('__Host-resibilis_session='))!;
    assert.match(sessionHeader, /HttpOnly; Secure; SameSite=Lax/);
    const cookie = sessionHeader.split(';')[0];
    assert.equal((await send('session', 'POST', { credential: 'valid-owner' }, challengeCookie)).status, 403);
    assert.equal((await send('session', 'GET', undefined, cookie)).status, 200);
    assert.equal((await send('receipts', 'POST', { draft: { type: 'delivery' }, issueKey: key }, cookie)).status, 422);
    const issue = await send('receipts', 'POST', { draft, issueKey: key }, cookie);
    assert.equal(issue.status, 200);
    const item = await issue.json();
    assert.deepEqual(item.receiptNumbers, ['D031']);
    assert.deepEqual(await (await send('receipts', 'GET', undefined, cookie)).json(), [item]);

    const inline = await send(`pdf/${item.id}`, 'GET', undefined, cookie);
    const download = await send(`pdf/${item.id}?download=1`, 'GET', undefined, cookie);
    assert.match(inline.headers.get('Content-Disposition')!, /^inline;/);
    assert.match(download.headers.get('Content-Disposition')!, /^attachment;/);
    assert.match(inline.headers.get('Cache-Control')!, /no-store/);
    assert.deepEqual(await inline.bytes(), await download.bytes());

    assert.equal((await send('session', 'DELETE', undefined, cookie)).status, 204);
    assert.equal((await send(`pdf/${item.id}`, 'GET', undefined, cookie)).status, 401);
  } finally {
    await db.close();
  }
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createDraft } from '../src/receipts.ts';
import { createReceiptApi } from '../src/server/receipt-api.ts';
import { provisionReceiptOwner } from '../src/server/issuance.ts';
import { createWorkspaceInvite } from '../src/server/workspace-invites.ts';

test('admits only invited or provisioned accounts and isolates their receipts and PDFs', async () => {
  const db = await PGlite.create();
  try {
    for (const migration of ['001_receipt_issuance.sql', '002_owner_sessions.sql', '003_workspace_invites.sql']) {
      await db.exec(await readFile(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'));
    }
    const firstWorkspace = await provisionReceiptOwner(db, 'test-owner', { delivery: 31n, counter: 1n });
    const origin = 'https://receipts.test';
    let nonce = '';
    const api = createReceiptApi(db, { origin, clientId: 'test-client', secret: 'integration-test-secret-with-at-least-32-characters' },
      async (credential) => ({ sub: credential === 'valid-owner' ? 'test-owner' : credential, nonce,
        email: ['invited', 'unverified', 'replay'].includes(credential) ? 'member@example.com' : 'wrong@example.com',
        emailVerified: credential !== 'unverified' }));
    const send = (path: string, method = 'GET', body?: object, cookie?: string, requestOrigin = origin, workspaceId?: string) => api(new Request(`${origin}/api/${path}`, {
      method, headers: { Origin: requestOrigin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}),
        ...(workspaceId ? { 'X-ResiBilis-Workspace': workspaceId } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const key = randomUUID();
    const draft = createDraft('delivery');
    draft.details.company = 'CTG Garments';
    draft.details.date = '2026-11-20';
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
    assert.deepEqual(await (await send('session', 'GET', undefined, cookie)).json(), { authenticated: true, workspaceId: firstWorkspace });
    assert.equal((await send('receipts', 'POST', { draft: { type: 'delivery' }, issueKey: key }, cookie, origin, firstWorkspace)).status, 422);
    const issue = await send('receipts', 'POST', { draft, issueKey: key }, cookie, origin, firstWorkspace);
    assert.equal(issue.status, 200);
    const item = await issue.json();
    assert.deepEqual(item.receiptNumbers, ['D031']);
    assert.deepEqual(await (await send('receipts', 'GET', undefined, cookie, origin, firstWorkspace)).json(), [item]);

    const inline = await send(`pdf/${item.id}`, 'GET', undefined, cookie);
    const download = await send(`pdf/${item.id}?download=1`, 'GET', undefined, cookie);
    assert.match(inline.headers.get('Content-Disposition')!, /^inline;/);
    assert.match(download.headers.get('Content-Disposition')!, /^attachment;/);
    assert.match(inline.headers.get('Cache-Control')!, /no-store/);
    assert.deepEqual(await inline.bytes(), await download.bytes());

    const { token: expiredToken } = await createWorkspaceInvite(db, 'member@example.com');
    await db.exec("UPDATE workspace_invites SET expires_at = clock_timestamp() - interval '1 second'");
    const { token } = await createWorkspaceInvite(db, ' Member@Example.com ');
    const inviteChallenge = await send('challenge', 'POST');
    const inviteCookie = inviteChallenge.headers.get('Set-Cookie')!.split(';')[0];
    nonce = (await inviteChallenge.json()).nonce;
    assert.equal((await send('session', 'POST', { credential: 'invited' }, inviteCookie)).status, 403);
    assert.equal((await send('session', 'POST', { credential: 'invited', inviteToken: expiredToken }, inviteCookie)).status, 403);
    assert.equal((await send('session', 'POST', { credential: 'unverified', inviteToken: token }, inviteCookie)).status, 403);
    assert.equal((await send('session', 'POST', { credential: 'wrong-account', inviteToken: token }, inviteCookie)).status, 403);
    const invited = await send('session', 'POST', { credential: 'invited', inviteToken: token }, inviteCookie);
    assert.equal(invited.status, 200);
    const { workspaceId: invitedWorkspace } = await invited.json();
    assert.notEqual(invitedWorkspace, firstWorkspace);
    const memberCookie = invited.headers.getSetCookie().find((value) => value.startsWith('__Host-resibilis_session='))!.split(';')[0];
    assert.deepEqual(await (await send('receipts', 'GET', undefined, memberCookie, origin, invitedWorkspace)).json(), []);
    assert.equal((await send('receipts', 'GET', undefined, memberCookie, origin, firstWorkspace)).status, 401);
    assert.equal((await send('receipts', 'POST', { draft, issueKey: key }, memberCookie, origin, firstWorkspace)).status, 401);
    assert.equal((await send(`pdf/${item.id}`, 'GET', undefined, memberCookie)).status, 404);
    const memberIssue = await send('receipts', 'POST', { draft, issueKey: key }, memberCookie, origin, invitedWorkspace);
    assert.deepEqual((await memberIssue.json()).receiptNumbers, ['D001']);
    assert.deepEqual(await (await send('receipts', 'GET', undefined, cookie, origin, firstWorkspace)).json(), [item]);
    assert.equal((await send('session', 'DELETE', undefined, memberCookie, origin, firstWorkspace)).status, 401);
    assert.deepEqual(await (await send('session', 'GET', undefined, memberCookie)).json(), { authenticated: true, workspaceId: invitedWorkspace });

    const nextChallenge = await send('challenge', 'POST');
    const nextCookie = nextChallenge.headers.get('Set-Cookie')!.split(';')[0];
    nonce = (await nextChallenge.json()).nonce;
    assert.equal((await send('session', 'POST', { credential: 'replay', inviteToken: token }, nextCookie)).status, 403);
    assert.deepEqual(await (await send('session', 'POST', { credential: 'invited' }, nextCookie)).json(), { authenticated: true, workspaceId: invitedWorkspace });

    const counter = createDraft('counter');
    counter.details.company = 'CTG Garments';
    counter.details.date = '2026-11-21';
    const sizes = [{ id: randomUUID(), size: 'L', quantity: '2', price: '-1', amount: '' }];
    Object.assign(counter.items[0], { description: 'Polo', size: 'M', sizes });
    const issueCounter = () => send('receipts', 'POST', { draft: counter, issueKey: randomUUID() }, cookie, origin, firstWorkspace);
    const invalidSize = await issueCounter();
    assert.equal(invalidSize.status, 422);
    assert.equal((await invalidSize.json()).field, `counter-size-${sizes[0].id}-price`);
    sizes[0].price = '1';
    sizes.push({ ...sizes[0] });
    assert.equal((await issueCounter()).status, 422);
    sizes.pop();
    sizes.push(...Array.from({ length: 6 }, () => ({ id: randomUUID(), size: 'M', quantity: '1', price: '1', amount: '' })));
    assert.equal((await issueCounter()).status, 422);
    sizes.pop();
    const issuedCounter = await issueCounter();
    assert.equal(issuedCounter.status, 200);
    const counterItem = await issuedCounter.json();
    assert.deepEqual(counterItem.receiptNumbers, ['C001']);

    const history = (query: string) => send('receipts?page=1&' + query, 'GET', undefined, cookie, origin, firstWorkspace);
    assert.deepEqual(await (await history('type=counter')).json(), { entries: [counterItem], next: null });
    assert.deepEqual(await (await history('date=2026-11-20')).json(), { entries: [item], next: null });
    assert.deepEqual(await (await history('type=delivery&date=2026-11-20')).json(), { entries: [item], next: null });
    assert.deepEqual(await (await history('type=counter&date=2026-11-20')).json(), { entries: [], next: null });
    assert.equal((await history('date=2026-02-30')).status, 400);
    assert.equal((await history('type=unknown')).status, 400);

    assert.equal((await send('session', 'DELETE', undefined, cookie, origin, firstWorkspace)).status, 204);
    assert.equal((await send(`pdf/${item.id}`, 'GET', undefined, cookie)).status, 401);
  } finally {
    await db.close();
  }
});

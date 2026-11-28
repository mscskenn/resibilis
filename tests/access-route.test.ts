import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRoute, resolveAccessScreen, routePath } from '../src/access-route.ts';

test('parseRoute resolves public landing, auth, and preview URLs', () => {
  assert.equal(parseRoute('/'), 'landing');
  assert.equal(parseRoute('/sign-in'), 'sign-in');
  assert.equal(parseRoute('/sign-in/'), 'sign-in');
  assert.equal(parseRoute('/signed-out'), 'signed-out');
  assert.equal(parseRoute('/welcome'), 'welcome');
  assert.equal(parseRoute('/', '?preview=landing'), 'welcome');
  assert.equal(parseRoute('/unknown/path'), 'landing');
});

test('routePath maps each route to its canonical SPA pathname', () => {
  assert.equal(routePath('landing'), '/');
  assert.equal(routePath('sign-in'), '/sign-in');
  assert.equal(routePath('signed-out'), '/signed-out');
  assert.equal(routePath('welcome'), '/welcome');
});

test('resolveAccessScreen routes signed-out visitors to landing, sign-in, or signed-out', () => {
  assert.equal(resolveAccessScreen({ status: 'locked', route: 'landing', hasInvite: false }), 'landing');
  assert.equal(resolveAccessScreen({ status: 'locked', route: 'sign-in', hasInvite: false }), 'sign-in');
  assert.equal(resolveAccessScreen({ status: 'locked', route: 'signed-out', hasInvite: false }), 'signed-out');
  assert.equal(resolveAccessScreen({ status: 'locked', route: 'welcome', hasInvite: false }), 'landing');
});

test('resolveAccessScreen keeps signed-in users in workspace except on explicit /welcome preview', () => {
  assert.equal(resolveAccessScreen({ status: 'ready', route: 'landing', hasInvite: false }), 'workspace');
  assert.equal(resolveAccessScreen({ status: 'ready', route: 'sign-in', hasInvite: false }), 'workspace');
  assert.equal(resolveAccessScreen({ status: 'ready', route: 'signed-out', hasInvite: false }), 'workspace');
  assert.equal(resolveAccessScreen({ status: 'ready', route: 'welcome', hasInvite: false }), 'landing');
});

test('resolveAccessScreen handles invitation links, session expiry, explicit sign-out, and failures', () => {
  assert.equal(resolveAccessScreen({ status: 'locked', route: 'landing', hasInvite: true }), 'sign-in');
  assert.equal(resolveAccessScreen({ status: 'signed-out', route: 'signed-out', hasInvite: true }), 'sign-in');
  assert.equal(resolveAccessScreen({ status: 'expired', route: 'landing', hasInvite: false }), 'sign-in');
  assert.equal(resolveAccessScreen({ status: 'signed-out', route: 'signed-out', hasInvite: false }), 'signed-out');
  assert.equal(resolveAccessScreen({ status: 'signed-out', route: 'landing', hasInvite: false }), 'landing');
  assert.equal(resolveAccessScreen({ status: 'signed-out', route: 'sign-in', hasInvite: false }), 'sign-in');
  assert.equal(resolveAccessScreen({ status: 'checking', route: 'landing', hasInvite: false }), 'checking');
  assert.equal(resolveAccessScreen({ status: 'failed', route: 'landing', hasInvite: false }), 'failed');
  assert.equal(resolveAccessScreen({ status: 'failed', route: 'welcome', hasInvite: false }), 'landing');
});

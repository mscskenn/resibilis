import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Duplex } from 'node:stream';
import { test } from 'node:test';
import { createServer, type ViteDevServer } from 'vite';
import { createDraft } from '../src/receipts.ts';
import { workspaceHeader } from '../src/workspace-access.ts';

const origin = 'http://127.0.0.1:5173';

// Use Node's HTTP parser and Vite's actual middleware in network-restricted test runners.
async function send(server: ViteDevServer, path: string, init: RequestInit = {}, addresses: { remote?: string; local?: string } = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('Host')) headers.set('Host', new URL(origin).host);
  headers.set('Connection', 'close');
  const body = typeof init.body === 'string' ? init.body : '';
  if (body) headers.set('Content-Length', String(Buffer.byteLength(body)));
  const requestText = `${init.method ?? 'GET'} ${path} HTTP/1.1\r\n${[...headers].map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n${body}`;
  const chunks: Buffer[] = [];
  let sent = false;
  const socket = Object.assign(new Duplex({
    read() {
      if (sent) return;
      sent = true;
      this.push(requestText);
    },
    write(chunk, _encoding, callback) { chunks.push(chunk); callback(); },
  }), {
    remoteAddress: addresses.remote ?? '127.0.0.1', localAddress: addresses.local ?? '127.0.0.1', localPort: 5173,
    setTimeout() { return this; }, destroySoon() { this.end(); },
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('finish', resolve);
    socket.once('error', reject);
    server.httpServer!.emit('connection', socket);
  });
  socket.destroy();
  const raw = Buffer.concat(chunks);
  const headerEnd = raw.indexOf('\r\n\r\n');
  const [statusLine, ...lines] = raw.subarray(0, headerEnd).toString().split('\r\n');
  const responseHeaders = new Headers();
  for (const line of lines) {
    const separator = line.indexOf(':');
    responseHeaders.append(line.slice(0, separator), line.slice(separator + 1));
  }
  return new Response(Uint8Array.from(raw.subarray(headerEnd + 4)), { status: Number(statusLine.split(' ')[1]), headers: responseHeaders });
}

test('the loopback Vite app issues receipts into its own empty workspace', async () => {
  const server = await createServer({ server: { ws: false } });
  try {
    const session = await send(server, '/api/session');
    assert.match(session.headers.get('Content-Type') ?? '', /application\/json/);
    const { authenticated, workspaceId, senderName } = await session.json();
    assert.equal(authenticated, true);
    assert.equal(senderName, 'Sample Sender');
    const headers = { [workspaceHeader]: workspaceId };
    const endpoint = '/api/receipts';
    assert.deepEqual(await (await send(server, endpoint, { headers })).json(), []);

    const draft = createDraft('delivery');
    draft.details.company = 'CTG Garments';
    Object.assign(draft.stocks[0], { stock: '00042', c: '00123', dr: '00456' });
    Object.assign(draft.stocks[0].sizes[0], { size: 'M', quantity: '10', sacks: '2' });
    const issue = {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft, issueKey: randomUUID() }),
    };
    assert.equal((await send(server, endpoint, issue)).status, 403);
    assert.equal((await send(server, endpoint, { ...issue, headers: { ...issue.headers, Origin: 'http://localhost:3030' } })).status, 403);

    const issued = await send(server, endpoint, { ...issue, headers: { ...issue.headers, Origin: origin } });
    assert.equal(issued.status, 200);
    const entry = await issued.json();
    assert.deepEqual(entry.receiptNumbers, ['D001']);
    assert.deepEqual(await (await send(server, endpoint, { headers })).json(), [entry]);
    const pdf = await send(server, `/api/pdf/${entry.id}?download=1`, { headers });
    assert.equal(pdf.headers.get('Content-Type'), 'application/pdf');
    assert.match(pdf.headers.get('Content-Disposition') ?? '', /^attachment;/);
    assert.equal(Buffer.from(await pdf.bytes()).subarray(0, 5).toString(), '%PDF-');
  } finally {
    await server.close();
  }
});

test('the local receipt API rejects a forged Host, remote connections, and cross-origin reads', async () => {
  const server = await createServer({ server: { ws: false } });
  try {
    assert.equal((await send(server, '/api/session', { headers: { Host: 'example.test:5173' } })).status, 403);
    assert.equal((await send(server, '/api/session', { headers: { Host: '127.0.0.1:3421' } })).status, 403);
    assert.equal((await send(server, '/api/session', {}, { remote: '192.0.2.7' })).status, 403);
    assert.equal((await send(server, '/api/session', {}, { local: '192.0.2.7' })).status, 403);
    const crossOrigin = await send(server, '/api/session', { headers: { Origin: 'http://127.0.0.1:3030' } });
    assert.equal(crossOrigin.status, 403);
  } finally {
    await server.close();
  }
});

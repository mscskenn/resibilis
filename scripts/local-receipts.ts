import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { TLSSocket } from 'node:tls';
import type { Plugin } from 'vite';
import { provisionReceiptOwner, type ReceiptDatabase } from '../src/server/issuance.ts';
import { createReceiptApi } from '../src/server/receipt-api.ts';

type LocalDatabase = ReceiptDatabase & { exec(sql: string): Promise<unknown>; close(): Promise<void> };

async function createLocalWorkspace() {
  // PGlite's declarations reference WASM toolchain types that this adapter doesn't use.
  const moduleName: string = '@electric-sql/pglite';
  const { PGlite } = await import(moduleName) as { PGlite: { create(): Promise<LocalDatabase> } };
  const database = await PGlite.create();
  try {
    for (const name of ['001_receipt_issuance.sql', '002_owner_sessions.sql', '003_workspace_invites.sql', '004_session_sender.sql']) {
      await database.exec(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
    }
    const workspaceId = await provisionReceiptOwner(database, 'local-vite-owner', { delivery: 1n, counter: 1n });
    const token = randomBytes(32).toString('base64url');
    await database.query(`INSERT INTO owner_sessions (token_hash, challenge_hash, owner_id, expires_at, sender_name)
      VALUES ($1, $2, $3, 'infinity', 'Sample Sender')`, [createHash('sha256').update(token).digest('hex'), randomBytes(32).toString('hex'), workspaceId]);
    return { database, token, secret: randomBytes(32).toString('base64url') };
  } catch (error) {
    await database.close();
    throw error;
  }
}

function isLoopback(address: string | undefined) {
  return address !== undefined && /^(?:127\.|::1$|::ffff:127\.)/i.test(address);
}

function loopbackOrigin(request: IncomingMessage) {
  const { remoteAddress, localAddress, localPort } = request.socket;
  const host = request.headers.host;
  if (!isLoopback(remoteAddress) || !isLoopback(localAddress)) return undefined;
  if (!host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return undefined;
  const secure = request.socket instanceof TLSSocket;
  const url = URL.parse(`${secure ? 'https' : 'http'}://${host}`);
  return url && Number(url.port || (secure ? 443 : 80)) === localPort ? url.origin : undefined;
}

function errorResponse(status: number, message: string) {
  return Response.json({ message }, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}

async function send(response: ServerResponse, result: Response) {
  const body = Buffer.from(await result.arrayBuffer());
  response.writeHead(result.status, { ...Object.fromEntries(result.headers), 'Content-Length': body.length, 'Cross-Origin-Resource-Policy': 'same-origin' });
  response.end(body);
}

export function localReceipts(): Plugin {
  let workspace: ReturnType<typeof createLocalWorkspace> | undefined;

  return {
    name: 'resibilis-local-receipts',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (incoming, outgoing, next) => {
        const path = incoming.url?.split('?', 1)[0];
        if (path !== '/api/session' && path !== '/api/receipts' && !path?.startsWith('/api/pdf/')) return next();

        const origin = loopbackOrigin(incoming);
        const requestOrigin = incoming.headers.origin;
        const method = incoming.method;
        if (!origin || ((method !== 'GET' || requestOrigin !== undefined) && requestOrigin !== origin)) {
          return send(outgoing, errorResponse(403, 'This request is not allowed.'));
        }
        if (method !== 'GET' && !(method === 'POST' && path === '/api/receipts')) {
          return send(outgoing, errorResponse(404, 'This page could not be found.'));
        }

        try {
          workspace ??= createLocalWorkspace().catch((error: unknown) => { workspace = undefined; throw error; });
          const { database, token, secret } = await workspace;
          const cookieName = origin.startsWith('https:') ? '__Host-resibilis_session' : 'resibilis_session';
          const headers = new Headers({ Cookie: `${cookieName}=${token}` });
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (name !== 'cookie' && typeof value === 'string') headers.set(name, value);
          }
          const requestInit: RequestInit & { duplex: 'half' } = {
            method, headers, duplex: 'half',
            // Node's Web Stream and DOM stream declarations differ despite sharing the runtime API.
            body: method === 'POST' ? Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array> : undefined,
          };
          const request = new Request(new URL(incoming.url!, origin), requestInit);
          const api = createReceiptApi(database, { origin, clientId: '', secret }, async () => {
            throw new Error('Google sign-in is unavailable in the local workspace.');
          });
          await send(outgoing, await api(request));
        } catch (error) {
          server.config.logger.error(`Could not serve the local receipt workspace: ${error instanceof Error ? error.message : String(error)}`);
          await send(outgoing, errorResponse(503, 'The local receipt workspace is unavailable.'));
        }
      });
    },
    async closeBundle() {
      const pending = workspace;
      workspace = undefined;
      const local = await pending?.catch(() => undefined);
      await local?.database.close();
    },
  };
}

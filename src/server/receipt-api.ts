import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { companies, maxCounterExtraSizes, maxReceiptBatch, validDate, type Draft } from '../receipts.ts';
import { getSavedPdf, IssuanceError, issueReceiptBatch, listReceiptHistory, type ReceiptDatabase } from './issuance.ts';
import { PdfLayoutError } from './receipt-pdf.ts';
import { workspaceHeader } from '../workspace-access.ts';
import { workspaceForIdentity } from './workspace-invites.ts';

export type OwnerConfig = { origin: string; clientId: string; secret: string };
export type VerifyGoogle = (credential: string) => Promise<{ sub: string; nonce?: string; email?: string; emailVerified?: boolean; name?: string }>;

const challengeSeconds = 5 * 60;
const sessionSeconds = 8 * 60 * 60;
const persistentSessionSeconds = 30 * 24 * 60 * 60;
const tokenFormat = /^[\w-]{43}$/;
const uuidFormat = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(value: unknown, status = 200, extra: HeadersInit = {}) {
  const headers = new Headers(privateHeaders);
  new Headers(extra).forEach((value, key) => headers.append(key, value));
  return Response.json(value, { status, headers });
}

function cookieValue(request: Request, name: string) {
  const prefix = `${name}=`;
  return request.headers.get('Cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length) ?? '';
}

function hash(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

function randomToken() {
  return randomBytes(32).toString('base64url');
}

function signChallenge(secret: string, body: string) {
  return createHmac('sha256', secret).update(body).digest('base64url');
}

function verifyChallenge(secret: string, cookie: string) {
  const [nonce, expires, signature, unexpected] = cookie.split('.');
  if (unexpected !== undefined || !tokenFormat.test(nonce) || !/^\d{10,11}$/.test(expires) || !tokenFormat.test(signature)) return undefined;
  const expected = signChallenge(secret, `${nonce}.${expires}`);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) || Number(expires) <= Math.floor(Date.now() / 1000)) return undefined;
  return nonce;
}

async function readJson(request: Request, limit: number) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new RequestError(415, 'Send a JSON request.');
  if (!request.body) throw new RequestError(400, 'Enter valid request data.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new RequestError(413, 'This request is too large.');
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as unknown;
  } catch {
    throw new RequestError(400, 'Enter valid request data.');
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTextFields(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => typeof value[field] === 'string' && value[field].length <= 2048);
}

function isRows(value: unknown, fields: string[], limit: number, check?: (row: Record<string, unknown>) => boolean): boolean {
  return Array.isArray(value) && value.length > 0 && value.length <= limit && value.every((row: unknown) => {
    return isObject(row) && typeof row.id === 'string' && uuidFormat.test(row.id) && isTextFields(row, fields) && (!check || check(row));
  }) && new Set(value.map((row) => row.id)).size === value.length;
}

function isDraft(value: unknown): value is Draft {
  if (!isObject(value)) return false;
  const details = value.details;
  if (!isObject(details) || !isTextFields(details, ['company', 'from', 'date', 'receivedBy'])) return false;
  if (details.company !== '' && !companies.some((company) => company === details.company)) return false;
  if (value.type === 'delivery') {
    return isRows(value.stocks, ['stock', 'c', 'dr'], maxReceiptBatch, (stock) => isRows(stock.sizes, ['size', 'quantity', 'sacks', 'unfinished'], 7));
  }
  return value.type === 'counter' && (value.singleReceipt === undefined || value.singleReceipt === true)
    && isRows(value.items, ['description', 'size', 'c', 'dr', 'quantity', 'price', 'amount'], maxReceiptBatch,
    ({ sizes }) => sizes === undefined || (Array.isArray(sizes) && sizes.length === 0)
      || isRows(sizes, ['size', 'quantity', 'price', 'amount'], maxCounterExtraSizes));
}

export function createReceiptApi(database: ReceiptDatabase, config: OwnerConfig, verifyGoogle: VerifyGoogle) {
  const secure = config.origin.startsWith('https://');
  const sessionName = secure ? '__Host-resibilis_session' : 'resibilis_session';
  const challengeName = secure ? '__Host-resibilis_challenge' : 'resibilis_challenge';

  function cookie(name: string, value: string, age?: number) {
    return `${name}=${value}; Path=/; HttpOnly${secure ? '; Secure' : ''}; SameSite=Lax${age === undefined ? '' : `; Max-Age=${age}`}`;
  }

  async function sessionForRequest(request: Request) {
    const token = cookieValue(request, sessionName);
    if (!tokenFormat.test(token)) return undefined;
    const { rows: [session] } = await database.query<{ workspaceId: string; senderName: string | null }>(`SELECT owner_id AS "workspaceId", sender_name AS "senderName" FROM owner_sessions
      WHERE token_hash = $1 AND expires_at > clock_timestamp() AND revoked_at IS NULL`, [hash(token)]);
    return session;
  }

  async function signIn(request: Request) {
    const nonce = verifyChallenge(config.secret, cookieValue(request, challengeName));
    if (!nonce) throw new RequestError(403, 'Sign-in didn’t finish. Try again.');
    const data = await readJson(request, 16_384);
    if (!isObject(data) || typeof data.credential !== 'string' || !data.credential
      || (data.staySignedIn !== undefined && typeof data.staySignedIn !== 'boolean')
      || (data.rememberAccount !== undefined && typeof data.rememberAccount !== 'boolean')) {
      throw new RequestError(400, 'Sign-in didn’t finish. Try again.');
    }
    const identity = await verifyGoogle(data.credential).catch(() => undefined);
    if (!identity?.sub || identity.nonce !== nonce) throw new RequestError(403, 'Sign-in didn’t finish. Try again.');
    const name = identity.name?.trim();
    const senderName = name && name.length <= 2048 ? name : undefined;
    const email = data.rememberAccount && identity.emailVerified === true ? identity.email?.trim() : undefined;
    const rememberedEmail = email && email.length <= 254 ? email : undefined;
    const lifetime = data.staySignedIn ? persistentSessionSeconds : sessionSeconds;
    const token = randomToken();
    const workspaceId = await database.transaction(async (connection) => {
      const owner = await workspaceForIdentity(connection, identity, data.inviteToken);
      if (!owner) throw new RequestError(403, data.inviteToken === undefined
        ? 'Verify your Google account email before signing in.'
        : 'This invitation could not be used. Sign in with the invited Google email or ask for a new link.');
      const { rows: [session] } = await connection.query(`INSERT INTO owner_sessions (token_hash, challenge_hash, owner_id, expires_at, sender_name)
        VALUES ($1, $2, $3, clock_timestamp() + make_interval(secs => $4), $5)
        ON CONFLICT (challenge_hash) DO NOTHING RETURNING owner_id`, [hash(token), hash(nonce), owner, lifetime, senderName ?? null]);
      if (!session) throw new RequestError(403, 'Sign-in didn’t finish. Try again.');
      return owner;
    });
    const headers = new Headers();
    headers.append('Set-Cookie', cookie(sessionName, token, data.staySignedIn ? lifetime : undefined));
    headers.append('Set-Cookie', cookie(challengeName, '', 0));
    return json({ authenticated: true, workspaceId, senderName, rememberedEmail }, 200, headers);
  }

  async function route(request: Request) {
    const url = new URL(request.url);
    const endpoint = url.pathname === '/api' ? url.searchParams.get('endpoint') : null;
    const path = endpoint ? `/api/${endpoint}` : url.pathname;
    const method = request.method;
    if (method !== 'GET' && request.headers.get('Origin') !== config.origin) throw new RequestError(403, 'This request is not allowed.');

    if (path === '/api/challenge' && method === 'POST') {
      const nonce = randomToken();
      const signed = `${nonce}.${Math.floor(Date.now() / 1000) + challengeSeconds}`;
      return json({ nonce, clientId: config.clientId }, 200, { 'Set-Cookie': cookie(challengeName, `${signed}.${signChallenge(config.secret, signed)}`, challengeSeconds) });
    }
    if (path === '/api/session' && method === 'POST') return signIn(request);
    if (path === '/api/session' && method === 'DELETE') {
      const owner = (await sessionForRequest(request))?.workspaceId;
      if (owner && request.headers.get(workspaceHeader) !== owner) throw new RequestError(401, 'Your workspace session changed. Sign in to continue.');
      const token = cookieValue(request, sessionName);
      if (owner) await database.query('UPDATE owner_sessions SET revoked_at = clock_timestamp() WHERE token_hash = $1 AND owner_id = $2 AND revoked_at IS NULL', [hash(token), owner]);
      return new Response(null, { status: 204, headers: { ...privateHeaders, 'Set-Cookie': cookie(sessionName, '', 0) } });
    }

    const session = await sessionForRequest(request);
    if (path === '/api/session' && method === 'GET') {
      return json(session ? { authenticated: true, workspaceId: session.workspaceId, senderName: session.senderName ?? undefined } : { authenticated: false });
    }
    const owner = session?.workspaceId;
    if (!owner) throw new RequestError(401, 'Your session expired. Sign in to continue.');
    const expectedWorkspace = request.headers.get(workspaceHeader);
    if ((path === '/api/receipts' || expectedWorkspace !== null) && expectedWorkspace !== owner) {
      throw new RequestError(401, 'Your workspace session changed. Sign in to continue.');
    }
    if (path === '/api/receipts' && method === 'GET') {
      const date = url.searchParams.get('date') ?? undefined;
      const type = url.searchParams.get('type') ?? undefined;
      if (date !== undefined && !validDate(date)) throw new RequestError(400, 'Choose a valid receipt date.');
      if (type !== undefined && type !== 'delivery' && type !== 'counter') throw new RequestError(400, 'Choose a valid receipt type.');
      if (!url.searchParams.has('page')) return json(await listReceiptHistory(database, owner, { date, type }));
      const after = url.searchParams.get('after');
      if (after !== null && !uuidFormat.test(after)) throw new RequestError(400, 'Invalid History page.');
      const pageSize = 24;
      const rows = await listReceiptHistory(database, owner, { limit: pageSize + 1, after, date, type });
      const entries = rows.slice(0, pageSize);
      return json({ entries, next: rows.length > pageSize ? entries.at(-1)?.id : null });
    }
    if (path === '/api/receipts' && method === 'POST') {
      const data = await readJson(request, 2 * 1024 * 1024);
      if (!isObject(data) || typeof data.issueKey !== 'string' || !isDraft(data.draft)) throw new RequestError(422, 'Check the receipt details and items.');
      return json(await issueReceiptBatch(database, owner, data.draft, data.issueKey));
    }
    if (path.startsWith('/api/pdf/') && method === 'GET') {
      const file = await getSavedPdf(database, owner, path.slice('/api/pdf/'.length));
      if (!file) throw new RequestError(404, 'Couldn’t open the PDF.');
      const mode = url.searchParams.get('download') === '1' ? 'attachment' : 'inline';
      return new Response(Uint8Array.from(file.bytes), { headers: {
        ...privateHeaders, 'Content-Type': 'application/pdf', 'Content-Disposition': `${mode}; filename="${file.filename}"`,
      } });
    }
    throw new RequestError(404, 'This page could not be found.');
  }

  return async (request: Request) => {
    try {
      return await route(request);
    } catch (error) {
      if (error instanceof RequestError) return json({ message: error.message }, error.status);
      if (error instanceof PdfLayoutError) return json({ message: error.message, field: error.field }, 422);
      if (error instanceof IssuanceError) {
        const status = { 'invalid-issue-key': 422, 'idempotency-conflict': 409, 'forbidden-owner': 403, 'series-unavailable': 503, 'integrity-failure': 503 }[error.code];
        return json({ message: error.message }, status);
      }
      const requestId = randomUUID();
      console.error('Receipt request failed', { requestId, category: error instanceof Error ? error.name : 'UnknownError' });
      return json({ message: 'The request didn’t finish. Try again.', requestId }, 503);
    }
  };
}

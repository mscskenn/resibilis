import { OAuth2Client } from 'google-auth-library';
import { Pool } from 'pg';
import { postgresReceipts } from '../src/server/postgres.ts';
import { createReceiptApi } from '../src/server/receipt-api.ts';

let handler: ReturnType<typeof createReceiptApi> | undefined;

function configure() {
  const { DATABASE_URL, RESIBILIS_ORIGIN, RESIBILIS_GOOGLE_CLIENT_ID, RESIBILIS_GOOGLE_SUBJECT, RESIBILIS_SESSION_SECRET } = process.env;
  if (!DATABASE_URL || !RESIBILIS_ORIGIN || !RESIBILIS_GOOGLE_CLIENT_ID || !RESIBILIS_GOOGLE_SUBJECT || (RESIBILIS_SESSION_SECRET?.length ?? 0) < 32) {
    return undefined;
  }
  const origin = URL.parse(RESIBILIS_ORIGIN);
  const local = origin?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname)
    && (!process.env.VERCEL || process.env.VERCEL_ENV === 'development');
  if (!origin || origin.origin !== RESIBILIS_ORIGIN || (!local && origin.protocol !== 'https:')) return undefined;

  const google = new OAuth2Client(RESIBILIS_GOOGLE_CLIENT_ID);
  const database = postgresReceipts(new Pool({ connectionString: DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 }));
  return createReceiptApi(database, {
    origin: RESIBILIS_ORIGIN, clientId: RESIBILIS_GOOGLE_CLIENT_ID,
    googleSubject: RESIBILIS_GOOGLE_SUBJECT, secret: RESIBILIS_SESSION_SECRET!,
  }, async (credential) => {
    const ticket = await google.verifyIdToken({ idToken: credential, audience: RESIBILIS_GOOGLE_CLIENT_ID });
    const identity = ticket.getPayload();
    if (!identity?.sub) throw new Error('Missing Google subject.');
    const nonce = 'nonce' in identity && typeof identity.nonce === 'string' ? identity.nonce : undefined;
    return { sub: identity.sub, nonce };
  });
}

export default {
  fetch(request: Request) {
    handler ??= configure();
    if (handler) return handler(request);
    return Response.json({ message: 'ResiBilis sign-in is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  },
};

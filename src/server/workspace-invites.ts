import { createHash, randomBytes } from 'node:crypto';
import { inviteTokenFormat } from '../workspace-access.ts';
import { initializeReceiptOwner, type ReceiptConnection } from './issuance.ts';

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function inviteDenied(check: 'token-format' | 'google-email-missing' | 'google-email-unverified' | 'invite-not-found' | 'invite-expired' | 'email-mismatch' | 'redeemed-by-other-account') {
  if (process.env.VERCEL_ENV === 'preview') console.warn(`Workspace invitation check failed: ${check}`);
  return undefined;
}

export async function createWorkspaceInvite(database: ReceiptConnection, recipient: string) {
  const email = recipient.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) throw new Error('Enter the recipient’s Google account email address.');
  const token = randomBytes(32).toString('base64url');
  const { rows: [invite] } = await database.query<{ expiresAt: string }>(`INSERT INTO workspace_invites (token_hash, email, expires_at)
    VALUES ($1, $2, clock_timestamp() + interval '7 days')
    RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt"`, [hash(token), email]);
  return { token, expiresAt: invite.expiresAt };
}

export async function workspaceForIdentity(connection: ReceiptConnection, identity: { sub: string; email?: string; emailVerified?: boolean }, inviteToken?: unknown) {
  const { rows: [workspace] } = await connection.query<{ id: string }>('SELECT id FROM receipt_owners WHERE google_subject = $1', [identity.sub]);
  if (inviteToken === undefined) {
    if (workspace) return workspace.id;
    if (!identity.email || identity.emailVerified !== true) return undefined;
    return initializeReceiptOwner(connection, identity.sub, { delivery: 1n, counter: 1n });
  }
  if (typeof inviteToken !== 'string' || !inviteTokenFormat.test(inviteToken)) return inviteDenied('token-format');
  if (!identity.email) return inviteDenied('google-email-missing');
  if (!identity.emailVerified) return inviteDenied('google-email-unverified');

  const tokenHash = hash(inviteToken);
  const email = identity.email.trim().toLowerCase();
  const { rows: [invite] } = await connection.query<{ redeemedOwnerId: string | null; emailMatches: boolean; active: boolean }>(`SELECT
    redeemed_owner_id AS "redeemedOwnerId", email = $2 AS "emailMatches", expires_at > clock_timestamp() AS active
    FROM workspace_invites WHERE token_hash = $1 FOR UPDATE`,
    [tokenHash, email]);
  if (!invite) {
    if (process.env.VERCEL_ENV === 'preview') {
      const { rows: [probe] } = await connection.query<{ database: string; role: string; schema: string; pending: boolean }>(`SELECT
        current_database() AS database, current_user AS role, current_schema() AS schema,
        EXISTS (SELECT 1 FROM workspace_invites WHERE email = $1 AND redeemed_owner_id IS NULL AND expires_at > clock_timestamp()) AS pending`, [email]);
      const host = URL.parse(process.env.DATABASE_URL ?? '')?.hostname.replace('-pooler.', '.');
      const fingerprint = hash(JSON.stringify([host, probe.database, probe.role, probe.schema])).slice(0, 12);
      console.warn(`Workspace invitation lookup: database=${fingerprint} pending=${probe.pending}`);
    }
    return inviteDenied('invite-not-found');
  }
  if (!invite.active) return inviteDenied('invite-expired');
  if (!invite.emailMatches) return inviteDenied('email-mismatch');
  if (invite.redeemedOwnerId) {
    const { rows: [claimed] } = await connection.query<{ id: string }>('SELECT id FROM receipt_owners WHERE google_subject = $1 AND id = $2', [identity.sub, invite.redeemedOwnerId]);
    return claimed?.id ?? inviteDenied('redeemed-by-other-account');
  }

  const ownerId = workspace?.id ?? await initializeReceiptOwner(connection, identity.sub, { delivery: 1n, counter: 1n });
  await connection.query('UPDATE workspace_invites SET redeemed_at = clock_timestamp(), redeemed_owner_id = $2 WHERE token_hash = $1', [tokenHash, ownerId]);
  return ownerId;
}

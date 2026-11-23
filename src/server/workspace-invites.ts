import { createHash, randomBytes } from 'node:crypto';
import { inviteTokenFormat } from '../workspace-access.ts';
import { initializeReceiptOwner, type ReceiptConnection } from './issuance.ts';

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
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
  if (inviteToken === undefined) return workspace?.id;
  if (typeof inviteToken !== 'string' || !inviteTokenFormat.test(inviteToken) || !identity.emailVerified || !identity.email) return undefined;

  const tokenHash = hash(inviteToken);
  const { rows: [invite] } = await connection.query<{ redeemedOwnerId: string | null }>(`SELECT redeemed_owner_id AS "redeemedOwnerId"
    FROM workspace_invites WHERE token_hash = $1 AND email = $2 AND expires_at > clock_timestamp() FOR UPDATE`,
    [tokenHash, identity.email.trim().toLowerCase()]);
  if (!invite) return undefined;
  if (invite.redeemedOwnerId) {
    const { rows: [claimed] } = await connection.query<{ id: string }>('SELECT id FROM receipt_owners WHERE google_subject = $1 AND id = $2', [identity.sub, invite.redeemedOwnerId]);
    return claimed?.id;
  }

  const ownerId = workspace?.id ?? await initializeReceiptOwner(connection, identity.sub, { delivery: 1n, counter: 1n });
  await connection.query('UPDATE workspace_invites SET redeemed_at = clock_timestamp(), redeemed_owner_id = $2 WHERE token_hash = $1', [tokenHash, ownerId]);
  return ownerId;
}

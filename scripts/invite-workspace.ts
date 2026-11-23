import { Pool } from 'pg';
import { postgresReceipts } from '../src/server/postgres.ts';
import { createWorkspaceInvite } from '../src/server/workspace-invites.ts';

const [recipient, originInput, extra] = process.argv.slice(2);
const origin = URL.parse(originInput ?? '');
const { DATABASE_URL } = process.env;
const canUseOrigin = origin?.protocol === 'https:' || (origin?.protocol === 'http:' && origin.hostname === 'localhost');
if (!recipient || extra || !DATABASE_URL || !origin || !canUseOrigin || origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
  console.error('Run npm run invite:workspace -- <Google email> <app origin> with DATABASE_URL set.');
  process.exitCode = 1;
} else {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const { token, expiresAt } = await createWorkspaceInvite(postgresReceipts(pool), recipient);
    console.log(`${origin.origin}/#invite=${token}`);
    console.log(`Expires ${expiresAt}. Share the link privately with the intended recipient.`);
  } finally {
    await pool.end();
  }
}

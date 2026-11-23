import { Pool } from 'pg';
import { provisionReceiptOwner } from '../src/server/issuance.ts';
import { postgresReceipts } from '../src/server/postgres.ts';

const [delivery, counter, extra] = process.argv.slice(2);
const { DATABASE_URL, RESIBILIS_GOOGLE_SUBJECT } = process.env;
if (!delivery || !counter || extra || !/^\d+$/.test(delivery) || !/^\d+$/.test(counter) || !DATABASE_URL || !RESIBILIS_GOOGLE_SUBJECT) {
  console.error('Run npm run setup:owner -- <next-delivery-number> <next-counter-number> with DATABASE_URL and RESIBILIS_GOOGLE_SUBJECT set.');
  process.exitCode = 1;
} else {
  const pool = new Pool({ connectionString: DATABASE_URL, max: 1, connectionTimeoutMillis: 5000 });
  try {
    await provisionReceiptOwner(postgresReceipts(pool), RESIBILIS_GOOGLE_SUBJECT, { delivery: BigInt(delivery), counter: BigInt(counter) });
    console.log('Owner and receipt series are ready. Existing counters were preserved.');
  } finally {
    await pool.end();
  }
}

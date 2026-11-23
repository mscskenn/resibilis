import type { Pool } from 'pg';
import type { ReceiptDatabase } from './issuance.ts';

export function postgresReceipts(pool: Pool): ReceiptDatabase {
  return {
    query: (sql, values) => pool.query(sql, values),
    async transaction(run) {
      const client = await pool.connect();
      let discard = false;
      try {
        await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
        await client.query("SET LOCAL statement_timeout = '10s'; SET LOCAL idle_in_transaction_session_timeout = '15s'");
        const result = await run({ query: (sql, values) => client.query(sql, values) });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch {
          discard = true;
        }
        throw error;
      } finally {
        client.release(discard);
      }
    },
  };
}

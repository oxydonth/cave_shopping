// The service's way into PostgreSQL: one transaction at a time on a small pool.
import pg from 'pg';

export type Query = <R>(sql: string, params?: unknown[]) => Promise<R[]>;

/** Runs `fn` in one transaction: all of it or nothing. */
export type Transaction = <T>(fn: (query: Query) => Promise<T>) => Promise<T>;

export interface Database {
  transaction: Transaction;
  /**
   * Holds one connection for all of `fn`'s transactions: after the first, none of
   * them can fail for want of a free one.
   */
  keep<T>(fn: (transaction: Transaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** What is not given here comes from the PG* variables. */
export function openDatabase(config: pg.PoolConfig): Database {
  const pool = new pg.Pool({
    max: 5,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 30_000,
    lock_timeout: 15_000,
    ...config,
  });
  // A lost connection fails the next call. Its message could quote data.
  pool.on('error', () => {});
  pool.on('connect', (client) => client.on('error', () => {}));
  async function keep<T>(fn: (transaction: Transaction) => Promise<T>): Promise<T> {
    // A pool with no room fails without a code: it too is "not reached".
    const client = await pool.connect().catch((error: Error & { code?: string }) => {
      error.code ??= '08006';
      throw error;
    });
    let broken = false;
    try {
      return await fn(async (inside) => {
        try {
          await client.query('begin');
          const result = await inside(
            async <R>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as R[],
          );
          await client.query('commit');
          return result;
        } catch (error) {
          await client.query('rollback').catch(() => {
            broken = true;
          });
          throw error;
        }
      });
    } finally {
      client.release(broken);
    }
  }
  return {
    keep,
    transaction: (fn) => keep((transaction) => transaction(fn)),
    close: () => pool.end(),
  };
}

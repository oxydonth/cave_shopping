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
  /**
   * Calls `heard` for each signal on `channel`, over a connection of its own, and
   * `lost` once if that connection ends. The result ends the listening.
   */
  listen(channel: string, heard: (payload: string) => void, lost: () => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

/**
 * How long an answer is waited for. A database that says nothing never ends a
 * statement itself, so this is longer than `statement_timeout`.
 */
export const QUERY_TIMEOUT = 35_000;

/**
 * A connection that only listens can go silent without ending: it is asked `every`
 * so often, and given up where no answer comes within `limit`.
 */
export const SIGN_OF_LIFE = { every: 25 * 1000, limit: 10 * 1000 };

/** What is not given here comes from the PG* variables. */
export function openDatabase(config: pg.PoolConfig, sign = SIGN_OF_LIFE): Database {
  const pool = new pg.Pool({
    max: 5,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 30_000,
    query_timeout: QUERY_TIMEOUT,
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
    async function ask(sql: string, params?: unknown[]) {
      try {
        return await client.query(sql, params);
      } catch (error) {
        // Without a code of its own the connection is gone or silent: it is
        // "not reached", and nothing more is sent on it.
        const failed = error as Error & { code?: string };
        if (failed.code === undefined) {
          failed.code = '08006';
          broken = true;
        }
        throw failed;
      }
    }
    try {
      return await fn(async (inside) => {
        try {
          await ask('begin');
          const result = await inside(
            async <R>(sql: string, params?: unknown[]) => (await ask(sql, params)).rows as R[],
          );
          await ask('commit');
          return result;
        } catch (error) {
          if (!broken) {
            await client.query('rollback').catch(() => {
              broken = true;
            });
          }
          throw error;
        }
      });
    } finally {
      client.release(broken);
    }
  }
  async function listen(channel: string, heard: (payload: string) => void, lost: () => void) {
    const client = new pg.Client({
      connectionTimeoutMillis: 5_000,
      query_timeout: QUERY_TIMEOUT,
      keepAlive: true,
      ...config,
    });
    let open = true;
    let beat: ReturnType<typeof setInterval> | undefined;
    const gone = () => {
      if (!open) return;
      open = false;
      clearInterval(beat);
      lost();
      client.end().catch(() => {});
    };
    client.on('error', gone);
    client.on('end', gone);
    client.on('notification', (message) => heard(message.payload ?? ''));
    try {
      await client.connect();
      await client.query(`listen ${channel}`);
    } catch (error) {
      open = false;
      client.end().catch(() => {});
      (error as { code?: string }).code ??= '08006';
      throw error;
    }
    let asking = false;
    const ask = () => {
      if (asking) return;
      asking = true;
      const late = setTimeout(gone, sign.limit);
      client
        .query('select 1')
        .then(() => (asking = false), gone)
        .finally(() => clearTimeout(late));
    };
    // It may have ended just now: then nothing would stop the asking.
    if (open) beat = setInterval(ask, sign.every);
    return async () => {
      open = false;
      clearInterval(beat);
      await client.end();
    };
  }
  return {
    keep,
    listen,
    transaction: (fn) => keep((transaction) => transaction(fn)),
    close: () => pool.end(),
  };
}

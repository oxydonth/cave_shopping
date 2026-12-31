// The service's way into a test database. On a server it is the real pool, logged
// in as the role; PGlite has one connection, so transactions wait for each other.
import pg from 'pg';
import { openDatabase, type Database, type Query } from '../app/database.ts';
import { onServer, type Db, type Role } from './db.ts';

export async function databaseFor(db: Db, role: Role): Promise<Database> {
  if (onServer) {
    const [found] = (await db.query<{ n: string }>('select current_database() as n')).rows;
    return openDatabase({ database: found!.n, user: role } satisfies pg.PoolConfig);
  }
  let last: Promise<unknown> = Promise.resolve();
  const transaction = <T>(fn: (query: Query) => Promise<T>): Promise<T> => {
    const turn = last.then(async () => {
      await db.become(role);
      try {
        await db.exec('begin');
        const result = await fn(
          async <R>(sql: string, params?: unknown[]) => (await db.query<R>(sql, params)).rows,
        );
        await db.exec('commit');
        return result;
      } finally {
        await db.exec('rollback');
        await db.become(null);
      }
    });
    last = turn.catch(() => {});
    return turn;
  };
  return {
    transaction,
    keep: (fn) => fn(transaction),
    // Not inside a transaction of another: it would be heard from its commit only.
    listen: (channel, heard) => {
      const turn = last.then(() => db.listen(channel, heard));
      last = turn.catch(() => {});
      return turn;
    },
    close: async () => {
      await last;
    },
  };
}

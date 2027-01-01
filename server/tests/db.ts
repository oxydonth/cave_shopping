// A database for one test: PGlite in this process, or, when PGHOST names a
// PostgreSQL server, a database of its own there. The tests see no difference;
// those that need two connections run on the server only.
import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { afterAll } from 'vitest';

export interface Db {
  readonly closed: boolean;
  query<R = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: R[]; affectedRows?: number }>;
  exec(sql: string): Promise<void>;
  listen(channel: string, heard: (payload: string) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
  /**
   * The statements that follow run as this role; null is the superuser again. On a
   * server that is a connection logged in as the role, kept and used again.
   */
  become(role: Role | null): Promise<void>;
  /** A copy of the database as it is now. */
  dump(): Promise<Image>;
  /** A second connection to the same database; on a server only. */
  again?: () => Promise<Db>;
}

export interface Image {
  open(): Promise<Db>;
}

export const onServer = Boolean(process.env.PGHOST);

export type Role = 'caveshop_owner' | 'caveshop_app' | 'caveshop_offers';

let told = false;

/** An empty database. The first one says where the tests run. */
export async function create(): Promise<Db> {
  if (!onServer && process.env.GITHUB_ACTIONS === 'true') {
    throw new Error('PGHOST is not set: on GitHub the database tests must run against the PostgreSQL server');
  }
  const db = onServer ? await serverDatabase() : lite(await PGlite.create());
  if (!told) {
    told = true;
    const [made] = (await db.query<{ v: string }>("select current_setting('server_version') as v")).rows;
    const where = onServer ? `the server at ${process.env.PGHOST}` : 'PGlite, in this process';
    console.log(`database tests on PostgreSQL ${made!.v}: ${where}`);
  }
  return db;
}

// PGlite -------------------------------------------------------------------------

const lite = (db: PGlite): Db => ({
  get closed() {
    return db.closed;
  },
  query: <R>(sql: string, params?: unknown[]) => db.query<R>(sql, params),
  exec: async (sql) => {
    await db.exec(sql);
  },
  listen: async (channel, heard) => {
    const stop = await db.listen(channel, heard);
    return async () => {
      await stop();
    };
  },
  close: () => db.close(),
  // One process, one session. PGlite does not take `reset` back to the superuser.
  become: async (role) => {
    await db.exec(`set session authorization ${role ?? 'postgres'}`);
  },
  dump: async () => {
    const data = await db.dumpDataDir('none');
    return { open: async () => lite(await PGlite.create({ loadDataDir: data })) };
  },
});

// A server ------------------------------------------------------------------------

// bigint as a number, as PGlite gives it.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

const made = new Set<string>();

async function connect(database?: string, user?: Role): Promise<pg.Client> {
  // Host, port, superuser and the first database come from the PG* variables. The
  // roles log in without a password: the server only listens inside the runner.
  const client = new pg.Client({
    ...(database ? { database } : {}),
    ...(user ? { user } : {}),
    connectionTimeoutMillis: 10_000,
  });
  // A dropped database ends its connections; that is no failure of a test.
  client.on('error', () => {});
  await client.connect();
  // A lock nobody releases ends as a readable error, not as a timeout of the job.
  await client.query("set lock_timeout = '15s'; set statement_timeout = '60s'");
  return client;
}

/** The server's message and place, never the values of a row (those are in `detail`). */
function readable(error: unknown, sql: string): unknown {
  if (!(error instanceof pg.DatabaseError)) return error;
  const places = error.where?.split('\n').filter((line) => line.startsWith('PL/pgSQL function'));
  const parts = [
    error.message,
    `code ${error.code}`,
    error.table && `table ${error.table}`,
    error.constraint && `constraint ${error.constraint}`,
    places?.join('; '),
    `statement: ${sql.trim().split('\n')[0]!.slice(0, 120)}`,
  ];
  return Object.assign(new Error(parts.filter(Boolean).join(' | ')), { code: error.code });
}

async function administer(sql: string): Promise<void> {
  const client = await connect();
  try {
    await client.query(sql);
  } catch (error) {
    throw readable(error, sql);
  } finally {
    await client.end();
  }
}

/** Holds a lock in the first database, so that test files do not set up roles at once. */
export async function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  if (!onServer) return fn();
  const client = await connect();
  try {
    await client.query('select pg_advisory_lock(1)');
    return await fn();
  } finally {
    await client.end();
  }
}

const newName = () => `caveshop_test_${randomBytes(8).toString('hex')}`;

/** A new database, empty or a copy of `template`. */
async function createDatabase(template?: string): Promise<string> {
  const name = newName();
  await administer(`create database ${name}${template ? ` template ${template}` : ''}`);
  made.add(name);
  // Who may do what with a database is not copied with it: as in the template.
  if (template) {
    await administer(`do $$ begin
      if not has_database_privilege('public', '${template}', 'temporary') then
        revoke temporary on database ${name} from public;
      end if;
    end $$`);
  }
  return name;
}

const serverDatabase = async (template?: string): Promise<Db> =>
  onDatabase(await createDatabase(template), true);

async function onDatabase(name: string, owned: boolean): Promise<Db> {
  let superuser = await connect(name);
  const roles = new Map<Role, pg.Client>();
  let client = superuser;
  let closed = false;
  const disconnect = async () => {
    for (const used of [superuser, ...roles.values()]) await used.end();
    roles.clear();
  };
  // Ends the further connections to this database.
  const others: (() => Promise<void>)[] = [];
  const run = async (sql: string, params?: unknown[]) => {
    try {
      return await client.query(sql, params);
    } catch (error) {
      throw readable(error, sql);
    }
  };
  return {
    get closed() {
      return closed;
    },
    query: async <R>(sql: string, params?: unknown[]) => {
      const result = await run(sql, params);
      return { rows: result.rows as R[], affectedRows: result.rowCount ?? 0 };
    },
    exec: async (sql) => {
      await run(sql);
    },
    listen: async (channel, heard) => {
      const listener = await connect(name, 'caveshop_app');
      listener.on('notification', (message) => heard(message.payload ?? ''));
      await listener.query(`listen ${channel}`);
      others.push(() => listener.end());
      return async () => {
        await listener.end();
      };
    },
    close: async () => {
      closed = true;
      await disconnect();
      for (const end of others) await end().catch(() => {});
      if (owned) await administer(`drop database if exists ${name} with (force)`);
    },
    dump: async () => {
      // A database is copied only while nobody is connected to it.
      await disconnect();
      const copy = await createDatabase(name);
      client = superuser = await connect(name);
      return { open: () => serverDatabase(copy) };
    },
    become: async (role) => {
      if (!role) {
        client = superuser;
        return;
      }
      let used = roles.get(role);
      if (!used) {
        used = await connect(name, role);
        roles.set(role, used);
      }
      client = used;
    },
    again: async () => {
      const other = await onDatabase(name, false);
      others.push(() => other.close());
      return other;
    },
  };
}

// Only a server keeps databases to drop; without one, this file also serves outside the test runner.
if (onServer)
  afterAll(async () => {
    for (const name of made) await administer(`drop database if exists ${name} with (force)`);
    made.clear();
  });

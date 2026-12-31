// The database of the tests: PGlite with the real roles and migrations. Kept small
// (query, exec, copy, close), so that a real PostgreSQL can stand behind it later.
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

export const sha256 = (value: string | Buffer): Buffer => createHash('sha256').update(value).digest();

export const migrationNames = (): string[] =>
  readdirSync(MIGRATIONS)
    .filter((name) => /^\d{12}_wp\d+_[a-z_]+\.sql$/.test(name))
    .sort();

const read = (name: string): string => readFileSync(new URL(name, MIGRATIONS), 'utf8');

/** Roles as superuser, then every migration as the owner, each in its own transaction. */
export async function migrate(db: PGlite): Promise<void> {
  await db.exec(read('roles.sql'));
  await db.exec('set session authorization caveshop_owner');
  for (const name of migrationNames()) {
    const sql = read(name);
    await db.exec(`begin; ${sql}; commit`);
    await db.query('insert into private.migrations (name, sha256) values ($1, $2)', [
      name,
      sha256(sql).toString('hex'),
    ]);
  }
  await db.exec('set session authorization postgres');
}

export type Image = Awaited<ReturnType<PGlite['dumpDataDir']>>;

export async function open(image?: Image): Promise<PGlite> {
  return PGlite.create(image ? { loadDataDir: image } : {});
}

export async function rows<R = Record<string, unknown>>(
  db: PGlite,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return (await db.query<R>(sql, params)).rows;
}

/** As the server's owner: the accounts program, the restore, the test's own look. */
export async function asOwner<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  await db.exec('set session authorization caveshop_owner');
  try {
    return await fn();
  } finally {
    await db.exec('set session authorization postgres');
  }
}

export interface Device {
  /** SHA-256 of the cookie's number; null sends none. */
  token: Buffer | null;
  network: Buffer | null;
}

/** One transaction of the service: connected as caveshop_app, with the two settings. */
export async function asService<T>(
  db: PGlite,
  device: Device | null,
  fn: () => Promise<T>,
  role: 'caveshop_app' | 'authenticated' | 'caveshop_offers' = 'caveshop_app',
): Promise<T> {
  await db.exec(`set session authorization ${role === 'caveshop_offers' ? role : 'caveshop_app'}`);
  try {
    await db.exec('begin');
    await db.query(
      "select set_config('caveshop.session', $1, true), set_config('caveshop.network', $2, true)",
      [device?.token?.toString('hex') ?? '', device?.network?.toString('hex') ?? ''],
    );
    if (role === 'authenticated') await db.exec('set local role authenticated');
    const result = await fn();
    await db.exec('commit');
    return result;
  } finally {
    await db.exec('rollback');
    await db.exec('set session authorization postgres');
  }
}

export const asUser = <T>(db: PGlite, device: Device | null, fn: () => Promise<T>): Promise<T> =>
  asService(db, device, fn, 'authenticated');

/** Stands for the scrypt result of an account's password; assembled, never written down. */
export const keyOf = (name: string): Buffer => sha256(['key', 'of', name].join(' '));
export const networkOf = (name: string): Buffer => sha256(['network', 'of', name].join(' '));
export const newToken = (): Buffer => sha256(randomBytes(32));

export interface SignIn {
  wait: number;
  result: 'ok' | 'wrong' | 'confirm' | 'other_phone' | null;
  device: Device;
}

/** The two calls of the service, each in its own transaction. */
export async function signIn(
  db: PGlite,
  name: string,
  { key = keyOf(name), network = networkOf(name), old = null as Buffer | null, confirm = true } = {},
): Promise<SignIn> {
  const token = newToken();
  const device = { token, network };
  const [start] = await asService(db, null, () =>
    rows<{ wait_s: number }>(db, 'select * from private.signin_start($1, $2)', [name, network]),
  );
  if (start!.wait_s) return { wait: start!.wait_s, result: null, device };
  const [finish] = await asService(db, null, () =>
    rows<{ r: SignIn['result'] }>(db, 'select private.signin_finish($1, $2, $3, $4, $5, $6) as r', [
      name,
      network,
      key,
      token,
      old,
      confirm,
    ]),
  );
  return { wait: 0, result: finish!.r, device };
}

export async function createHousehold(db: PGlite, names: string[]): Promise<string> {
  const [made] = await asOwner(db, () =>
    rows<{ h: string }>(db, 'select private.create_household($1, $2::bytea[], $3::bytea[]) as h', [
      names,
      names.map(() => randomBytes(16)),
      names.map((name) => sha256(keyOf(name))),
    ]),
  );
  return made!.h;
}

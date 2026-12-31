// privacy: sample-data
// The service on 127.0.0.1 over a test database, and requests as a phone sends them.
import { createHash, randomBytes } from 'node:crypto';
import { request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Database, Transaction } from '../app/database.ts';
import { scryptKey } from '../app/password.ts';
import { appServer, type LIMITS } from '../app/server.ts';
import { createService, type Options } from '../app/service.ts';
import type { Status } from '../app/status.ts';
import { databaseFor } from './app-database.ts';
import { asOwner } from './harness.ts';
import { prepare, world, type Prepared, type World } from './world.ts';

export const ORIGIN = 'https://app.example.test';
export const KEY = randomBytes(32);

/** Assembled, never written down. */
export const passwordOf = (name: string) => ['a', 'password', 'for', name].join(' ');

let prepared: Prepared;

/** The sample household, whose accounts get passwords that the service can check. */
export async function prepareServed(): Promise<void> {
  const first = await prepare();
  const db = await first.image.open();
  for (const name of ['person-a', 'person-b', 'person-c']) {
    const salt = randomBytes(16);
    const hash = createHash('sha256')
      .update(await scryptKey(passwordOf(name), salt))
      .digest();
    await asOwner(db, () => db.query('select private.reset_account($1, $2, $3)', [name, salt, hash]));
  }
  prepared = { ...first, image: await db.dump() };
  await db.close();
}

// The server and its phones ------------------------------------------------------

export interface Served {
  w: World;
  port: number;
  logs: string[];
  /** How often a password was hashed. */
  hashed: number;
  unsafe: number;
  status: Status;
  /** The service's own way into the database. */
  database: Database;
  /** As after a restart: nothing kept in memory, the same database. */
  restart(): Promise<void>;
  /** Ends the service and its connections; `restart` begins again. */
  stop(): Promise<void>;
}

/** Servers and databases still open; `closeServed` closes them. */
export const open: (() => Promise<void>)[] = [];
export async function closeServed(): Promise<void> {
  for (const close of open.splice(0).reverse()) await close();
}

export type Wrap = (database: Database) => Database;

/** A database whose every transaction goes through `around`, kept or not. */
export const wrapping =
  (around: (transaction: Transaction) => Transaction): Wrap =>
  (database) => ({
    close: () => database.close(),
    listen: (...args) => database.listen(...args),
    transaction: around(database.transaction),
    keep: (fn) => database.keep((transaction) => fn(around(transaction))),
  });

export async function serve(
  over: Partial<Options> = {},
  wrap: Wrap = (database) => database,
  limits?: typeof LIMITS,
): Promise<Served> {
  const w = await world(prepared);
  open.push(() => w.db.close());
  let running: (() => Promise<void>) | null = null;
  const served: Served = {
    w,
    port: 0,
    logs: [],
    hashed: 0,
    unsafe: 0,
    status: { full: false, notices: [] },
    stop: async () => {
      await running?.();
      running = null;
    },
    database: undefined as unknown as Database,
    restart: async () => {
      await served.stop();
      const database = wrap(await databaseFor(served.w.db, 'caveshop_app'));
      served.database = database;
      const service = createService({
        database,
        origin: ORIGIN,
        key: KEY,
        status: () => served.status,
        log: (line) => served.logs.push(line),
        unsafe: () => void served.unsafe++,
        derive: (password, salt) => {
          served.hashed++;
          return scryptKey(password, salt);
        },
        files: (_, response) => void response.writeHead(404).end('file'),
        ...over,
      });
      const server = appServer(service.handle, limits);
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      served.port = (server.address() as AddressInfo).port;
      running = async () => {
        await service.close();
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
        await database.close();
      };
    },
  };
  open.push(() => served.stop());
  await served.restart();
  return served;
}

export interface Phone {
  login: string;
  cookie: string | null;
}
export const phone = (login: string): Phone => ({ login, cookie: null });

export interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

export interface Sending {
  method?: string;
  body?: unknown;
  /** The body as it is, instead of `body` written as JSON. */
  raw?: string;
  headers?: Record<string, string | string[] | undefined>;
}

export function call(s: Served, from: Phone, path: string, sending: Sending = {}): Promise<Reply> {
  const method = sending.method ?? (sending.body === undefined && sending.raw === undefined ? 'GET' : 'POST');
  const headers: OutgoingHttpHeaders = {
    'tailscale-user-login': from.login,
    ...(method === 'POST'
      ? { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
      : {}),
    ...(from.cookie ? { cookie: `__Host-caveshop=${from.cookie}` } : {}),
    ...sending.headers,
  };
  for (const [name, value] of Object.entries(headers)) if (value === undefined) delete headers[name];
  return new Promise((resolve, reject) => {
    const sent = request({ host: '127.0.0.1', port: s.port, path, method, headers }, (response) => {
      let text = '';
      response.on('data', (chunk) => (text += chunk));
      response.on('end', () => {
        const set = response.headers['set-cookie']?.[0];
        if (set) from.cookie = /^__Host-caveshop=([^;]*)/.exec(set)![1] || null;
        resolve({
          status: response.statusCode!,
          headers: response.headers,
          body: text.startsWith('{') ? (JSON.parse(text) as Record<string, unknown>) : {},
        });
      });
    });
    sent.on('error', reject);
    sent.end(sending.raw ?? (sending.body === undefined ? undefined : JSON.stringify(sending.body)));
  });
}

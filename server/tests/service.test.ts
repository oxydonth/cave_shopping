// privacy: sample-data
// The service over HTTP, as a phone reaches it: what every request must bring,
// the cookie, sign-in, the routes, a full server, and what a failure says.
import { createHash, randomBytes } from 'node:crypto';
import { createServer, request, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createAccounts, resetAccount, unclaim } from '../accounts/accounts.ts';
import type { Database } from '../app/database.ts';
import { queued, scryptKey } from '../app/password.ts';
import { RULES, type Rules } from '../app/rules.ts';
import { createService, type Options } from '../app/service.ts';
import type { Status } from '../app/status.ts';
import { databaseFor } from './app-database.ts';
import { asOwner, rows } from './harness.ts';
import {
  breakFunction,
  contents,
  newId,
  personA,
  personB,
  prepare,
  sent,
  stamp,
  world,
  type Prepared,
  type World,
} from './world.ts';

const ORIGIN = 'https://app.example.test';
const KEY = randomBytes(32);

/** Assembled, never written down. */
const passwordOf = (name: string) => ['a', 'password', 'for', name].join(' ');

let prepared: Prepared;
beforeAll(async () => {
  const first = await prepare();
  // The sample's accounts get passwords that the service can check.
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
}, 60_000);

// The server and its phones ------------------------------------------------------

interface Served {
  w: World;
  port: number;
  logs: string[];
  /** How often a password was hashed. */
  hashed: number;
  unsafe: number;
  status: Status;
  /** As after a restart: nothing kept in memory, the same database. */
  restart(): Promise<void>;
}

const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

type Wrap = (database: Database) => Database;

async function serve(over: Partial<Options> = {}, wrap: Wrap = (database) => database): Promise<Served> {
  const w = await world(prepared);
  open.push(() => w.db.close());
  const served: Served = {
    w,
    port: 0,
    logs: [],
    hashed: 0,
    unsafe: 0,
    status: { full: false, notices: [] },
    restart: async () => {
      const database = wrap(await databaseFor(w.db, 'caveshop_app'));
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
      const server = createServer(service.handle);
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      served.port = (server.address() as AddressInfo).port;
      open.push(async () => {
        server.closeAllConnections();
        await new Promise((done) => server.close(done));
        await database.close();
      });
    },
  };
  await served.restart();
  return served;
}

interface Phone {
  login: string;
  cookie: string | null;
}
const phone = (login: string): Phone => ({ login, cookie: null });

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

interface Sending {
  method?: string;
  body?: unknown;
  /** The body as it is, instead of `body` written as JSON. */
  raw?: string;
  headers?: Record<string, string | string[] | undefined>;
}

function call(s: Served, from: Phone, path: string, sending: Sending = {}): Promise<Reply> {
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

const signIn = (s: Served, from: Phone, name: string, password = passwordOf(name), confirm = true) =>
  call(s, from, '/api/signin', { body: { name, password, ...(confirm ? { confirm } : {}) } });

/** A phone on which `name` has signed in. */
async function signedIn(s: Served, name = 'person-a', login = `login of ${name}`): Promise<Phone> {
  const made = phone(login);
  expect((await signIn(s, made, name)).body).toEqual({ result: 'ok' });
  return made;
}

const attempts = async (s: Served) =>
  (await rows<{ n: number }>(s.w.db, 'select count(*)::int as n from private.attempts'))[0]!.n;

const sessions = (s: Served) =>
  rows<{ token_hash: Uint8Array }>(s.w.db, 'select token_hash from private.sessions');

// What every request must bring ----------------------------------------------------

async function marks(s: Served): Promise<void> {
  const login = 'login of person-a';
  const body = { name: 'person-a', password: passwordOf('person-a'), confirm: true };
  const cases: [string, number, string, Sending][] = [
    ['no network account', 403, 'network', { body, headers: { 'tailscale-user-login': undefined } }],
    ['two network accounts', 403, 'network', { body, headers: { 'tailscale-user-login': [login, login] } }],
    ['an empty network account', 403, 'network', { body, headers: { 'tailscale-user-login': '' } }],
    ['no origin', 403, 'origin', { body, headers: { origin: undefined } }],
    ['two origins', 403, 'origin', { body, headers: { origin: [ORIGIN, ORIGIN] } }],
    ['a foreign origin', 403, 'origin', { body, headers: { origin: 'https://other.example.test' } }],
    ['the origin "null"', 403, 'origin', { body, headers: { origin: 'null' } }],
    ['another site', 403, 'origin', { body, headers: { 'sec-fetch-site': 'cross-site' } }],
    ['a form', 400, 'request', { body, headers: { 'content-type': 'text/plain' } }],
    ['no JSON', 400, 'request', { raw: '{"name":' }],
    ['a list', 400, 'request', { raw: '[]' }],
    ['a word', 400, 'request', { raw: '"person-a"' }],
    ['too large', 413, 'too_large', { raw: `{"a":"${'x'.repeat(2 * 1024 * 1024)}"}` }],
    ['two cookies', 400, 'request', { body, headers: { cookie: cookies(2) } }],
    ['a short cookie', 400, 'request', { body, headers: { cookie: '__Host-caveshop=abc' } }],
    ['preflight', 404, 'unknown', { method: 'OPTIONS' }],
    ['another method', 404, 'unknown', {}],
    ['no password', 400, 'request', { body: { name: 'person-a' } }],
    ['a long password', 400, 'request', { body: { ...body, password: 'x'.repeat(1001) } }],
    ['no name', 400, 'request', { body: { ...body, name: '  ' } }],
  ];
  const wrong: string[] = [];
  for (const [what, status, code, sending] of cases) {
    const reply = await call(s, phone(login), '/api/signin', sending);
    if (reply.status !== status || reply.body.error !== code || reply.headers['set-cookie']) {
      wrong.push(`${what}: ${reply.status} ${JSON.stringify(reply.body)}`);
    }
  }
  expect(wrong).toEqual([]);
  // None of them was counted as a try.
  expect(await attempts(s)).toBe(0);
  expect((await call(s, phone(login), '/api/nothing', { body })).status).toBe(404);
  // Without a session nothing but sign-in is answered.
  for (const path of ['/api/me', '/api/pull', '/api/push', '/api/wipe', '/api/password', '/api/signout']) {
    const reply = await call(s, phone(login), path, path === '/api/me' ? {} : { body: {} });
    expect([path, reply.status, reply.body]).toEqual([path, 401, { error: 'signed_out' }]);
  }
  expect((await call(s, phone(login), '/api/signin', { body })).body).toEqual({ result: 'ok' });
  // Files are not under these rules.
  expect((await call(s, phone(login), '/', { headers: { 'tailscale-user-login': undefined } })).status).toBe(
    404,
  );
}

const cookies = (n: number) =>
  Array.from({ length: n }, () => `__Host-caveshop=${randomBytes(32).toString('base64url')}`).join('; ');

async function strictAnswers(s: Served): Promise<void> {
  const from = phone('login of person-a');
  const reply = await signIn(s, from, 'person-a');
  expect(reply.headers['set-cookie']).toEqual([
    `__Host-caveshop=${from.cookie}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=15552000`,
  ]);
  expect(from.cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
  for (const found of [reply, await call(s, from, '/api/me'), await call(s, phone('x'), '/api/me')]) {
    expect(found.headers['cache-control']).toBe('no-store');
    expect(Object.keys(found.headers).filter((name) => name.startsWith('access-control'))).toEqual([]);
  }
  const out = await call(s, from, '/api/signout', { body: {} });
  expect(out.headers['set-cookie']).toEqual([
    '__Host-caveshop=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
  ]);
}

// Sign-in ------------------------------------------------------------------------

async function confirmsThePhone(s: Served): Promise<void> {
  const from = phone('login of person-a');
  const asked = await signIn(s, from, 'person-a', passwordOf('person-a'), false);
  expect(asked.body).toEqual({ result: 'confirmPhone' });
  expect(from.cookie).toBeNull();
  const before = (await sessions(s)).length;
  expect((await signIn(s, from, 'person-a')).body).toEqual({ result: 'ok' });
  expect((await sessions(s)).length).toBe(before + 1);
  expect((await call(s, from, '/api/me')).body).toEqual({ name: 'person-a', personId: personA, notices: [] });
  // The database has no number that would open anything.
  const number = Buffer.from(from.cookie!, 'base64url');
  const kept = (await sessions(s)).map((row) => Buffer.from(row.token_hash).toString('hex'));
  expect(kept).not.toContain(number.toString('hex'));
  expect(kept).toContain(createHash('sha256').update(number).digest('hex'));
  // The number sent along with a new sign-in ends.
  const old = { ...from };
  expect((await signIn(s, from, 'person-a')).body).toEqual({ result: 'ok' });
  expect((await call(s, old, '/api/me')).status).toBe(401);
  expect((await call(s, from, '/api/me')).status).toBe(200);
  // Another network account with this session is nobody.
  expect((await call(s, { ...from, login: 'login of person-b' }, '/api/me')).status).toBe(401);
}

async function oneAccountPerPhone(s: Served): Promise<void> {
  await signedIn(s, 'person-a');
  const other = phone('login of person-a');
  expect((await signIn(s, other, 'person-b', 'not the right one')).body).toEqual({ result: 'wrong' });
  expect((await signIn(s, other, 'person-b')).body).toEqual({ result: 'otherPhone' });
  expect(other.cookie).toBeNull();
}

async function pausesAtEveryDoor(s: Served): Promise<void> {
  const from = await signedIn(s);
  for (let i = 0; i < 5; i++) {
    expect((await signIn(s, phone(from.login), 'person-a', 'not the right one')).body).toEqual({
      result: 'wrong',
    });
  }
  const paused = { result: 'wait', waitSeconds: expect.any(Number) };
  const password = passwordOf('person-a');
  for (const restarted of [false, true]) {
    if (restarted) await s.restart();
    expect((await signIn(s, phone(from.login), 'person-a')).body).toEqual(paused);
    expect(
      (await call(s, from, '/api/password', { body: { current: password, next: passwordOf('new') } })).body,
    ).toEqual(paused);
    expect((await call(s, from, '/api/wipe', { body: { password } })).body).toEqual(paused);
    expect(
      (await call(s, from, '/api/settle-wipe', { body: { password, wipes: [], keepDeleted: true } })).body,
    ).toEqual(paused);
  }
  // Nothing was deleted, and whoever guesses another's name pauses only that phone.
  expect((await contents(s.w.db, s.w.home)).pots).not.toEqual([]);
  for (let i = 0; i < 6; i++) await signIn(s, phone(from.login), 'person-b', 'not the right one');
  await signedIn(s, 'person-b');
}

async function twelveAtOnce(s: Served): Promise<void> {
  const replies = await Promise.all(
    Array.from({ length: 12 }, () => signIn(s, phone('login of person-a'), 'person-a', 'a wrong guess')),
  );
  const results = replies.map((r) => r.body.result);
  expect(results.filter((r) => r === 'wrong')).toHaveLength(5);
  expect(results.filter((r) => r === 'wait')).toHaveLength(7);
  expect(s.hashed).toBe(5);
}

async function unknownNamesCostTheSame(s: Served): Promise<void> {
  expect((await signIn(s, phone('login of nobody'), 'nobody')).body).toEqual({ result: 'wrong' });
  expect(s.hashed).toBe(1);
}

async function newPassword(s: Served): Promise<void> {
  const from = await signedIn(s);
  const second = await signedIn(s);
  const current = passwordOf('person-a');
  const next = passwordOf('a new start');
  const change = (body: object) => call(s, from, '/api/password', { body });
  expect((await change({ current, next: 'too short' })).status).toBe(400);
  expect(await attempts(s)).toBe(0);
  expect((await change({ current: 'not the right one', next })).body).toEqual({ result: 'wrong' });
  expect((await call(s, second, '/api/me')).status).toBe(200);
  const before = from.cookie;
  expect((await change({ current, next })).body).toEqual({ result: 'ok' });
  expect(from.cookie).not.toBe(before);
  expect((await call(s, from, '/api/me')).status).toBe(200);
  expect((await call(s, second, '/api/me')).status).toBe(401);
  expect((await signIn(s, second, 'person-a', current)).body).toEqual({ result: 'wrong' });
  expect((await signIn(s, second, 'person-a', next)).body).toEqual({ result: 'ok' });
}

async function renewsTheCookie(s: Served): Promise<void> {
  const from = await signedIn(s);
  expect((await call(s, from, '/api/me')).headers['set-cookie']).toBeUndefined();
  await s.w.db.query("update private.sessions set last_used = now() - interval '2 days'");
  expect((await call(s, from, '/api/me')).headers['set-cookie']).toEqual([
    expect.stringContaining(`__Host-caveshop=${from.cookie};`),
  ]);
}

// The routes ---------------------------------------------------------------------

const pullBody = { since: 0, epoch: null, client: 1, wipes: [] };

async function syncs(s: Served): Promise<void> {
  const a = await signedIn(s, 'person-a');
  const b = await signedIn(s, 'person-b');
  const c = await signedIn(s, 'person-c');
  const tables = async (from: Phone) => {
    const reply = await call(s, from, '/api/pull', { body: pullBody });
    expect(reply.body.status).toBe('ok');
    return reply.body.rows as { table: string; row: Record<string, unknown> }[];
  };
  const id = newId();
  const pot = sent('pots', id, { name: 'Invented pot', empty_g: 1 }, ['name', 'weight'], stamp());
  // What the database cannot store refuses its own row, and no other.
  const bad = sent('pots', newId(), { name: 'half \ud800', empty_g: 1 }, ['name'], stamp());
  const pushed = await call(s, a, '/api/push', {
    body: { epoch: null, client: 1, rows: [pot, bad], wipes: [] },
  });
  expect(pushed.body.status).toBe('ok');
  expect((pushed.body.rows as unknown[]).length).toBe(1);
  expect(pushed.body.rejected).toEqual([expect.objectContaining({ index: 1 })]);
  expect((await tables(b)).map((r) => r.row.id)).toContain(id);
  expect((await tables(c)).map((r) => r.row.id)).not.toContain(id);

  const weights = async (from: Phone) =>
    (await tables(from)).filter((r) => r.table === 'weight_entries' && r.row.person_id === personA).length;
  expect(await weights(a)).toBe(1);
  expect(await weights(b)).toBe(0);
  const share = { table: 'weight_entries', on: true };
  expect((await call(s, a, '/api/share', { body: share })).body).toEqual({ done: true });
  expect(await weights(b)).toBe(1);
  expect(await weights(c)).toBe(0);
  expect((await call(s, a, '/api/share', { body: { table: 'weight_goals', on: true } })).body).toEqual({
    done: false,
  });
  // A person is claimed once.
  expect((await call(s, a, '/api/claim', { body: { personId: personB } })).body).toEqual({ claimed: false });
  for (const [path, body] of [
    ['/api/claim', { personId: 'me' }],
    ['/api/pull', { ...pullBody, since: -1 }],
    ['/api/pull', { ...pullBody, epoch: 'yesterday' }],
    ['/api/push', { epoch: null, client: 1, rows: {}, wipes: [] }],
    ['/api/push', { epoch: null, client: 1, rows: Array.from({ length: 2001 }, () => 1), wipes: [] }],
  ] as const) {
    const reply = await call(s, a, path, { body });
    expect([path, reply.status, reply.body]).toEqual([path, 400, { error: 'request' }]);
  }
}

async function wipesWithThePassword(s: Served): Promise<void> {
  const from = await signedIn(s);
  const before = await contents(s.w.db, s.w.home);
  const wipe = (password: string) => call(s, from, '/api/wipe', { body: { password } });
  expect((await wipe('not the right one')).body).toEqual({ result: 'wrong' });
  expect(await contents(s.w.db, s.w.home)).toEqual(before);
  expect((await wipe(passwordOf('person-a'))).body).toEqual({ result: 'ok' });
  expect(Object.values(await contents(s.w.db, s.w.home)).flat()).toEqual([]);
  const pulled = await call(s, from, '/api/pull', { body: pullBody });
  const wipes = pulled.body.wipes as string[];
  expect(wipes).toHaveLength(1);
  // A wipe the server does not know is settled, again with the password.
  const unknown = newId();
  const settle = (password: string) =>
    call(s, from, '/api/settle-wipe', { body: { password, wipes: [...wipes, unknown], keepDeleted: true } });
  expect((await settle('not the right one')).body).toEqual({ result: 'wrong' });
  expect((await settle(passwordOf('person-a'))).body).toEqual({ result: 'ok' });
  expect((await settle(passwordOf('person-a'))).body).toEqual({ result: 'nothing' });
}

async function takesNothingWhenFull(s: Served): Promise<void> {
  const from = await signedIn(s);
  const id = newId();
  const push = () =>
    call(s, from, '/api/push', {
      body: { epoch: null, client: 1, rows: [sent('pots', id, { name: 'One' }, ['name'])], wipes: [] },
    });
  s.status = { full: true, notices: [{ code: 'spaceLow', since: '2027-01-01T00:00:00.000Z' }] };
  const refused = await push();
  expect([refused.status, refused.body]).toEqual([507, { error: 'full' }]);
  expect(JSON.stringify(await contents(s.w.db, s.w.home))).not.toContain(id);
  // Reading, signing in and deleting go on.
  expect((await call(s, from, '/api/pull', { body: pullBody })).status).toBe(200);
  expect((await call(s, from, '/api/me')).body.notices).toEqual(s.status.notices);
  await signedIn(s);
  s.status = { full: false, notices: [] };
  from.cookie = (await signedIn(s)).cookie;
  expect((await push()).status).toBe(200);
}

const PUSH = 'public.push(uuid,integer,json,uuid[])';

/** A database error's text can quote what was sent. */
async function saysOnlyCodes(s: Served): Promise<void> {
  const from = await signedIn(s);
  const secret = 'kept-to-myself';
  const push = () =>
    call(s, from, '/api/push', {
      body: { epoch: null, client: 1, rows: [sent('pots', newId(), { name: secret }, ['name'])], wipes: [] },
    });
  for (const [code, status, error] of [
    ['53100', 507, 'full'],
    ['P0001', 500, 'server'],
    ['22023', 400, 'request'],
  ] as const) {
    await breakFunction(
      s.w.db,
      PUSH,
      'start_seq := private.lock_household();',
      `raise exception 'rows: %', p_rows using errcode = '${code}';`,
    );
    s.logs.length = 0;
    const reply = await push();
    expect([reply.status, reply.body]).toEqual([status, { error }]);
    expect(s.logs).toEqual([`/api/push ${status} ${code}`]);
    await breakFunction(
      s.w.db,
      PUSH,
      `raise exception 'rows: %', p_rows using errcode = '${code}';`,
      'start_seq := private.lock_household();',
    );
  }
  s.logs.length = 0;
  await call(s, from, `/api/${secret}?${secret}`);
  await call(s, from, '/api/pull', { raw: secret });
  expect(s.logs).toEqual(['unknown 404', '/api/pull 400']);
}

async function refusesAnOpenDatabase(s: Served): Promise<void> {
  const grant = (what: 'grant' | 'revoke') =>
    s.w.db.exec(
      `do $$ begin execute format('${what} temporary on database %I ${what === 'grant' ? 'to' : 'from'} public', current_database()); end $$`,
    );
  await grant('grant');
  const from = phone('login of person-a');
  const reply = await signIn(s, from, 'person-a');
  expect([reply.status, reply.body]).toEqual([503, { error: 'unavailable' }]);
  expect(s.unsafe).toBe(1);
  expect(await attempts(s)).toBe(0);
  await grant('revoke');
  await signedIn(s);
}

// The owner's program -------------------------------------------------------------

async function ownersProgram(s: Served): Promise<void> {
  const owner = await databaseFor(s.w.db, 'caveshop_owner');
  open.push(() => owner.close());
  const made = await createAccounts(owner, [' New-One ', 'new-two']);
  expect(made.map((m) => m.name)).toEqual(['New-One', 'new-two']);
  for (const { password } of made) expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
  expect(made[0]!.password).not.toBe(made[1]!.password);
  const from = phone('login of New-One');
  expect((await signIn(s, from, 'New-One', made[0]!.password)).body).toEqual({ result: 'ok' });
  expect((await call(s, from, '/api/me')).body).toMatchObject({ name: 'New-One', personId: null });

  // A new first password ends the sessions and frees the account from its phone.
  const next = await resetAccount(owner, 'New-One');
  expect((await call(s, from, '/api/me')).status).toBe(401);
  expect((await signIn(s, from, 'New-One', made[0]!.password)).body).toEqual({ result: 'wrong' });
  const newPhone = phone('a new phone');
  expect((await signIn(s, newPhone, 'New-One', next!)).body).toEqual({ result: 'ok' });
  expect(await resetAccount(owner, 'nobody')).toBeNull();

  await expect(createAccounts(owner, ['one', ' one '])).rejects.toThrow('different');
  await expect(createAccounts(owner, ['one', ' '])).rejects.toThrow('different');
  await expect(createAccounts(owner, ['new-two', 'new-three'])).rejects.toMatchObject({ code: '23505' });

  // Taking back "I am …".
  const a = await signedIn(s);
  expect(await unclaim(owner, 'person-a')).toBe(true);
  expect((await call(s, a, '/api/me')).body.personId).toBeNull();
  expect(await unclaim(owner, 'person-a')).toBe(false);
}

const CASES = {
  'the owner creates, resets and unclaims accounts': ownersProgram,
  'a request without the marks of our page and network is refused': marks,
  'the cookie is strict, nothing is stored or shared with other pages': strictAnswers,
  'a new phone is confirmed first, and no usable number is stored': confirmsThePhone,
  'one account for one phone': oneAccountPerPhone,
  'five failures pause every place that takes the password': pausesAtEveryDoor,
  'twelve guesses at once are compared five times': twelveAtOnce,
  'an unknown name is hashed like any other': unknownNamesCostTheSame,
  'a new password ends the other sessions': newPassword,
  'a cookie is renewed with its session': renewsTheCookie,
  'each person syncs with their own rights': syncs,
  'deleting everything needs the password': wipesWithThePassword,
  'a full server takes no entries': takesNothingWhenFull,
  'a failure says only its code, in the answer and in the log': saysOnlyCodes,
  'a database that allows temporary objects is refused': refusesAnOpenDatabase,
};

describe('the service', () => {
  it.each(Object.entries(CASES))(
    '%s',
    async (_, check) => {
      await check(await serve());
    },
    60_000,
  );

  it('keeps every table out of reach while it has no key', async () => {
    const s = await serve({ key: null });
    const reply = await signIn(s, phone('login of person-a'), 'person-a');
    expect([reply.status, reply.body]).toEqual([503, { error: 'unavailable' }]);
  });

  it('answers 503 while the database is not reached', async () => {
    const s = await serve({
      database: {
        transaction: () => Promise.reject(Object.assign(new Error('secret'), { code: 'ECONNREFUSED' })),
        close: async () => {},
      },
    });
    const reply = await signIn(s, phone('login of person-a'), 'person-a');
    expect([reply.status, reply.body]).toEqual([503, { error: 'unavailable' }]);
    expect(s.logs).toEqual(['/api/signin 503 ECONNREFUSED']);
  });

  it('turns the sixth waiting hash away', async () => {
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    const derive = queued(async () => {
      await held;
      return Buffer.alloc(32);
    });
    const salt = Buffer.alloc(16);
    const five = Array.from({ length: 5 }, () => derive('x', salt));
    await expect(derive('x', salt)).rejects.toThrow();
    release();
    await Promise.all(five);
    await expect(derive('x', salt)).resolves.toBeDefined();
  });
});

const rules = (over: Partial<Rules>): Partial<Options> => ({ rules: over });

/** A service that never looks at what `PUBLIC` may do. */
const blind: Wrap = (database) => ({
  close: () => database.close(),
  transaction: (fn) =>
    database.transaction((query) =>
      fn((statement, params) =>
        query(statement.includes('has_database_privilege') ? 'select false as open' : statement, params),
      ),
    ),
});

/** what, which check must fail, how the service is broken for it */
const BROKEN: [string, keyof typeof CASES, Partial<Options>, Wrap?][] = [
  ['temporary objects not asked about', 'a database that allows temporary objects is refused', {}, blind],
  [
    'no origin check',
    'a request without the marks of our page and network is refused',
    rules({ ownPage: () => true }),
  ],
  [
    'any network header',
    'a request without the marks of our page and network is refused',
    rules({ login: (r) => r.headersDistinct['tailscale-user-login']?.[0] ?? 'anyone' }),
  ],
  [
    'a cookie for other sites too',
    'the cookie is strict, nothing is stored or shared with other pages',
    rules({ cookieAttributes: 'Secure; HttpOnly; Path=/' }),
  ],
  [
    'a cookie that scripts read',
    'the cookie is strict, nothing is stored or shared with other pages',
    rules({ cookieAttributes: 'Secure; SameSite=Strict; Path=/' }),
  ],
  [
    'a CORS header',
    'the cookie is strict, nothing is stored or shared with other pages',
    rules({ headers: { ...RULES.headers, 'Access-Control-Allow-Origin': '*' } }),
  ],
];

describe('the checks fail against a broken service', () => {
  it.each(BROKEN)(
    '%s',
    async (_, check, over, wrap) => {
      await expect(CASES[check](await serve(over, wrap))).rejects.toThrow();
    },
    60_000,
  );
});

// privacy: sample-data
// `/api/live`: who is told of what, how a stream ends and what it may hold.
import { EventEmitter } from 'node:events';
import { request, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rowId } from '../../src/sync/ids.ts';
import { CLIENT } from '../../src/sync/engine.ts';
import { openDatabase, type Database } from '../app/database.ts';
import { createLive, isFor, LIVE_ALL, LIVE_EACH, type Watcher } from '../app/live.ts';
import { Busy } from '../app/password.ts';
import { LIMITS } from '../app/server.ts';
import { call, closeServed, open, passwordOf, phone, prepareServed, serve, wrapping } from './served.ts';
import type { Phone, Served, Wrap } from './served.ts';
import { newId, personA, sent, type Sent } from './world.ts';

beforeAll(prepareServed, 60_000);
afterEach(closeServed);

/** A phone of `name`, signed in. */
async function signedIn(s: Served, name: string, from: Phone = phone(`login of ${name}`)) {
  const body = { name, password: passwordOf(name), confirm: true };
  expect((await call(s, from, '/api/signin', { body })).body).toEqual({ result: 'ok' });
  return from;
}

const push = async (s: Served, from: Phone, row: Sent) => {
  const body = { epoch: null, client: CLIENT, wipes: [], rows: [row] };
  expect((await call(s, from, '/api/push', { body })).body).toMatchObject({ status: 'ok', rejected: [] });
};
const pot = () => sent('pots', newId(), { name: 'Pot' }, ['name']);
const weight = (date: string) => {
  const columns = { person_id: personA, date, kg: 70 };
  return sent('weight_entries', rowId('weight_entries', { personId: personA, date }), columns, ['kg']);
};

interface Watching {
  status: number;
  headers: IncomingHttpHeaders;
  text(): string;
  /** How often it was said that something changed. */
  signals(): number;
  over(): boolean;
}

function watch(s: Served, from: Phone): Promise<Watching> {
  const cookie = from.cookie ? { cookie: `__Host-caveshop=${from.cookie}` } : {};
  const headers = { 'tailscale-user-login': from.login, ...cookie };
  return new Promise((resolve, reject) => {
    const options = { host: '127.0.0.1', port: s.port, path: '/api/live', headers, agent: false };
    const asked = request(options, (response) => {
      let text = '';
      let over = false;
      response.setEncoding('utf8');
      response.on('data', (part) => (text += part));
      response.on('error', () => {});
      response.on('close', () => (over = true));
      resolve({
        status: response.statusCode!,
        headers: response.headers,
        text: () => text,
        signals: () => text.split('data:\n\n').length - 1,
        over: () => over,
      });
    });
    asked.on('error', reject);
    asked.end();
    open.push(async () => void asked.destroy());
  });
}

/** Asks for a file and takes nothing of it but the first piece, which tells the status. */
const unreadBy = (s: Served, from: Phone) => async () => {
  const socket = connect(s.port, '127.0.0.1');
  open.push(async () => void socket.destroy());
  socket.write(`GET /big HTTP/1.1\r\nhost: test\r\ntailscale-user-login: ${from.login}\r\n\r\n`);
  const [first] = await new Promise<Buffer[]>((done) => socket.once('data', (part) => done([part])));
  socket.pause();
  return first!.toString().slice(0, 'HTTP/1.1 200'.length);
};

const signals = (...streams: Watching[]) => streams.map((stream) => stream.signals());
const soon = { timeout: 1_000, interval: 20 };

describe('the live stream', () => {
  it('tells those who may see a change that there is one, and nothing else', async () => {
    const s = await serve();
    const [a, b, c] = await Promise.all([1, 2, 3].map((i) => signedIn(s, `person-${'abc'[i - 1]}`)));
    // Told in the order they came: once the last has heard, all have been asked.
    const other = await watch(s, c!);
    const theirs = await watch(s, b!);
    const own = await watch(s, a!);
    expect(own.status).toBe(200);
    expect(own.headers).toMatchObject({ 'content-type': 'text/event-stream', 'cache-control': 'no-store' });

    await push(s, a!, pot());
    await expect.poll(() => own.signals(), soon).toBe(1);
    expect(signals(theirs, other)).toEqual([1, 0]);
    // Weight that is not shared concerns its owner only.
    await push(s, a!, weight('2027-02-01'));
    await expect.poll(() => own.signals(), soon).toBe(2);
    expect(signals(theirs, other)).toEqual([1, 0]);
    const share = { table: 'weight_entries', on: true };
    expect((await call(s, a!, '/api/share', { body: share })).status).toBe(200);
    await expect.poll(() => own.signals(), soon).toBe(3);
    await push(s, a!, weight('2027-02-02'));
    await expect.poll(() => own.signals(), soon).toBe(4);
    expect(signals(theirs, other)).toEqual([3, 0]);
    // The signal is empty: no row, no name, no number.
    expect(own.text()).toBe(`:\n\n${'data:\n\n'.repeat(4)}`);
  }, 30_000);

  it('knows whom a signal is for', () => {
    const who = { householdId: 'h', personId: 'p' };
    for (const signal of ['household:h', 'person:h:p']) expect(isFor(signal, who), signal).toBe(true);
    for (const signal of ['household:i', 'person:h:q', 'person:i:p', 'sessions', 'other:h', '']) {
      expect(isFor(signal, who), signal).toBe(false);
    }
    expect(isFor('household:', { householdId: null, personId: null })).toBe(false);
  });

  it('is not had without a session', async () => {
    const s = await serve();
    expect((await watch(s, phone('login of person-a'))).status).toBe(401);
    const stale = { login: 'login of person-a', cookie: 'x'.repeat(43) };
    expect((await watch(s, stale)).status).toBe(401);
  });

  it('ends within a second of a sign-out and a password change; another session goes on', async () => {
    const s = await serve();
    const first = await signedIn(s, 'person-a');
    const second = await signedIn(s, 'person-a');
    const b = await signedIn(s, 'person-b');
    const [one, two, theirs] = [await watch(s, first), await watch(s, second), await watch(s, b)];
    await call(s, first, '/api/signout', { body: {} });
    await expect.poll(() => one.over(), soon).toBe(true);
    await push(s, b, pot());
    await expect.poll(() => two.signals(), soon).toBe(1);
    expect(two.over() || theirs.over()).toBe(false);

    const passwords = { current: passwordOf('person-a'), next: `${passwordOf('person-a')}, anew` };
    expect((await call(s, second, '/api/password', { body: passwords })).body).toEqual({ result: 'ok' });
    await expect.poll(() => two.over(), soon).toBe(true);
    expect(theirs.over()).toBe(false);
  }, 30_000);

  it('ends within a second of the reset of its account', async () => {
    const s = await serve();
    const a = await signedIn(s, 'person-a');
    const b = await signedIn(s, 'person-b');
    const [own, theirs] = [await watch(s, a), await watch(s, b)];
    const [salt, hash] = [Buffer.alloc(16), Buffer.alloc(32)];
    await s.w.db.query('select private.reset_account($1, $2, $3)', ['person-a', salt, hash]);
    await expect.poll(() => own.over(), soon).toBe(true);
    expect(theirs.over()).toBe(false);
  });

  it('asks again who it is, also where no signal says that a session ended', async () => {
    const s = await serve({ liveEvery: 200 });
    const a = await signedIn(s, 'person-a');
    const stream = await watch(s, { ...a });
    await expect.poll(() => stream.text().length, soon).toBeGreaterThan(3);
    expect(stream.signals()).toBe(0);
    // A new sign-in ends the number sent along, and says nothing.
    await signedIn(s, 'person-a', a);
    await expect.poll(() => stream.over(), soon).toBe(true);
  });

  it('leaves renewing the session to a request that can send the cookie anew', async () => {
    const s = await serve({ liveEvery: 100 });
    const a = await signedIn(s, 'person-a');
    const stream = await watch(s, a);
    await s.w.db.query("update private.sessions set last_used = now() - interval '2 days'");
    // Several times asked who it is.
    await new Promise((done) => setTimeout(done, 500));
    expect(stream.over()).toBe(false);
    const me = await call(s, a, '/api/me');
    expect(me.headers['set-cookie']?.[0]).toContain('__Host-caveshop=');
  });

  it(`is one of ${LIVE_EACH} for a network account, and of ${LIVE_ALL} in all`, async () => {
    const s = await serve();
    const a = await signedIn(s, 'person-a');
    const b = await signedIn(s, 'person-b');
    const c = await signedIn(s, 'person-c');
    const mine: Watching[] = [];
    for (let i = 0; i < LIVE_EACH; i++) mine.push(await watch(s, a));
    // The oldest makes way, as a phone may have lost it unnoticed.
    mine.push(await watch(s, a));
    await expect.poll(() => mine[0]!.over(), soon).toBe(true);
    expect(mine.slice(1).map((stream) => [stream.status, stream.over()])).toEqual(
      Array.from({ length: LIVE_EACH }, () => [200, false]),
    );
    for (let i = 0; i < LIVE_ALL - LIVE_EACH; i++) expect((await watch(s, b)).status).toBe(200);
    expect((await watch(s, c)).status).toBe(503);
  }, 30_000);

  it('takes none of the places of requests and answers, and outlasts their times', async () => {
    const times = { ...LIMITS, requestTimeout: 1_000, headersTimeout: 500, connectionsCheckingInterval: 100 };
    // An answer of 4 MB, more than a reader that takes nothing is sent.
    const large = (_: unknown, response: ServerResponse) =>
      void response.writeHead(200).end(Buffer.alloc(4 * 1024 * 1024));
    const s = await serve({ sendTimeout: 800, files: large }, undefined, times);
    const a = await signedIn(s, 'person-a');
    const streams: Watching[] = [];
    for (let i = 0; i < LIVE_EACH; i++) streams.push(await watch(s, a));
    await new Promise((done) => setTimeout(done, 2 * 1000));
    expect(streams.map((stream) => stream.over())).toEqual(streams.map(() => false));
    const many = await Promise.all(Array.from({ length: 4 }, () => call(s, a, '/api/me')));
    expect(many.map((reply) => reply.status)).toEqual([200, 200, 200, 200]);
    // All 24 answers of this account are still to be had beside the streams.
    const slow = await serve({ files: large });
    const from = await signedIn(slow, 'person-a');
    for (let i = 0; i < LIVE_EACH; i++) await watch(slow, from);
    const unread = unreadBy(slow, from);
    const statuses: string[] = [];
    for (let i = 0; i < 25; i++) statuses.push(await unread());
    expect(statuses).toEqual([...Array(24).fill('HTTP/1.1 200'), 'HTTP/1.1 503']);
  }, 30_000);

  it('ends a stream whose session is gone before it is told of the household', async () => {
    const s = await serve();
    const a = await signedIn(s, 'person-a');
    const b = await signedIn(s, 'person-b');
    const stream = await watch(s, a);
    await push(s, b, pot());
    await expect.poll(() => stream.signals(), soon).toBe(1);
    // Ended without a word, and long before the next beat.
    await s.w.db.query(
      'delete from private.sessions where user_id = (select id from private.accounts where name = $1)',
      ['person-a'],
    );
    await push(s, b, pot());
    await expect.poll(() => stream.over(), soon).toBe(true);
    expect(stream.signals()).toBe(1);
  });

  it('frees the place of an answer once where the phone leaves while the stream opens', async () => {
    let begin = () => {};
    let asked = false;
    const wrap: Wrap = (database) => ({
      ...wrapping((transaction) => transaction)(database),
      listen: (...args) => {
        asked = true;
        return new Promise((done) => (begin = () => done(database.listen(...args))));
      },
    });
    // An answer of 4 MB, more than a reader that takes nothing is sent.
    const large = (_: unknown, response: ServerResponse) =>
      void response.writeHead(200).end(Buffer.alloc(4 * 1024 * 1024));
    const s = await serve({ files: large }, wrap);
    const a = await signedIn(s, 'person-a');
    const unread = unreadBy(s, a);
    expect(await unread()).toBe('HTTP/1.1 200');
    const headers = { 'tailscale-user-login': a.login, cookie: `__Host-caveshop=${a.cookie}` };
    const options = { host: '127.0.0.1', port: s.port, path: '/api/live', headers, agent: false };
    const left = request(options).on('error', () => {});
    left.end();
    await expect.poll(() => asked, soon).toBe(true);
    left.destroy();
    await new Promise((done) => setTimeout(done, 200));
    begin();
    await new Promise((done) => setTimeout(done, 200));
    const statuses: string[] = [];
    for (let i = 0; i < 24; i++) statuses.push(await unread());
    expect(statuses).toEqual([...Array(23).fill('HTTP/1.1 200'), 'HTTP/1.1 503']);
  }, 30_000);

  it('listens anew once the connection for it is lost, and says so where it gets none', async () => {
    let asked = 0;
    let lose = () => {};
    let ended = 0;
    let fail = true;
    const wrap: Wrap = (database) => ({
      ...wrapping((transaction) => transaction)(database),
      listen: async (channel, heard, lost) => {
        asked++;
        if (fail) throw Object.assign(new Error('secret'), { code: '08006' });
        lose = lost;
        const stop = await database.listen(channel, heard, lost);
        return async () => {
          ended++;
          await stop();
        };
      },
    });
    const s = await serve({}, wrap);
    const a = await signedIn(s, 'person-a');
    expect((await watch(s, a)).status).toBe(503);
    expect(s.logs).toEqual(['/api/live 503 08006']);
    fail = false;
    const first = await watch(s, a);
    lose();
    await expect.poll(() => first.over(), soon).toBe(true);
    const second = await watch(s, a);
    expect([second.status, asked]).toEqual([200, 3]);
    await s.stop();
    await expect.poll(() => second.over(), soon).toBe(true);
    expect(ended).toBe(1);
  });
});

// The streams by themselves ---------------------------------------------------------

/** The end of a stream as the service holds it: what was written, and no phone. */
function reader() {
  const said: string[] = [];
  const socket = Object.assign(new EventEmitter(), { destroyed: false });
  const made = Object.assign(new EventEmitter(), {
    socket,
    destroyed: false,
    ended: false,
    writableLength: 0,
    writeHead: () => {},
    write: (text: string) => void said.push(text),
    end: () => void (made.ended = true),
    destroy: () => void (made.destroyed = true),
  });
  return { said, made, response: made as unknown as ServerResponse };
}

/** A database of which only the listening is asked for. */
function listeningOnly() {
  const db = {
    listens: 0,
    stopped: 0,
    hear: (() => {}) as (signal: string) => void,
    /** Lets a listening that was asked for begin. */
    begin: () => {},
    database: undefined as unknown as Database,
  };
  db.database = {
    listen: (...[, heard]: Parameters<Database['listen']>) => {
      db.listens++;
      db.hear = heard;
      return new Promise((done) => (db.begin = () => done(async () => void db.stopped++)));
    },
  } as unknown as Database;
  return db;
}

describe('the streams by themselves', () => {
  const own: Watcher = { householdId: 'h', personId: 'p' };
  const asked = async () => own;

  async function streams(who: (() => Promise<Watcher | null>)[], askLimit?: number) {
    const db = listeningOnly();
    const live = createLive(db.database, 60_000, askLimit);
    open.push(() => live.close());
    const readers = [];
    for (const [i, ask] of who.entries()) {
      const r = reader();
      const opened = live.open(`login ${i}`, r.response, ask, {});
      db.begin();
      await opened;
      readers.push(r);
    }
    return { db, live, readers };
  }

  it('asks each on its own, and ends one that is not answered for in time', async () => {
    let gone = false;
    const hang = () => new Promise<never>(() => {});
    const { db, readers } = await streams([hang, async () => (gone ? null : own)], 2 * 1000);
    const [hung, other] = readers;
    db.hear('household:h');
    await expect.poll(() => other!.said.at(-1), soon).toBe('data:\n\n');
    gone = true;
    // Told while the first is still being asked after.
    db.hear('sessions');
    await expect.poll(() => other!.made.ended, soon).toBe(true);
    expect(hung!.made.ended).toBe(false);
    await expect.poll(() => hung!.made.ended, { timeout: 4_000 }).toBe(true);
    expect(hung!.said).toEqual([':\n\n']);
  });

  it('ends one within a second where nothing answers for it', async () => {
    const { db, readers } = await streams([() => new Promise<never>(() => {})]);
    db.hear('sessions');
    await expect.poll(() => readers[0]!.made.ended, soon).toBe(true);
  });

  it('cuts off a reader that takes nothing', async () => {
    const { db, readers } = await streams([asked, asked]);
    const [slow, fine] = readers;
    slow!.made.writableLength = 2 * 1000;
    db.hear('household:h');
    await expect.poll(() => slow!.made.destroyed, soon).toBe(true);
    await expect.poll(() => fine!.said.length, soon).toBe(2);
    expect([slow!.said.length, fine!.made.destroyed]).toEqual([1, false]);
  });

  it('listens no more once closed, also where it was about to', async () => {
    const db = listeningOnly();
    const live = createLive(db.database);
    const before = reader();
    const opening = live.open('login', before.response, asked, {});
    const closing = live.close();
    db.begin();
    await expect(opening).rejects.toBeInstanceOf(Busy);
    await closing;
    expect([db.listens, db.stopped]).toEqual([1, 1]);
    await expect(live.open('login', reader().response, asked, {})).rejects.toBeInstanceOf(Busy);
    expect(db.listens).toBe(1);
    expect(before.said).toEqual([]);
  });
});

// The connection that listens ------------------------------------------------------

/** One message of PostgreSQL's protocol. */
function message(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeUInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
}

describe('the connection that listens', () => {
  /** Only as much of PostgreSQL as a connection that listens needs. */
  async function postgres(sign?: { every: number; limit: number }) {
    const said: string[] = [];
    const fake = { said, silent: false, socket: null as Socket | null };
    const listener = createServer((socket) => {
      fake.socket = socket;
      socket.on('error', () => {});
      socket.on('data', (data) => {
        const ready = message('Z', Buffer.from('I'));
        if (data[0] !== 'Q'.charCodeAt(0)) {
          if (data[0] !== 'X'.charCodeAt(0))
            socket.write(Buffer.concat([message('R', Buffer.alloc(4)), ready]));
          return;
        }
        said.push(data.subarray(5, -1).toString());
        if (!fake.silent) socket.write(Buffer.concat([message('C', Buffer.from('LISTEN\0')), ready]));
      });
    });
    await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
    open.push(async () => {
      fake.socket?.destroy();
      listener.close();
    });
    const port = (listener.address() as AddressInfo).port;
    const database = openDatabase({ host: '127.0.0.1', port }, sign);
    open.push(() => database.close());
    return { fake, database };
  }

  it('hears the signals, and tells once that it is gone', async () => {
    const { fake, database } = await postgres();
    const heard: string[] = [];
    let lost = 0;
    await database.listen(
      'caveshop',
      (payload) => heard.push(payload),
      () => lost++,
    );
    expect(fake.said).toEqual(['listen caveshop']);
    fake.socket!.write(message('A', Buffer.alloc(4), Buffer.from('caveshop\0sessions\0')));
    await expect.poll(() => heard, soon).toEqual(['sessions']);
    expect(lost).toBe(0);
    fake.socket!.destroy();
    await expect.poll(() => lost, soon).toBe(1);
  });

  it('gives up a connection that went silent without ending', async () => {
    const { fake, database } = await postgres({ every: 50, limit: 250 });
    let lost = 0;
    const stop = await database.listen(
      'caveshop',
      () => {},
      () => lost++,
    );
    // Answered, it is asked again and again.
    await expect.poll(() => fake.said.filter((sql) => sql === 'select 1').length, soon).toBeGreaterThan(2);
    expect(lost).toBe(0);
    fake.silent = true;
    await expect.poll(() => lost, soon).toBe(1);
    await stop();
    await expect.poll(() => fake.socket!.destroyed, soon).toBe(true);
    expect(lost).toBe(1);
  });
});

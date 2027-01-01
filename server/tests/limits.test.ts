// privacy: sample-data
// What keeps the small server standing: how much of a request is read and held,
// how long it may take, a pool with no room, and the program's own end.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CLIENT } from '../../src/sync/engine.ts';
import { createStaticHandler, listFiles } from '../../tools/build/static.ts';
import { openDatabase, QUERY_TIMEOUT } from '../app/database.ts';
import { appServer, LIMITS } from '../app/server.ts';
import { SEND_TIMEOUT } from '../app/service.ts';
import {
  call,
  closeServed,
  open,
  ORIGIN,
  passwordOf,
  phone,
  prepareServed,
  serve,
  wrapping,
  type Phone,
  type Served,
} from './served.ts';

beforeAll(prepareServed, 60_000);
afterEach(closeServed);

const signIn = (s: Served, from: Phone, name = 'person-a') =>
  call(s, from, '/api/signin', { body: { name, password: passwordOf(name), confirm: true } });

async function signedIn(s: Served, name = 'person-a'): Promise<Phone> {
  const made = phone(`login of ${name}`);
  expect((await signIn(s, made, name)).body).toEqual({ result: 'ok' });
  return made;
}

/**
 * As a pool that still has to connect: after `next(n)`, n transactions wait 100 ms
 * and those after them `then` ms, so that a later request can overtake an earlier one.
 */
function connecting() {
  let waiting = 0;
  let after = 0;
  const wrap = wrapping((transaction) => async (fn) => {
    const wait = waiting > 0 ? 100 : after;
    waiting--;
    await new Promise((done) => setTimeout(done, wait));
    return transaction(fn);
  });
  const next = (n: number, then = 0) => {
    waiting = n;
    after = then;
  };
  return { wrap, next };
}

/** A request written by hand, so that its body can stay unfinished. */
function unfinished(port: number, target: string, headers: string[], start = '', method = 'POST') {
  const socket = connect(port, '127.0.0.1');
  const lines = [`${method} ${target} HTTP/1.1`, 'host: test', ...headers, '', start];
  let text = '';
  socket.on('data', (chunk) => (text += chunk));
  socket.on('error', () => {});
  socket.write(lines.join('\r\n'));
  const began = Date.now();
  /** The first line of the answer and whether the server ended the connection. */
  const ended = (within = 3_000) =>
    new Promise<{ status: string; closed: boolean; after: number }>((resolve) => {
      const done = (closed: boolean) => {
        clearTimeout(timer);
        resolve({ status: text.split('\r\n')[0]!, closed, after: Date.now() - began });
      };
      const timer = setTimeout(done, within, false);
      socket.on('close', () => done(true));
      if (socket.closed) done(true);
    });
  open.push(async () => void socket.destroy());
  return { socket, ended };
}

const headersOf = (from: Phone, ...more: string[]) => [
  `tailscale-user-login: ${from.login}`,
  `origin: ${ORIGIN}`,
  'content-type: application/json',
  ...(from.cookie ? [`cookie: __Host-caveshop=${from.cookie}`] : []),
  ...more,
];

const chunk = (text: string) => `${text.length.toString(16)}\r\n${text}\r\n`;

const padded = (bytes: number) => ({
  since: 0,
  epoch: null,
  client: CLIENT,
  wipes: [],
  rows: [],
  a: 'x'.repeat(bytes),
});

describe('how much is read', () => {
  it('nothing before it is known who asks', async () => {
    const s = await serve();
    const nobody = { login: 'login of person-a', cookie: randomBytes(32).toString('base64url') };
    for (const from of [phone(nobody.login), nobody]) {
      const sent = unfinished(s.port, '/api/push', headersOf(from, 'content-length: 2000000'));
      expect(await sent.ended()).toMatchObject({ status: 'HTTP/1.1 401 Unauthorized', closed: true });
    }
  });

  it('little, but for the rows of someone signed in', async () => {
    const s = await serve();
    const from = await signedIn(s);
    const status = async (target: string, body: object) => (await call(s, from, target, { body })).status;
    expect(await status('/api/push', padded(100_000))).toBe(200);
    expect(await status('/api/pull', padded(100_000))).toBe(413);
    expect(await status('/api/signin', padded(17_000))).toBe(413);
    expect(await status('/api/pull', padded(15_000))).toBe(200);
  });

  it('no body of so very many values that the heap would not hold it', async () => {
    const s = await serve();
    const from = await signedIn(s);
    const raw = `{"epoch":null,"client":${CLIENT},"wipes":[],"rows":[${'{},'.repeat(200_000)}{}]}`;
    const reply = await call(s, from, '/api/push', { raw });
    expect([reply.status, reply.body]).toEqual([413, { error: 'too_large' }]);
  });

  it('and drops the rest of a body that an answer overtook, so that the answer arrives', async () => {
    const s = await serve();
    const body = JSON.stringify(padded(100_000));
    const socket = connect(s.port, '127.0.0.1');
    open.push(async () => void socket.destroy());
    let text = '';
    socket.on('data', (part) => (text += part));
    const head = (target: string, length: number) =>
      [`POST ${target} HTTP/1.1`, 'host: test', ...headersOf(phone('one')), `content-length: ${length}`]
        .join('\r\n')
        .concat('\r\n\r\n');
    // Signed out: answered before the body is asked for.
    socket.write(head('/api/push', body.length) + body.slice(0, 1000));
    await expect.poll(() => text).toContain('signed_out');
    expect(text.toLowerCase()).not.toContain('connection: close');
    // The rest is taken, and the connection serves what comes after it.
    text = '';
    socket.write(body.slice(1000) + head('/api/nothing', 2) + '{}');
    await expect.poll(() => text).toContain('404 Not Found');
  });

  it('but no longer than a request may take, sent no further or byte by byte', async () => {
    // The times of a request at a twentieth.
    const limits = {
      ...LIMITS,
      headersTimeout: LIMITS.headersTimeout / 20,
      requestTimeout: LIMITS.requestTimeout / 20,
      connectionsCheckingInterval: LIMITS.connectionsCheckingInterval / 20,
    };
    const s = await serve({}, undefined, limits);
    const longest = headersOf(phone('one'), `content-length: ${2 * 1024 * 1024}`);
    for (const every of [null, 100]) {
      const sent = unfinished(s.port, '/api/push', longest);
      const trickle = every === null ? undefined : setInterval(() => sent.socket.write('x'), every);
      const end = await sent.ended(6_000);
      clearInterval(trickle);
      expect(end).toMatchObject({ status: 'HTTP/1.1 401 Unauthorized', closed: true });
      expect(end.after).toBeLessThan(3_000);
    }
  }, 15_000);

  it('not on without end after the answer: the connection ends', async () => {
    const s = await serve();
    const from = phone('login of person-a');
    const chunked = headersOf(from, 'transfer-encoding: chunked');
    const long = unfinished(s.port, '/api/signin', chunked, chunk('x'.repeat(20_000)));
    expect(await long.ended()).toMatchObject({ status: 'HTTP/1.1 413 Payload Too Large', closed: true });
    const unknown = unfinished(s.port, '/api/nothing', chunked, chunk('x'));
    expect(await unknown.ended()).toMatchObject({ status: 'HTTP/1.1 404 Not Found', closed: true });
    const file = unfinished(s.port, '/somewhere', chunked, chunk('x'));
    expect(await file.ended()).toMatchObject({ closed: true });
    // A GET has no body either: one that comes is not read.
    for (const target of ['/somewhere', '/api/me']) {
      for (const more of ['transfer-encoding: chunked', 'content-length: 1000']) {
        const got = unfinished(s.port, target, headersOf(from, more), '', 'GET');
        expect(await got.ended()).toMatchObject({ closed: true });
      }
    }
  });

  it('for only a few requests at once', async () => {
    const pool = connecting();
    const s = await serve({}, pool.wrap);
    const from = phone('login of person-a');
    const stall = () => unfinished(s.port, '/api/signin', headersOf(from, 'content-length: 100'));
    pool.next(4);
    const stalled = [stall(), stall(), stall(), stall()];
    // Each holds its place before anyone else asks for one.
    for (const { ended } of stalled) expect(await ended(300)).toMatchObject({ closed: false });
    await expect.poll(async () => (await signIn(s, { ...from })).status).toBe(503);
    expect((await signIn(s, phone('login of person-b'), 'person-b')).status).toBe(200);
    for (const { socket } of stalled) socket.destroy();
    await expect.poll(async () => (await signIn(s, { ...from })).status).toBe(200);
  });

  it('and for one large one of each network account', async () => {
    const pool = connecting();
    const s = await serve({}, pool.wrap);
    const from = await signedIn(s);
    pool.next(2, 70);
    const first = unfinished(s.port, '/api/push', headersOf(from, 'content-length: 100'));
    expect(await first.ended(300)).toMatchObject({ closed: false });
    const push = () => call(s, from, '/api/push', { body: padded(0) });
    await expect.poll(async () => (await push()).body).toEqual({ error: 'busy' });
    expect((await call(s, from, '/api/me')).status).toBe(200);
    first.socket.destroy();
    await expect.poll(async () => (await push()).status).toBe(200);
  });
});

describe('how long a request may take', () => {
  it('half a minute, and the headers less', async () => {
    expect(LIMITS.requestTimeout).toBe(30_000);
    expect(LIMITS.headersTimeout).toBeLessThanOrEqual(LIMITS.requestTimeout);
    // The same at a twentieth of the times.
    const limits = {
      ...LIMITS,
      headersTimeout: LIMITS.headersTimeout / 20,
      requestTimeout: LIMITS.requestTimeout / 20,
      connectionsCheckingInterval: LIMITS.connectionsCheckingInterval / 20,
    };
    const server = appServer((request) => request.resume(), limits);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    open.push(async () => {
      server.closeAllConnections();
      server.close();
    });
    const sent = unfinished((server.address() as AddressInfo).port, '/', ['content-length: 100']);
    const end = await sent.ended(6_000);
    expect(end.closed).toBe(true);
    expect(end.after).toBeLessThan(2_500);
  }, 10_000);
});

/** A server on a free port of this machine. */
async function listening(handle: (socket: Socket) => void): Promise<number> {
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    handle(socket);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  open.push(async () => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}

const MB = 1024 * 1024;

/** A request whose answer is never read. */
function deaf(port: number, target: string, login: string, more: string[] = [], body = '') {
  const socket = connect(port, '127.0.0.1');
  socket.on('error', () => {});
  const lines = [`${body ? 'POST' : 'GET'} ${target} HTTP/1.1`, 'host: test'];
  socket.write([...lines, `tailscale-user-login: ${login}`, ...more, '', body].join('\r\n'));
  socket.pause();
  open.push(async () => void socket.destroy());
  return socket;
}

/** The status of a GET, without keeping what is sent. */
const got = (port: number, target: string, login: string) =>
  new Promise<number>((resolve, reject) => {
    const headers = { 'tailscale-user-login': login };
    const sent = request({ host: '127.0.0.1', port, path: target, headers, agent: false }, (response) => {
      response.resume();
      resolve(response.statusCode!);
    });
    sent.on('error', reject);
    sent.end();
  });

/** A service whose files are one large one and a small one. */
async function withFiles(over: Parameters<typeof serve>[0] = {}, wrap?: Parameters<typeof serve>[1]) {
  const root = mkdtempSync(path.join(tmpdir(), 'files-'));
  open.push(async () => rmSync(root, { recursive: true, force: true }));
  writeFileSync(path.join(root, 'big.js'), Buffer.alloc(8 * MB, 'x'));
  writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
  const config = { format: 1 as const, release: '0.0.0' };
  const files = createStaticHandler({ files: listFiles(root), rules: [], config });
  return serve({ files, ...over }, wrap);
}

describe('a reader that takes nothing', () => {
  it('keeps only so many answers of one network account on their way', async () => {
    const s = await withFiles();
    for (let i = 0; i < 24; i++) deaf(s.port, '/big.js', 'one');
    await expect.poll(() => got(s.port, '/', 'one')).toBe(503);
    expect(await got(s.port, '/api/me', 'one')).toBe(503);
    expect(await got(s.port, '/', 'two')).toBe(200);
  });

  it('is cut off after a minute, and its places are free again', async () => {
    expect(SEND_TIMEOUT).toBe(60_000);
    const s = await withFiles({ sendTimeout: 1_500 });
    for (let i = 0; i < 24; i++) deaf(s.port, '/big.js', 'one');
    await expect.poll(() => got(s.port, '/', 'one')).toBe(503);
    await expect.poll(() => got(s.port, '/', 'one'), { timeout: 5_000 }).toBe(200);
  }, 10_000);

  it('is cut off also where it asked the database', async () => {
    const large = wrapping(
      (transaction) => (fn) =>
        transaction((query) =>
          fn(async <T>(sql: string, values?: unknown[]) =>
            sql.includes('public.pull') ? ([{ r: { a: 'x'.repeat(8 * MB) } }] as T[]) : query<T>(sql, values),
          ),
        ),
    );
    const s = await serve({ sendTimeout: 5_000 }, large);
    const from = await signedIn(s);
    const body = JSON.stringify({ since: 0, epoch: null, client: CLIENT, wipes: [] });
    const head = [...headersOf(from).slice(1), `content-length: ${body.length}`];
    for (let i = 0; i < 24; i++) {
      deaf(s.port, '/api/pull', from.login, head, body);
      // One at a time at work: each has its answer before the next asks.
      await new Promise((done) => setTimeout(done, 20));
    }
    await expect.poll(async () => (await call(s, from, '/api/me')).status).toBe(503);
    await expect.poll(async () => (await call(s, from, '/api/me')).status, { timeout: 10_000 }).toBe(200);
  }, 30_000);
});

describe('a database with no room', () => {
  it('is "not reached", also for who waits for a free connection', async () => {
    // Takes the connection and says nothing.
    const port = await listening(() => {});
    const database = openDatabase({ host: '127.0.0.1', port, max: 1, connectionTimeoutMillis: 300 });
    open.push(() => database.close());
    const s = await serve({ database });
    const replies = await Promise.all([signIn(s, phone('one')), signIn(s, phone('two'))]);
    for (const reply of replies) {
      expect([reply.status, reply.body]).toEqual([503, { error: 'unavailable' }]);
    }
  });

  it('is given up where it says nothing, and every place is free again', async () => {
    let asked = 0;
    // Lets in, and never answers.
    const port = await listening((socket) => {
      let started = false;
      socket.on('data', () => {
        if (started) return void asked++;
        started = true;
        socket.write(Buffer.concat([message('R', number(4, 0)), message('Z', 'I')]));
      });
    });
    const database = openDatabase({ host: '127.0.0.1', port });
    open.push(() => database.close());
    const s = await serve({ database });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const queries = async (count: number) => {
        while (asked < count) await new Promise((done) => setImmediate(done));
      };
      // As many as one network account may have at work.
      const waiting = [1, 2, 3, 4].map(() => signIn(s, phone('one')));
      await queries(4);
      expect((await signIn(s, phone('one'))).body).toEqual({ error: 'busy' });
      await vi.advanceTimersByTimeAsync(QUERY_TIMEOUT);
      for (const reply of await Promise.all(waiting)) {
        expect([reply.status, reply.body]).toEqual([503, { error: 'unavailable' }]);
      }
      const next = signIn(s, phone('one'));
      await queries(5);
      await vi.advanceTimersByTimeAsync(QUERY_TIMEOUT);
      expect((await next).body).toEqual({ error: 'unavailable' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps one connection for what belongs together', async () => {
    let connections = 0;
    const said: string[] = [];
    const port = await listening((socket) => {
      connections++;
      pretend((statement) => said.push(statement))(socket);
    });
    const database = openDatabase({ host: '127.0.0.1', port, max: 2 });
    open.push(() => database.close());
    await database.keep(async (transaction) => {
      await transaction((query) => query('select 1'));
      await transaction((query) => query('select 2'));
    });
    expect(connections).toBe(1);
    expect(said).toEqual(['begin', 'select 1', 'commit', 'begin', 'select 2', 'commit']);
  });
});

// The program ----------------------------------------------------------------------

/** One message of PostgreSQL's protocol. */
function message(type: string, ...parts: (Buffer | string)[]): Buffer {
  const body = Buffer.concat(parts.map((part) => Buffer.from(part)));
  const head = Buffer.alloc(5);
  head.write(type);
  head.writeUInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
}
const number = (bytes: 2 | 4, value: number): Buffer => {
  const made = Buffer.alloc(bytes);
  made.writeUIntBE(value, 0, bytes);
  return made;
};

/**
 * Enough of a database for the check the service makes when it starts. `other`
 * gets what comes after it, which by itself ends the connection.
 */
function pretend(
  said: (statement: string) => void,
  other: (socket: Socket) => void = (socket) => void socket.end(),
) {
  return (socket: Socket) => {
    let started = false;
    const ready = message('Z', 'I');
    socket.on('data', (data) => {
      if (!started) {
        started = true;
        socket.write(Buffer.concat([message('R', number(4, 0)), ready]));
        return;
      }
      if (data[0] !== 'Q'.charCodeAt(0)) return other(socket);
      const statement = data.subarray(5, -1).toString();
      const answer: Buffer[] = [];
      if (statement.includes('has_database_privilege')) {
        // One column "open" of type boolean, and the row "f".
        const column = [number(4, 0), number(2, 0), number(4, 16), number(2, 1), number(4, 0), number(2, 0)];
        answer.push(message('T', number(2, 1), 'open\0', ...column));
        answer.push(message('D', number(2, 1), number(4, 1), 'f'));
      }
      socket.write(Buffer.concat([...answer, message('C', 'DONE\0'), ready]));
      said(statement);
    });
  };
}

/** The service as it is started in its container, beside a pretended database. */
async function started(options: string[] = [], other?: (socket: Socket) => void) {
  let checked!: () => void;
  const ready = new Promise<void>((done) => (checked = done));
  const port = await listening(pretend((statement) => statement === 'commit' && checked(), other));
  const root = mkdtempSync(path.join(tmpdir(), 'app-'));
  open.push(async () => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'app'));
  writeFileSync(path.join(root, 'app/index.html'), '<!doctype html>');
  writeFileSync(path.join(root, 'app/big.js'), Buffer.alloc(8 * MB, 'x'));
  writeFileSync(path.join(root, 'release.json'), JSON.stringify({ version: '0.0.0' }));
  writeFileSync(path.join(root, 'headers.json'), JSON.stringify({ rules: [] }));
  writeFileSync(path.join(root, 'key'), randomBytes(32).toString('hex'));
  const socket = path.join(root, 's');
  const program = spawn(process.execPath, [...options, path.resolve('server/app/main.ts')], {
    env: {
      PATH: process.env.PATH,
      APP_ROOT: root,
      APP_SOCKET: socket,
      APP_ORIGIN: ORIGIN,
      HEADER_KEY_FILE: path.join(root, 'key'),
      DB_PASSWORD_FILE: path.join(root, 'none'),
      PGHOST: '127.0.0.1',
      PGPORT: String(port),
      PGDATABASE: 'pretended',
    },
    stdio: 'ignore',
  });
  const ended = new Promise<number | null>((done) => program.on('exit', done));
  // Its own child, and nothing else, should a test leave it running.
  open.push(async () => void program.kill('SIGKILL'));
  await ready;
  return { program, socket, ended };
}

/** The status of one request to the program; 0 if it got no answer. */
const statusOf = (socketPath: string, target: string, login: string, body?: string) =>
  new Promise<number>((resolve) => {
    const headers = { 'tailscale-user-login': login, origin: ORIGIN, 'content-type': 'application/json' };
    const method = body === undefined ? 'GET' : 'POST';
    const sent = request({ socketPath, path: target, method, headers, agent: false }, (response) => {
      response.resume();
      resolve(response.statusCode!);
    });
    sent.on('error', () => resolve(0));
    sent.end(body);
  });

describe('the program', () => {
  it('stands three sign-ins of very many values in a heap of 80 MB', async () => {
    const { socket } = await started(['--max-old-space-size=80']);
    const body = `{"name":"n","password":"p","x":[${'{},'.repeat(690_000)}{}]}`;
    const attacks = ['one', 'two', 'three'].map((login) => statusOf(socket, '/api/signin', login, body));
    expect(await Promise.all(attacks)).toEqual([413, 413, 413]);
    expect(await statusOf(socket, '/', 'one')).toBe(200);
  }, 30_000);

  it('takes three thousand requests without a session, far below its memory', async () => {
    const { program, socket } = await started(['--max-old-space-size=80']);
    const many = Array.from({ length: 3 * 1000 }, () => statusOf(socket, '/api/me', 'one'));
    const statuses = await Promise.all(many);
    // Answered, or closed because too many were open.
    expect(statuses.filter((status) => status !== 401 && status !== 503 && status !== 0)).toEqual([]);
    const peak = /VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${program.pid}/status`, 'utf8'))![1];
    console.log('MEASURED', statuses.filter((c) => c === 401).length, peak);
    // In kB; the container has 160 MB.
    expect(Number(peak)).toBeLessThan(130 * 1024);
    expect(await statusOf(socket, '/', 'one')).toBe(200);
  }, 60_000);

  it('sends a large file to many slow readers without holding it in memory', async () => {
    const { program, socket } = await started(['--max-old-space-size=80']);
    // Four accounts, each with as many as it may have on their way.
    const readers = Array.from({ length: 4 * 24 }, (_, i) => {
      const made = connect(socket);
      made.on('error', () => {});
      made.write(`GET /big.js HTTP/1.1\r\nhost: test\r\ntailscale-user-login: ${i % 4}\r\n\r\n`);
      made.pause();
      return made;
    });
    open.push(async () => readers.forEach((made) => made.destroy()));
    await new Promise((done) => setTimeout(done, 2 * 1000));
    const peak = /VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${program.pid}/status`, 'utf8'))![1];
    console.log('MEASURED', peak);
    // In kB; the container has 160 MB.
    expect(Number(peak)).toBeLessThan(140 * 1024);
  }, 30_000);

  it('lets another in soon after a flood that keeps its connections', async () => {
    const { socket } = await started();
    const flood = Array.from({ length: 3 * 1000 }, () => {
      const made = connect(socket);
      made.on('error', () => {});
      made.on('data', () => {});
      made.write('GET /api/me HTTP/1.1\r\nhost: test\r\ntailscale-user-login: one\r\n\r\n');
      return made;
    });
    open.push(async () => flood.forEach((made) => made.destroy()));
    const began = Date.now();
    const answered = () => statusOf(socket, '/api/me', 'two');
    await expect.poll(answered, { timeout: 10_000, interval: 100 }).toBe(401);
    console.log('MEASURED', Date.now() - began);
    expect(Date.now() - began).toBeLessThan(4_000);
  }, 30_000);

  it('closes a connection beyond the most it holds', async () => {
    const { socket } = await started();
    let closed = 0;
    const idle = Array.from({ length: LIMITS.maxConnections + 20 }, () => {
      const made = connect(socket);
      made.on('error', () => {});
      made.on('close', () => closed++);
      return made;
    });
    open.push(async () => idle.forEach((made) => made.destroy()));
    await expect.poll(() => closed).toBe(20);
  }, 30_000);

  it('ends at once when told to, also with a connection to the database open', async () => {
    const { program, ended } = await started();
    const told = Date.now();
    program.kill('SIGTERM');
    expect(await ended).toBe(0);
    expect(Date.now() - told).toBeLessThan(4_000);
  }, 30_000);

  it('ends as soon as a request at work is over, though nobody is left to answer', async () => {
    let asked!: (database: Socket) => void;
    const atWork = new Promise<Socket>((done) => (asked = done));
    const { program, socket, ended } = await started([], (database) => asked(database));
    const headers = { 'tailscale-user-login': 'one', cookie: `__Host-caveshop=${'A'.repeat(43)}` };
    const sent = request({ socketPath: socket, path: '/api/me', headers, agent: false });
    sent.on('error', () => {});
    sent.end();
    const database = await atWork;
    const told = Date.now();
    program.kill('SIGTERM');
    // The database lets go only after the request's connection is gone.
    await new Promise((done) => setTimeout(done, 500));
    database.end();
    expect(await ended).toBe(0);
    expect(Date.now() - told).toBeLessThan(4_000);
  }, 30_000);
});

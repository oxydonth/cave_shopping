// Every request goes to a server on this machine: the two shop hosts are rewritten.
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fetchPage, LIMITS, USER_AGENT, visitShop, type VisitOptions } from './fetch.ts';
import { kauflandPage } from './testing/pages.ts';

type Reply = { status?: number; type?: string; body?: string | Buffer; headers?: Record<string, string> };

const HTML = 'text/html; charset=utf-8';
const big = kauflandPage([], 300_000);
const aldiBig = `<html><script id="__NEXT_DATA__">{}</script>${' '.repeat(300_000)}</html>`;

let replies: Record<string, Reply | 'hang'> = {};
let log: { path: string; headers: IncomingHttpHeaders }[] = [];
let events: (string | number)[] = [];
let base = '';

const server = createServer((request, response: ServerResponse) => {
  log.push({ path: request.url!, headers: request.headers });
  events.push(request.url!);
  const reply = replies[request.url!] ?? { status: 404, body: 'nothing' };
  if (reply === 'hang') return;
  response.writeHead(reply.status ?? 200, { 'content-type': reply.type ?? HTML, ...reply.headers });
  response.end(reply.body ?? big);
});

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  replies = {};
  log = [];
  events = [];
});

const local = ((url: string, init?: RequestInit) => {
  const { pathname } = new URL(url);
  return fetch(base + pathname, init);
}) as typeof fetch;

const KAUFLAND = 'https://filiale.kaufland.de/angebote/uebersicht.html';
const PAGE = '/angebote/uebersicht.html';
const LIST = '/.kloffers.storeName=DE0000.json';
const get = (more: Partial<Parameters<typeof fetchPage>[1]> = {}) =>
  fetchPage(KAUFLAND, { kind: 'page', marker: 'window.SSR[', fetch: local, ...more });

const sleep = async (ms: number) => void events.push(ms);
const kaufland = (more: Partial<VisitOptions> = {}) =>
  visitShop('kaufland', { branchCode: 'DE0000', readRobots: false, fetch: local, sleep, ...more });
const aldi = (more: Partial<VisitOptions> = {}) =>
  visitShop('aldi-nord', { readRobots: false, fetch: local, sleep, ...more });
const paths = () => log.map((r) => r.path);

describe('fetchPage', () => {
  it('has the limits of the plan', () => {
    expect(LIMITS).toEqual({ timeoutMs: 12_000, pauseMs: 5_000, maxBytes: 6_000_000, minPageBytes: 200_000 });
  });

  it('says who it is and sends nothing else of its own', async () => {
    replies[PAGE] = {};
    expect(await get()).toEqual({ text: big });
    expect(log[0]!.headers['user-agent']).toBe(USER_AGENT);
    expect(USER_AGENT).toBe('household-offer-reader/1.0 (private, non-commercial)');
    expect(log[0]!.headers).not.toHaveProperty('cookie');
    expect(log[0]!.headers).not.toHaveProperty('referer');
  });

  it.each([
    'http://filiale.kaufland.de/x',
    'https://example.test/x',
    'https://filiale.kaufland.de:8443/x',
    'https://filiale.kaufland.de.example.test/x',
  ])('asks nothing of %s', async (url) => {
    expect(await fetchPage(url, { kind: 'page', fetch: local })).toEqual({ reason: 'http' });
    expect(log).toEqual([]);
  });

  it.each([401, 403, 429])('takes %i as a refusal and asks once', async (status) => {
    replies[PAGE] = { status };
    expect(await get()).toEqual({ reason: 'refused' });
    expect(log).toHaveLength(1);
  });

  it.each([404, 500, 503])('does not retry after %i', async (status) => {
    replies[PAGE] = { status };
    expect(await get()).toEqual(status === 404 ? { reason: 'http', gone: true } : { reason: 'http' });
    expect(log).toHaveLength(1);
  });

  it('follows no redirect', async () => {
    replies[PAGE] = { status: 302, headers: { location: `${base}/elsewhere` } };
    replies['/elsewhere'] = {};
    expect(await get()).toEqual({ reason: 'http' });
    expect(paths()).toEqual([PAGE]);
  });

  it('wants HTML', async () => {
    replies[PAGE] = { type: 'application/pdf' };
    expect(await get()).toEqual({ reason: 'http' });
  });

  it.each(['Please solve the CAPTCHA', 'A challenge', 'Access Denied', 'Zugriff verweigert'])(
    'knows the bot check "%s", with any status',
    async (body) => {
      replies[PAGE] = { body };
      expect(await get()).toEqual({ reason: 'refused' });
      replies[PAGE] = { status: 503, body };
      expect(await get()).toEqual({ reason: 'refused' });
    },
  );

  it.each(['Access denied', 'Zugriff verwehrt'])(
    'takes a small page that says "%s" as a refusal, even with a data block',
    async (words) => {
      replies[PAGE] = { body: `<html><script>window.SSR['x'] = {}</script>${words}</html>` };
      expect(await get()).toEqual({ reason: 'refused' });
      replies['/angebote.html'] = { body: aldiBig };
      replies['/angebote-vorschau.html'] = { body: `<script id="__NEXT_DATA__">{}</script>${words}` };
      expect(await aldi()).toMatchObject({ second: { reason: 'refused' } });
    },
  );

  it('takes a small unknown page as a refusal only the second time', async () => {
    replies[PAGE] = { body: '<html>Wartung</html>' };
    expect(await get()).toEqual({ reason: 'tooSmall' });
    expect(await get({ smallBefore: true })).toEqual({ reason: 'refused' });
    replies[PAGE] = { body: kauflandPage([]) };
    expect(await get({ smallBefore: true })).toEqual({ reason: 'tooSmall' });
  });

  it('stops reading above 6 MB unpacked', async () => {
    const huge = Buffer.alloc(7_000_000, 'a');
    replies[PAGE] = { body: gzipSync(huge), headers: { 'content-encoding': 'gzip' } };
    expect(await get()).toEqual({ reason: 'tooLarge' });
  });

  it('gives up after its time', async () => {
    replies[PAGE] = 'hang';
    expect(await get({ timeoutMs: 100 })).toEqual({ reason: 'timeout' });
    expect(log).toHaveLength(1);
  });

  it('tells nothing of an error but its kind', async () => {
    const broken = (() => Promise.reject(new Error(`${KAUFLAND} DE0000`))) as typeof fetch;
    expect(await get({ fetch: broken })).toEqual({ reason: 'http' });
  });
});

describe('visitShop', () => {
  beforeEach(() => {
    replies = {
      [PAGE]: {},
      [LIST]: { type: 'application/json', body: '[]' },
      '/angebote.html': { body: aldiBig },
      '/angebote-vorschau.html': { body: aldiBig },
      '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /konto' },
    };
  });

  it('asks for two pages, five seconds apart, with the branch cookie only', async () => {
    const visit = await kaufland();
    expect(visit).toEqual({ robotsRead: false, first: { text: big }, second: { text: '[]' } });
    expect(events).toEqual([PAGE, 5000, LIST]);
    expect(log.map((r) => r.headers.cookie)).toEqual(['x-aem-variant=DE0000', 'x-aem-variant=DE0000']);
  });

  it('reads robots.txt first when due', async () => {
    const visit = await aldi({ readRobots: true });
    expect(visit!.robotsRead).toBe(true);
    expect(events).toEqual(['/robots.txt', 5000, '/angebote.html', 5000, '/angebote-vorschau.html']);
    expect(log.every((r) => r.headers.cookie === undefined)).toBe(true);
  });

  it('really waits between two requests', { timeout: 10_000 }, async () => {
    const times: number[] = [];
    const timed = ((url: string, init?: RequestInit) => {
      times.push(performance.now());
      return local(url, init);
    }) as typeof fetch;
    await visitShop('aldi-nord', { readRobots: false, fetch: timed });
    expect(times[1]! - times[0]!).toBeGreaterThan(4_990);
  });

  it.each([undefined, null, '', '0000', 'DE000', 'DE00000', 'DE0000\r\nx'])(
    'asks nothing of Kaufland without a branch code: %j',
    async (branchCode) => {
      expect(await kaufland({ branchCode: branchCode ?? null, readRobots: true })).toBeNull();
      expect(log).toEqual([]);
    },
  );

  it.each<[string, Reply]>([
    ['403', { status: 403 }],
    ['500', { status: 500 }],
    ['a captcha', { body: 'captcha' }],
    ['a redirect', { status: 301, headers: { location: '/x' } }],
  ])('asks for no second page after %s', async (_, reply) => {
    replies[PAGE] = reply;
    const visit = await kaufland();
    expect(visit!.second).toBeNull();
    expect(paths()).toEqual([PAGE]);
  });

  it('keeps the first page where the second fails', async () => {
    replies['/angebote-vorschau.html'] = { status: 500 };
    expect(await aldi()).toMatchObject({ first: { text: aldiBig }, second: { reason: 'http' } });
    replies[LIST] = { status: 429 };
    expect(await kaufland()).toMatchObject({ first: { text: big }, second: { reason: 'refused' } });
    expect(log).toHaveLength(4);
  });

  it.each<[string, Reply, string]>([
    ['a ban', { type: 'text/plain', body: 'User-agent: *\nDisallow: /angebote' }, 'robots'],
    [
      'a ban of the second page',
      { type: 'text/plain', body: 'User-agent: *\nDisallow: /angebote-v' },
      'robots',
    ],
    ['403', { status: 403 }, 'refused'],
    ['500', { status: 500, type: 'text/plain' }, 'http'],
    ['a redirect', { status: 301, headers: { location: '/x' } }, 'http'],
    ['a web page instead', { body: '<html>' }, 'robotsUnread'],
  ])('stops before the pages on %s for robots.txt', async (_, reply, reason) => {
    replies['/robots.txt'] = reply;
    expect(await aldi({ readRobots: true })).toMatchObject({ first: { reason }, second: null });
    expect(paths()).toEqual(['/robots.txt']);
  });

  it('takes a missing robots.txt as no rules', async () => {
    delete replies['/robots.txt'];
    replies['/robots.txt'] = { status: 404 };
    expect(await aldi({ readRobots: true })).toMatchObject({ first: { text: aldiBig } });
    expect(log).toHaveLength(3);
  });
});

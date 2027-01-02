// The offer job against the database of the test and a server on this machine that
// stands in for the shops. Every page is invented.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays } from '../../src/domain/dates.ts';
import { rowId } from '../../src/sync/ids.ts';
import type { Chain } from '../offers/fetch.ts';
import { runOfferJob } from '../offers/job.ts';
import { calendarWeek } from '../offers/offer.ts';
import {
  aldiPage,
  aldiProduct,
  kauflandOffer,
  kauflandPage,
  pennyPage,
  pennyProduct,
} from '../offers/testing/pages.ts';
import { asService, rows } from './harness.ts';
import { contents, prepare, push, sent, stamp, world, type Prepared, type World } from './world.ts';

const HTML = 'text/html; charset=utf-8';
const FILLER = 250_000;

const { monday } = calendarWeek(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format());
const saturday = addDays(monday, 5);
const week = { validFrom: monday, validThrough: saturday };

const pennyProducts = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    pennyProduct({ name: `MUSTERHOF Testware ${i}`, url: `https://shop.test/ware-${i}`, ...week }),
  );
const penny = (n = 45) => pennyPage([{ name: 'Kühlregal', products: pennyProducts(n) }], FILLER);
const aldi = (which: 'current' | 'next', n = 45) => {
  const first = which === 'current' ? monday : addDays(monday, 7);
  const products = Array.from({ length: n }, (_, i) =>
    aldiProduct({
      objectID: `${which === 'current' ? 1 : 2}${1000 + i}`,
      validFrom: first,
      validUntil: addDays(first, 5),
    }),
  );
  const day = { startDate: first, endDate: addDays(first, 5), sections: [{ title: 'Getränke', products }] };
  return aldiPage(which, [day], FILLER);
};
const kaufland = kauflandPage(
  [
    {
      name: '03_Molkerei',
      offers: Array.from({ length: 45 }, (_, i) =>
        kauflandOffer({ offerId: `TEST-${i}`, klNr: String(i + 1), salesFrom: monday, salesTo: saturday }),
      ),
    },
  ],
  FILLER,
);

type Reply = { status?: number; type?: string; body?: string };
let replies: Record<string, Reply> = {};
let asked: string[] = [];
let base = '';

const server = createServer((request, response) => {
  asked.push(request.url!);
  const reply = replies[request.url!] ?? { status: 404, body: 'nothing' };
  response.writeHead(reply.status ?? 200, { 'content-type': reply.type ?? HTML });
  response.end(reply.body ?? '');
});
const local = ((url: string, init?: RequestInit) =>
  fetch(base + new URL(url).pathname, init)) as typeof fetch;

let prepared: Prepared;
beforeAll(async () => {
  prepared = await prepare();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  replies = { '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /konto' } };
  asked = [];
});

interface Shop {
  enabled?: boolean;
  reader?: 'auto' | 'manual';
  branch_code?: string | null;
}

/** The sample household without its offers, with one shop more. */
async function withShop<T>(chain: Chain, shop: Shop, fn: (j: Job) => Promise<T>): Promise<T> {
  const w = await world(prepared);
  try {
    for (const table of ['offers', 'offer_coverage', 'offer_sources']) {
      await w.db.query(`delete from public.${table}`);
    }
    const columns = {
      slug: chain,
      name: 'Testladen',
      enabled: true,
      reader: 'auto',
      branch_code: null,
      has_card: false,
      has_app: false,
      resumed_at: null,
      ...shop,
    };
    const [old] = await rows<{ id: string }>(
      w.db,
      'select id from public.chains where household_id = $1 and slug = $2',
      [w.home, chain],
    );
    const id = old?.id ?? rowId('chains', { slug: chain });
    const made = sent('chains', id, columns, ['name', 'enabled', 'branch', 'cards', 'resumed'], stamp());
    expect((await push(w.db, w.a, [made])).rejected).toEqual([]);
    return await fn(job(w, chain, id));
  } finally {
    await w.db.close();
  }
}

type Job = ReturnType<typeof job>;

function job(w: World, chain: Chain, id: string) {
  const lines: string[] = [];
  // one connection: statements wait for each other, as two programs would at the lock
  let last: Promise<unknown> = Promise.resolve();
  const query = <R>(sql: string, params?: unknown[]): Promise<R[]> => {
    const next = last.then(() => asService(w.db, null, () => rows<R>(w.db, sql, params), 'caveshop_offers'));
    last = next.catch(() => {});
    return next;
  };
  const table = async (name: string) =>
    ((await contents(w.db, w.home))[name] as Record<string, unknown>[]).filter((r) => r.chain === chain);
  return {
    lines,
    table,
    /** The other household with the same shop. */
    join: async () => {
      const columns = { slug: chain, name: 'Testladen', enabled: true, reader: 'auto' };
      const rest = { branch_code: null, has_card: false, has_app: false, resumed_at: null };
      const made = sent('chains', id, { ...columns, ...rest }, ['name', 'enabled', 'branch'], stamp());
      expect((await push(w.db, w.c, [made])).rejected).toEqual([]);
    },
    others: async (name: string) =>
      ((await contents(w.db, w.other))[name] as Record<string, unknown>[]).filter((r) => r.chain === chain),
    source: async () => (await table('offer_sources'))[0],
    run: (sleep: () => Promise<unknown> = async () => {}) =>
      runOfferJob(chain, { query, fetch: local, sleep, log: (line) => lines.push(line) }),
    /** As if the last try had been long ago and had failed. */
    later: () =>
      w.db.query(
        "update public.offer_sources set last_try = '2026-01-01T05:00:00.000Z', failures = 1 where chain = $1",
        [chain],
      ),
    /** "Turn on again", as a phone sends it. */
    resume: async () => {
      const columns = { slug: chain, resumed_at: '2026-06-01T00:00:00.000Z' };
      const turned = sent('chains', id, columns, ['resumed'], stamp(Date.now() - 1_000));
      expect((await push(w.db, w.a, [turned])).rejected).toEqual([]);
    },
  };
}

describe('the offer job', () => {
  it('stores the offers of a page, once a day, and reads robots.txt once a week', () =>
    withShop('penny', {}, async (j) => {
      replies['/angebote'] = { body: penny() };
      await j.run();
      expect(asked).toEqual(['/robots.txt', '/angebote']);
      expect(await j.table('offers')).toHaveLength(45);
      expect(await j.source()).toMatchObject({ state: 'ok', reason: null, failures: 0, food_count: 45 });
      expect(new Set((await j.table('offer_coverage')).map((c) => c.status))).toEqual(new Set(['partial']));
      expect(j.lines).toEqual([expect.stringMatching(/^penny ok food=45 offers=45 ms=\d+$/)]);

      await j.run();
      expect(asked).toHaveLength(2);
      expect(j.lines.at(-1)).toBe('penny not due');

      await j.later();
      await j.run();
      expect(asked).toEqual(['/robots.txt', '/angebote', '/angebote']);
    }));

  it('asks a shop once for all households', () =>
    withShop('penny', {}, async (j) => {
      await j.join();
      replies['/angebote'] = { body: penny() };
      await j.run();
      expect(asked).toEqual(['/robots.txt', '/angebote']);
      expect(await j.table('offers')).toHaveLength(45);
      expect(await j.others('offers')).toHaveLength(45);
    }));

  it('asks a shop that refused for no household', () =>
    withShop('penny', {}, async (j) => {
      replies['/robots.txt'] = { status: 403 };
      await j.run();
      await j.join();
      await j.later();
      await j.run();
      expect(asked).toEqual(['/robots.txt']);
      expect(await j.others('offer_sources')).toEqual([]);
    }));

  it('stores one refusal for every household that was due', () =>
    withShop('penny', {}, async (j) => {
      await j.join();
      replies['/angebote'] = { status: 403 };
      await j.run();
      expect(asked).toEqual(['/robots.txt', '/angebote']);
      expect(await j.source()).toMatchObject({ state: 'refused' });
      expect(await j.others('offer_sources')).toMatchObject([{ state: 'refused' }]);
    }));

  it('asks once where two start at the same time', () =>
    withShop('penny', {}, async (j) => {
      replies['/angebote'] = { body: penny() };
      await Promise.all([j.run(), j.run()]);
      expect(asked).toEqual(['/robots.txt', '/angebote']);
    }));

  it('keeps the try of a run that died and does not repeat it that day', () =>
    withShop('penny', {}, async (j) => {
      await expect(j.run(() => Promise.reject(new Error('gone')))).rejects.toThrow('gone');
      expect(await j.source()).toMatchObject({ state: 'failed', reason: 'interrupted', failures: 1 });
      await j.run();
      expect(asked).toEqual(['/robots.txt']);
    }));

  it.each<[string, Record<string, Reply>, string, string[]]>([
    ['403 on the page', { '/angebote': { status: 403 } }, 'refused', ['/robots.txt', '/angebote']],
    [
      'a ban in robots.txt',
      { '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /' } },
      'robots',
      ['/robots.txt'],
    ],
  ])('switches the shop off after %s until it is turned on again', (_, replied, reason, paths) =>
    withShop('penny', {}, async (j) => {
      Object.assign(replies, replied);
      await j.run();
      expect(asked).toEqual(paths);
      expect(await j.source()).toMatchObject({
        state: 'refused',
        reason,
        robots_at: reason === 'robots' ? null : expect.any(String),
      });
      await j.later();
      await j.run();
      expect(asked).toEqual(paths);

      await j.resume();
      replies = { '/angebote': { body: penny() }, '/robots.txt': { type: 'text/plain', body: '' } };
      await j.run();
      expect(await j.source()).toMatchObject({ state: 'ok' });
    }),
  );

  it.each<[string, Shop]>([
    ['a shop that is switched off', { enabled: false }],
    ['a shop whose offers are typed', { reader: 'manual' }],
  ])('asks nothing for %s', (_, shop) =>
    withShop('penny', shop, async (j) => {
      await j.run();
      expect(asked).toEqual([]);
      expect(await j.source()).toBeUndefined();
    }),
  );

  it('stores nothing of a page with too little on it and keeps what is there', () =>
    withShop('penny', {}, async (j) => {
      replies['/angebote'] = { body: penny() };
      await j.run();
      const before = await j.table('offers');
      await j.later();
      replies['/angebote'] = { body: penny(3) };
      await j.run();
      expect(await j.source()).toMatchObject({ state: 'failed', reason: 'tooFew', food_count: 45 });
      expect(await j.table('offers')).toEqual(before);
    }));

  it('reads both pages of Aldi', () =>
    withShop('aldi-nord', {}, async (j) => {
      replies['/angebote.html'] = { body: aldi('current') };
      replies['/angebote-vorschau.html'] = { body: aldi('next') };
      await j.run();
      expect(await j.table('offers')).toHaveLength(90);
      expect(await j.source()).toMatchObject({ state: 'ok', reason: null, food_count: 45 });
    }));

  it.each<[string, Reply, string, string, number]>([
    ['fails', { status: 500 }, 'ok', 'preview', 45],
    ['is not a page', { body: ' '.repeat(FILLER) }, 'ok', 'preview', 45],
    ['is refused', { status: 429 }, 'refused', 'refused', 0],
  ])('where the preview %s', (_, reply, state, reason, stored) =>
    withShop('aldi-nord', {}, async (j) => {
      replies['/angebote.html'] = { body: aldi('current') };
      replies['/angebote-vorschau.html'] = reply;
      await j.run();
      expect(await j.source()).toMatchObject({ state, reason });
      expect(await j.table('offers')).toHaveLength(stored);
    }),
  );

  it('asks nothing of Kaufland without a branch', () =>
    withShop('kaufland', {}, async (j) => {
      await j.run();
      expect(asked).toEqual([]);
      expect(await j.source()).toBeUndefined();
    }));

  it.each<[string, Reply, string, number]>([
    ['is missing', { status: 500 }, 'ok', 45],
    ['is refused', { status: 403 }, 'refused', 0],
  ])('where the branch list of Kaufland %s', (_, reply, state, stored) =>
    withShop('kaufland', { branch_code: 'DE0000' }, async (j) => {
      replies['/angebote/uebersicht.html'] = { body: kaufland };
      replies['/.kloffers.storeName=DE0000.json'] = reply;
      await j.run();
      expect(await j.source()).toMatchObject({ state });
      expect(await j.table('offers')).toHaveLength(stored);
      expect(j.lines.join()).not.toMatch(/DE0000|https|Test/);
    }),
  );
});

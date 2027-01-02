// The price job against the database of the test and a server on this machine that
// stands in for the shop. Every page is invented.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rowId } from '../../src/sync/ids.ts';
import { runOfferJob } from '../offers/job.ts';
import { runPriceJob } from '../offers/prices.ts';
import { productPage, rangeHit, rangePage } from '../offers/testing/pages.ts';
import { knownProducts } from '../../src/prices/known.ts';
import { asService, rows } from './harness.ts';
import { contents, prepare, push, sent, stamp, world, type Prepared, type World } from './world.ts';

const HTML = 'text/html; charset=utf-8';
const FILLER = 150_000;
const SITEMAP = '/sitemaps/.aldi-nord-sitemap-pages.xml';
const PAGES = Array.from({ length: 24 }, (_, i) => `/sortiment/vorraete/test-${i}.html`);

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

const robots = { type: 'text/plain', body: 'User-agent: *\nDisallow: /konto' };
const sitemap = {
  type: 'application/xml',
  body: [...PAGES, '/sortiment/haushalt/putzen.html']
    .map((path) => `<url><loc>https://www.aldi-nord.de${path}</loc></url>`)
    .join(''),
};
/** Every page with `each` products of its own, and one that stands on all of them. */
function serve(each = 20) {
  replies = { '/robots.txt': robots, [SITEMAP]: sitemap };
  PAGES.forEach((path, page) => {
    const own = Array.from({ length: each }, (_, i) => rangeHit({ objectID: `${page * 100 + i}` }));
    replies[path] = { body: rangePage([rangeHit({ objectID: '999999' }), ...own], FILLER) };
  });
}
beforeEach(() => {
  asked = [];
  serve();
});

async function withShop(fn: (j: Job) => Promise<void>): Promise<void> {
  const w = await world(prepared);
  try {
    for (const table of ['offer_sources', 'shop_prices']) await w.db.query(`delete from public.${table}`);
    const columns = {
      slug: 'aldi-nord',
      name: 'Testladen',
      enabled: true,
      reader: 'auto',
      branch_code: null,
      has_card: false,
      has_app: false,
      resumed_at: null,
    };
    const [old] = await rows<{ id: string }>(
      w.db,
      "select id from public.chains where household_id = $1 and slug = 'aldi-nord'",
      [w.home],
    );
    const id = old?.id ?? rowId('chains', { slug: 'aldi-nord' });
    const made = sent('chains', id, columns, ['name', 'enabled', 'branch', 'cards', 'resumed'], stamp());
    expect((await push(w.db, w.a, [made])).rejected).toEqual([]);
    await fn(job(w));
  } finally {
    await w.db.close();
  }
}

type Job = ReturnType<typeof job>;

function job(w: World) {
  const lines: string[] = [];
  const pauses: number[] = [];
  const query = <R>(sql: string, params?: unknown[]): Promise<R[]> =>
    asService(w.db, null, () => rows<R>(w.db, sql, params), 'caveshop_offers');
  const options = {
    query,
    fetch: local,
    sleep: async (ms: number) => void pauses.push(ms),
    log: (line: string) => lines.push(line),
  };
  const table = async (name: string) => (await contents(w.db, w.home))[name] as Record<string, unknown>[];
  return {
    lines,
    pauses,
    prices: () => table('shop_prices'),
    source: async () => (await table('offer_sources')).find((s) => s.chain === 'aldi-nord'),
    run: () => runPriceJob(options),
    offers: () => runOfferJob('aldi-nord', options),
    /** As if the tries had been long ago. */
    later: () => w.db.query("update private.offer_runs set at = at - interval '10 days'"),
  };
}

describe('the price job', () => {
  it(
    'reads robots.txt, the sitemap and the food pages, six seconds apart, once a week',
    () =>
      withShop(async (j) => {
        await j.run();
        expect(asked.slice(0, 26)).toEqual(['/robots.txt', SITEMAP, ...PAGES]);
        expect(new Set(j.pauses)).toEqual(new Set([6_000]));
        expect(await j.prices()).toHaveLength(24 * 20 + 1);
        expect((await j.prices())[0]).toMatchObject({ chain: 'aldi-nord', price_cents: 100 });
        await j.run();
        expect(asked.filter((path) => !path.startsWith('/produkt/'))).toHaveLength(26);
        expect(j.lines).toEqual(['aldi-nord prices ok pages=24 products=481', 'aldi-nord prices not due']);
      }),
    60_000,
  );

  it(
    'deletes nothing when the range has far fewer products all at once',
    () =>
      withShop(async (j) => {
        await j.run();
        await j.later();
        serve(13);
        await j.run();
        expect(j.lines.at(-1)).toBe('aldi-nord prices tooFew pages=24 products=313');
        const prices = await j.prices();
        expect(prices).toHaveLength(481);
        expect(prices.some((p) => p.deleted)).toBe(false);
      }),
    60_000,
  );

  it(
    'stops at the first refusal, and the offer job asks nothing either',
    () =>
      withShop(async (j) => {
        replies[PAGES[2]!] = { status: 403 };
        await j.run();
        expect(asked).toEqual(['/robots.txt', SITEMAP, ...PAGES.slice(0, 3)]);
        expect(await j.source()).toMatchObject({ state: 'refused', reason: 'refused' });
        expect(await j.prices()).toEqual([]);
        await j.later();
        asked = [];
        await j.run();
        await j.offers();
        expect(asked).toEqual([]);
      }),
    60_000,
  );

  it(
    'asks then for single pages of listed foods that are still missing, at most 40',
    () =>
      withShop(async (j) => {
        const [articleNo, name, salesUnit, , , , page] = knownProducts.find(
          (entry) => entry[3] === 'beer' && entry[6],
        )!;
        const hit = rangeHit({ objectID: articleNo, name, salesUnit, price: 0.6 });
        replies[`/produkt/${page}.html`] = { body: productPage(hit, FILLER) };
        await j.run();
        const single = asked.filter((path) => path.startsWith('/produkt/'));
        expect(single).toContain(`/produkt/${page}.html`);
        expect(single.length).toBeLessThanOrEqual(40);
        // the pages that are gone are passed over
        expect(await j.prices()).toContainEqual(
          expect.objectContaining({ article_no: articleNo, price_cents: 60 }),
        );
      }),
    60_000,
  );

  it(
    'asks for nothing that robots.txt forbids',
    () =>
      withShop(async (j) => {
        replies['/robots.txt'] = { type: 'text/plain', body: 'User-agent: *\nDisallow: /sortiment/' };
        await j.run();
        expect(asked).toEqual(['/robots.txt', SITEMAP]);
        expect(await j.source()).toMatchObject({ state: 'refused', reason: 'robots' });
      }),
    60_000,
  );
});

// One weekly run for the prices a shop publishes: robots.txt, the sitemap, then the
// category pages of food. The offer job's limits; nothing after a refusal.
import { addDays } from '../../src/domain/dates.ts';
import type { DateStr } from '../../src/domain/types.ts';
import { fetchPage, type Answer, type FetchOptions } from './fetch.ts';
import type { JobOptions } from './job.ts';
import { ReadError, type Reason } from './offer.ts';
import { readRange, type RangeProduct, type RangeResult } from './range.ts';
import { isRobotsFile, mayFetch } from './robots.ts';

const CHAIN = 'aldi-nord';
const HOST = 'www.aldi-nord.de';
const SITEMAP = '/sitemaps/.aldi-nord-sitemap-pages.xml';
const GROUPS =
  'backwaren-aufstriche-cerealien|fisch-meeresfruechte|fleisch-wurst|milchprodukte|obst-gemuese|' +
  'snacks-suessigkeiten|vorraete';
const PAGE = new RegExp(
  // whatever host the sitemap names, the path is only ever asked of the shop's own
  String.raw`<loc>https://[a-z.-]{1,40}(/sortiment/(?:${GROUPS})/[a-z0-9-]{1,80}\.html)</loc>`,
  'g',
);

export const PRICE_LIMITS = {
  pauseMs: 6_000,
  minPageBytes: 100_000,
  pages: 50, // there are some 43
  fewestPages: 20,
  failedPages: 3,
  fewestProducts: 300,
};
const DAYS = 7;

interface Config {
  household_id: string;
  enabled: boolean;
  refused: boolean;
  state: 'ok' | 'failed' | 'refused' | null;
  last_try: string | null;
  failures: number;
  product_counts: number[];
}

interface Run {
  state: 'ok' | 'failed' | 'refused';
  reason: Reason | null;
  products: RangeProduct[];
  counts: Record<string, number>;
}

const berlin = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** A week after a good run; a day after a failure, but not more than twice. */
function isDue({ state, last_try, failures }: Config, today: DateStr): boolean {
  if (last_try === null) return true;
  const wait = state !== 'ok' && failures < 3 ? 1 : DAYS;
  return addDays(berlin.format(new Date(last_try)), wait) <= today;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function runPriceJob(options: JobOptions): Promise<void> {
  const { query, log, now = () => new Date() } = options;
  const configs = await query<Config>('select * from private.price_job_config() where chain = $1', [CHAIN]);
  let ran = false;
  for (const config of configs) {
    if (!config.enabled || config.refused || !isDue(config, berlin.format(now()))) continue;
    const [begun] = await query<{ begun: boolean }>('select private.begin_price_run($1, $2) as begun', [
      config.household_id,
      CHAIN,
    ]);
    if (!begun?.begun) continue;
    ran = true;
    const run = await visit(options, config.product_counts);
    await query('select private.replace_shop_prices($1, $2, $3)', [
      config.household_id,
      CHAIN,
      JSON.stringify(run),
    ]);
    const { products = 0, pages = 0 } = run.counts;
    log(`${CHAIN} prices ${run.reason ?? 'ok'} pages=${pages} products=${products}`);
  }
  if (!ran) log(`${CHAIN} prices not due`);
}

const failed = (reason: Reason, counts: Record<string, number> = {}): Run => ({
  state: reason === 'refused' || reason === 'robots' ? 'refused' : 'failed',
  reason,
  products: [],
  counts,
});

async function visit(options: JobOptions, before: number[]): Promise<Run> {
  const { sleep = wait } = options;
  let requests = 0;
  const get = async (
    path: string,
    more: Pick<FetchOptions, 'kind' | 'marker' | 'minBytes'>,
  ): Promise<Answer> => {
    if (requests++ > 0) await sleep(PRICE_LIMITS.pauseMs);
    return fetchPage(`https://${HOST}${path}`, {
      ...more,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
  };

  const robots = await get('/robots.txt', { kind: 'robots' });
  if ('reason' in robots) return failed(robots.reason);
  if (!isRobotsFile(robots.text)) return failed('robotsUnread');
  if (!mayFetch(robots.text, SITEMAP)) return failed('robots');
  const sitemap = await get(SITEMAP, { kind: 'sitemap' });
  if ('reason' in sitemap) return failed(sitemap.reason);
  const paths = [...new Set([...sitemap.text.matchAll(PAGE)].map((match) => match[1]!))];
  if (paths.length < PRICE_LIMITS.fewestPages || paths.length > PRICE_LIMITS.pages) return failed('noData');
  if (!paths.every((path) => mayFetch(robots.text, path))) return failed('robots');

  const products = new Map<string, RangeProduct>();
  const counts = { pages: 0, seasonal: 0, offerOnly: 0, noPrice: 0, noPack: 0, badItems: 0, seen: 0 };
  let failures = 0;
  for (const path of paths) {
    const answer = await get(path, {
      kind: 'page',
      marker: '__NEXT_DATA__',
      minBytes: PRICE_LIMITS.minPageBytes,
    });
    let page: RangeResult | Reason;
    if ('reason' in answer) page = answer.reason;
    else {
      try {
        page = readRange(answer.text);
      } catch (error) {
        if (!(error instanceof ReadError)) throw error;
        page = error.reason;
      }
    }
    if (typeof page === 'string') {
      if (page === 'refused' || ++failures > PRICE_LIMITS.failedPages) return failed(page, counts);
      continue;
    }
    counts.pages++;
    for (const key of ['seasonal', 'offerOnly', 'noPrice', 'noPack', 'badItems', 'seen'] as const)
      counts[key] += page[key];
    for (const product of page.products) products.set(product.articleNo, product);
  }

  const all = { ...counts, products: products.size };
  if (counts.badItems * 10 > counts.seen) return failed('badItems', all);
  // against what a good run found before: half a range is a damaged one
  const usual = [...before].sort((a, b) => a - b)[before.length >> 1] ?? 0;
  if (products.size < Math.max(PRICE_LIMITS.fewestProducts, usual * 0.7)) return failed('tooFew', all);
  return { state: 'ok', reason: null, products: [...products.values()], counts: all };
}

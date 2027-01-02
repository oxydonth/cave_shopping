// One weekly run for the prices a shop publishes: robots.txt, the sitemap, then the
// category pages of food, then single pages of listed products whose food is still
// missing. The offer job's limits; nothing after a refusal.
import { addDays } from '../../src/domain/dates.ts';
import type { DateStr } from '../../src/domain/types.ts';
import { knownFoods, knownProducts } from '../../src/prices/known.ts';
import { fetchPage, wait, type Answer, type FetchOptions } from './fetch.ts';
import type { JobOptions } from './job.ts';
import { ReadError, type Reason } from './offer.ts';
import { readProductPage, readRange, type RangeProduct, type RangeResult } from './range.ts';
import { refusalHolds } from './refusal.ts';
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
  minProductBytes: 50_000,
  pages: 50, // there are some 43
  singlePages: 40,
  fewestPages: 20,
  failedPages: 3,
  fewestProducts: 300,
  // A run is not believed where many known articles jump at once. Of 827 products on the
  // saved pages 34 were reduced; for 4 the old price was more than 1.5 times the new one,
  // for none twice. So such a jump is rare, and one of five times is a fault.
  jump: 1.5,
  jumpedShare: 0.05,
  jumped: 3, // so few are let through whatever the share
  wildJump: 5,
  wild: 2,
};
const DAYS = 7;

interface Config {
  household_id: string;
  enabled: boolean;
  refused: boolean;
  state: 'ok' | 'failed' | 'refused' | 'jumped' | null;
  last_try: string | null;
  refused_at: string | null;
  resumed_at: string | null;
  held: Record<string, number>; // cents by article, as stored in the last weeks
  failures: number;
  product_counts: number[];
}

interface Run {
  state: 'ok' | 'failed' | 'refused' | 'jumped';
  reason: Reason | 'jumped' | null;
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

export async function runPriceJob(options: JobOptions): Promise<void> {
  const { query, log, now = () => new Date() } = options;
  const configs = await query<Config>('select * from private.price_job_config() where chain = $1', [CHAIN]);
  const held = refusalHolds(configs.map((c) => ({ refusedAt: c.refused_at, resumedAt: c.resumed_at })));
  const due: Config[] = [];
  for (const config of held ? [] : configs) {
    if (!config.enabled || config.refused || !isDue(config, berlin.format(now()))) continue;
    const [begun] = await query<{ begun: boolean }>('select private.begin_price_run($1, $2) as begun', [
      config.household_id,
      CHAIN,
    ]);
    if (begun?.begun) due.push(config);
  }
  if (due.length === 0) return log(`${CHAIN} prices not due`);

  // one visit for all households
  const visited = await visit(options);
  for (const config of due) {
    const run = judge(visited, config);
    await query('select private.replace_shop_prices($1, $2, $3)', [
      config.household_id,
      CHAIN,
      JSON.stringify(run),
    ]);
    const { products = 0, pages = 0 } = run.counts;
    log(`${CHAIN} prices ${run.reason ?? 'ok'} pages=${pages} products=${products}`);
  }
}

/** A run that is sound in itself against what the household holds. */
function judge(run: Run, { product_counts, held }: Config): Run {
  if (run.state !== 'ok') return run;
  const found = run.counts.products ?? 0;
  // against what a good run found before: half a range is a damaged one
  const usual = [...product_counts].sort((a, b) => a - b)[product_counts.length >> 1] ?? 0;
  if (found < usual * 0.7) return failed('tooFew', run.counts);
  const ratios = run.products.flatMap((p) => {
    const before = held[p.articleNo];
    return before ? [Math.max(before / p.priceCents, p.priceCents / before)] : [];
  });
  const jumped = ratios.filter((r) => r > PRICE_LIMITS.jump).length;
  const wild = ratios.filter((r) => r >= PRICE_LIMITS.wildJump).length;
  const most = Math.max(PRICE_LIMITS.jumped, PRICE_LIMITS.jumpedShare * ratios.length);
  if (wild > PRICE_LIMITS.wild || jumped > most)
    return { state: 'jumped', reason: 'jumped', products: [], counts: run.counts };
  return run;
}

const failed = (reason: Reason, counts: Record<string, number> = {}): Run => ({
  state: reason === 'refused' || reason === 'robots' ? 'refused' : 'failed',
  reason,
  products: [],
  counts,
});

async function visit(options: JobOptions): Promise<Run> {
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
  const counts = {
    pages: 0,
    seasonal: 0,
    offerOnly: 0,
    noPrice: 0,
    noPack: 0,
    badItems: 0,
    seen: 0,
    baseChecked: 0,
    baseAgreed: 0,
  };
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
    for (const key of Object.keys(counts) as (keyof typeof counts)[])
      if (key !== 'pages') counts[key] += page[key];
    for (const product of page.products) products.set(product.articleNo, product);
  }

  // what our list knows only from its own page, for foods no category page had
  const found = new Set(
    [...products.values()].flatMap((product) => knownFoods({ ...product, chain: CHAIN }) ?? []),
  );
  const single = knownProducts
    .flatMap(([, , , food, , , page]) =>
      page && [food ?? []].flat().some((id) => !found.has(id)) ? [`/produkt/${page}.html`] : [],
    )
    .filter((path) => mayFetch(robots.text, path))
    .slice(0, PRICE_LIMITS.singlePages);
  const extra: RangeProduct[] = [];
  let lost = 0;
  for (const path of single) {
    const answer = await get(path, {
      kind: 'page',
      marker: '__NEXT_DATA__',
      minBytes: PRICE_LIMITS.minProductBytes,
    });
    if ('reason' in answer) {
      if (answer.reason === 'refused') return failed('refused', counts);
      // a product may be gone; a server that keeps failing is left alone
      if (!answer.gone && ++lost > PRICE_LIMITS.failedPages) break;
      continue;
    }
    try {
      extra.push(...readProductPage(answer.text).products);
    } catch (error) {
      if (!(error instanceof ReadError)) throw error;
    }
  }

  const all = { ...counts, products: products.size, single: extra.length };
  if (counts.badItems * 10 > counts.seen) return failed('badItems', all);
  // as the offer job: too many prices that do not fit their pack
  if (counts.baseChecked >= 20 && counts.baseAgreed < 0.9 * counts.baseChecked)
    return failed('badPrices', all);
  if (products.size < PRICE_LIMITS.fewestProducts) return failed('tooFew', all);
  for (const product of extra) products.set(product.articleNo, product);
  return { state: 'ok', reason: null, products: [...products.values()], counts: all };
}

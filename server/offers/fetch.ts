// The only file of the job that uses the network. One request per page, five seconds
// apart, no retry, no redirect, no cookie but the branch, and nothing after a refusal.
import type { Reason } from './offer.ts';
import { AGENT_NAME, isRobotsFile, mayFetch } from './robots.ts';

export const USER_AGENT = `${AGENT_NAME}/1.0 (private, non-commercial)`;
export const LIMITS = { timeoutMs: 12_000, pauseMs: 5_000, maxBytes: 6_000_000, minPageBytes: 200_000 };

const SHOPS = {
  kaufland: { host: 'filiale.kaufland.de', marker: 'window.SSR[' },
  'aldi-nord': { host: 'www.aldi-nord.de', marker: '__NEXT_DATA__' },
  penny: { host: 'www.penny.de', marker: 'application/ld+json' },
};
export type Chain = keyof typeof SHOPS;
export const isChain = (name: unknown): name is Chain =>
  typeof name === 'string' && Object.hasOwn(SHOPS, name);

const HOSTS = Object.values(SHOPS).map((shop) => shop.host);
const BOT_CHECK = /captcha|challenge|access (?:denied|refused)|zugriff (?:verweigert|abgelehnt|verwehrt)/i;

export type Answer = { text: string } | { reason: Reason; gone?: boolean }; // gone: no such page

export interface FetchOptions {
  kind: 'page' | 'list' | 'robots' | 'sitemap';
  minBytes?: number; // of a page, where it is not an offers page
  marker?: string; // what a page with data holds
  cookie?: string;
  smallBefore?: boolean; // the last run ended with 'tooSmall'
  fetch?: typeof fetch; // tests send the request to their own server
  timeoutMs?: number;
}

const TYPES = { page: 'text/html', list: 'json', robots: 'text/plain', sitemap: 'xml' };

/** One request. A failure is a reason and nothing else: no address and no error text. */
export async function fetchPage(url: string, options: FetchOptions): Promise<Answer> {
  const { kind, marker, cookie, smallBefore, timeoutMs = LIMITS.timeoutMs } = options;
  const address = new URL(url);
  if (address.protocol !== 'https:' || !HOSTS.includes(address.hostname) || address.port !== '')
    return { reason: 'http' };

  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await (options.fetch ?? fetch)(url, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': USER_AGENT, ...(cookie ? { cookie } : {}) },
    });
    const { status } = response;
    if (status === 401 || status === 403 || status === 429) {
      await response.body?.cancel();
      return { reason: 'refused' };
    }
    if (kind === 'robots' && status === 404) {
      await response.body?.cancel();
      return { text: '' };
    }

    const bytes = await readAtMost(response, LIMITS.maxBytes);
    if (bytes === null) return { reason: 'tooLarge' };
    const text = new TextDecoder().decode(bytes);
    const type = response.headers.get('content-type') ?? '';
    const isHtml = type.includes('text/html');
    const hasData = marker !== undefined && text.includes(marker);
    // a small page is no page with data, even with a data block in it, as an error page may have
    const small = kind === 'page' && bytes.length < (options.minBytes ?? LIMITS.minPageBytes);
    if (isHtml && (!hasData || small) && BOT_CHECK.test(text)) return { reason: 'refused' };
    if (kind === 'robots' && status === 200 && isHtml && text.trim() !== '')
      return { reason: 'robotsUnread' };
    if (status === 404 || status === 410) return { reason: 'http', gone: true };
    if (status !== 200 || !type.includes(TYPES[kind])) return { reason: 'http' };
    if (small) {
      // a small page without data twice in a row is taken as a refusal
      return { reason: !hasData && smallBefore ? 'refused' : 'tooSmall' };
    }
    return { text };
  } catch {
    return { reason: signal.aborted ? 'timeout' : 'http' };
  }
}

// the bytes as unpacked; reading stops at the limit
async function readAtMost(response: Response, limit: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body ?? []) {
    size += part.length;
    if (size > limit) return null; // leaving the loop cancels the stream
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export interface VisitOptions {
  branchCode?: string | null; // Kaufland only
  readRobots: boolean;
  smallBefore?: boolean;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<unknown>;
  timeoutMs?: number;
}

export interface Visit {
  robotsRead: boolean;
  first: Answer; // the offers page of this week
  second: Answer | null; // Kaufland's branch list or Aldi's preview; null if it was not asked for
}

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * The requests of one run for one chain: robots.txt if due and the chain's one or two
 * pages. Returns null, without a request, for Kaufland without a branch code.
 */
export async function visitShop(chain: Chain, options: VisitOptions): Promise<Visit | null> {
  const { readRobots, smallBefore = false, sleep = wait } = options;
  const code = options.branchCode ?? '';
  if (chain === 'kaufland' && !/^DE\d{4}$/.test(code)) return null;
  const { marker } = SHOPS[chain];
  const host = `https://${SHOPS[chain].host}`;
  const paths = {
    kaufland: ['/angebote/uebersicht.html', `/.kloffers.storeName=${code}.json`],
    'aldi-nord': ['/angebote.html', '/angebote-vorschau.html'],
    penny: ['/angebote'],
  }[chain];
  const [first, second] = paths;

  let requests = 0;
  const get = async (path: string, more: Pick<FetchOptions, 'kind' | 'marker' | 'smallBefore'>) => {
    if (requests++ > 0) await sleep(LIMITS.pauseMs);
    return fetchPage(host + path, {
      ...more,
      ...(chain === 'kaufland' ? { cookie: `x-aem-variant=${code}` } : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    });
  };
  const stop = (reason: Reason, robotsRead: boolean): Visit => ({
    robotsRead,
    first: { reason },
    second: null,
  });

  if (readRobots) {
    const robots = await get('/robots.txt', { kind: 'robots' });
    if ('reason' in robots) {
      const { reason } = robots;
      return stop(reason === 'refused' || reason === 'robotsUnread' ? reason : 'http', false);
    }
    // not marked as read, so the next run asks again
    if (!isRobotsFile(robots.text)) return stop('robotsUnread', false);
    if (!paths.every((path) => mayFetch(robots.text, path))) return stop('robots', true);
  }

  const page = await get(first!, { kind: 'page', marker, smallBefore });
  // after a failure of the first page the second would be of no use
  if ('reason' in page || second === undefined) return { robotsRead: readRobots, first: page, second: null };
  const other = await get(second, chain === 'kaufland' ? { kind: 'list' } : { kind: 'page', marker });
  return { robotsRead: readRobots, first: page, second: other };
}

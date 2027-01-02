// One run of the offer job for one shop: due, the try recorded, fetch, read, check,
// one write. The database and the clock are handed in, so tests can set both.
import type { DateStr, OfferCoverage } from '../../src/domain/types.ts';
import { readAldi } from './aldi.ts';
import { LIMITS, visitShop, wait, type Chain, type Visit, type VisitOptions } from './fetch.ts';
import { checkHealth, weekFood } from './health.ts';
import { readKaufland } from './kaufland.ts';
import { ReadError, type ReadOffer, type ReadResult, type Reason } from './offer.ts';
import { readPenny } from './penny.ts';
import { refusalHolds } from './refusal.ts';
import { coverage, isDue, robotsDue, withdrawIn } from './schedule.ts';

export interface JobOptions {
  /** One statement in a transaction of its own, as the role `caveshop_offers`. */
  query: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
  log: (line: string) => void; // never a branch code, an address, a title or an error's text
  now?: () => Date;
  fetch?: typeof fetch;
  sleep?: VisitOptions['sleep'];
}

/** A row of `private.offer_job_config()`. */
interface Config {
  household_id: string;
  chain: string;
  enabled: boolean;
  reader: 'auto' | 'manual' | null;
  branch_code: string | null;
  resumed_at: string | null;
  state: 'ok' | 'failed' | 'refused' | 'never';
  reason: string | null;
  last_try: string | null;
  robots_at: string | null;
  failures: number;
  food_counts: number[]; // the newest first
}

interface Stored {
  state: 'ok' | 'failed' | 'refused';
  reason: Reason | null;
  offers: ReadOffer[];
  coverage: OfferCoverage[];
  counts: Record<string, number>; // `food` only for a stored page: it is the history
}

// an offer further from today than this is not one of these weeks, and the database
// would refuse the whole run for it
const MOST_DAYS_AWAY = 60;

const berlin = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayOf = (moment: Date): DateStr => berlin.format(moment);
const dayOrNull = (stamp: string | null) => (stamp === null ? null : dayOf(new Date(stamp)));

export async function runOfferJob(chain: Chain, options: JobOptions): Promise<void> {
  const { query, log, now = () => new Date() } = options;
  const configs = await query<Config>('select * from private.offer_job_config() where chain = $1', [chain]);
  let ran = false;
  const held = refusalHolds(
    configs.map((c) => ({ refusedAt: c.state === 'refused' ? c.last_try : null, resumedAt: c.resumed_at })),
  );
  // the shop is asked once for all households, of Kaufland once per branch
  const visits = new Map<string, Visit>();
  let refused = false;
  const reading = configs.filter((c) => c.reader === 'auto' && c.enabled);
  const readRobots = reading.some((c) => robotsDue(dayOrNull(c.robots_at), dayOf(now())));
  const smallBefore = reading.some((c) => c.reason === 'tooSmall');

  for (const config of held ? [] : configs) {
    const started = now();
    const today = dayOf(started);
    if (config.reader !== 'auto' || !config.enabled) continue;
    // "turn on again" after a refusal lies after the try that was refused
    const resumed = (config.resumed_at ?? '') > (config.last_try ?? '');
    const state = config.state === 'refused' && resumed ? 'failed' : config.state;
    const lastTry = dayOrNull(config.last_try);
    if (!isDue({ enabled: true, state, lastTry, failures: config.failures }, today)) continue;
    // without a branch there is nothing to ask for, so no try is recorded
    if (chain === 'kaufland' && !/^DE\d{4}$/.test(config.branch_code ?? '')) continue;

    const [begun] = await query<{ begun: boolean }>('select private.begin_offer_run($1, $2) as begun', [
      config.household_id,
      chain,
    ]);
    if (!begun?.begun) continue;
    ran = true;

    const branch = chain === 'kaufland' ? config.branch_code! : '';
    let visit: Visit | undefined = refused
      ? { robotsRead: false, first: { reason: 'refused' }, second: null }
      : visits.get(branch);
    if (!visit) {
      if (visits.size) await (options.sleep ?? wait)(LIMITS.pauseMs);
      visit = (await visitShop(chain, {
        branchCode: config.branch_code,
        readRobots,
        smallBefore,
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.sleep ? { sleep: options.sleep } : {}),
      }))!;
      visits.set(branch, visit);
    }
    const at = now().toISOString();
    const counts = [...config.food_counts].reverse();
    const stored = read(chain, visit, counts, today, at);
    refused ||= stored.state === 'refused';
    const ms = Math.max(0, now().getTime() - started.getTime());
    const run = {
      ...stored,
      at,
      ms,
      // after a ban the next run, once turned on again, reads robots.txt anew
      robotsAt: visit.robotsRead && stored.reason !== 'robots' ? at : null,
      withdrawIn: withdrawIn(stored.coverage),
    };
    await query('select private.replace_offers($1, $2, $3)', [
      config.household_id,
      chain,
      JSON.stringify(run),
    ]);
    const { food = 0 } = stored.counts;
    log(`${chain} ${stored.reason ?? 'ok'} food=${food} offers=${stored.offers.length} ms=${ms}`);
  }
  if (!ran) log(`${chain} not due`);
}

function failed(reason: Reason): Stored {
  const state = reason === 'refused' || reason === 'robots' ? 'refused' : 'failed';
  return { state, reason, offers: [], coverage: [], counts: {} };
}

/** A page that is read and passes its checks, or the reason why not. */
function checked(
  page: () => ReadResult,
  chain: Chain,
  week: 'current' | 'next',
  foodCounts: number[],
  today: DateStr,
  at: string,
): { result: ReadResult; rows: OfferCoverage[] } | Reason {
  let result: ReadResult;
  try {
    result = page();
  } catch (error) {
    if (error instanceof ReadError) return error.reason;
    throw error;
  }
  const { reason, thin } = checkHealth(result, { foodCounts, today, week });
  if (reason) return reason;
  return { result, rows: coverage({ ...result, chain, week, checkedAt: at }, thin, today) };
}

function read(chain: Chain, visit: Visit, foodCounts: number[], today: DateStr, at: string): Stored {
  const { first, second } = visit;
  if ('reason' in first) return failed(first.reason);
  // a refusal on any request, also on the second, counts for the whole run
  if (second && 'reason' in second && second.reason === 'refused') return failed('refused');
  const other = second && 'text' in second ? second.text : null;

  const page = checked(
    () =>
      chain === 'kaufland'
        ? readKaufland(first.text, other, today)
        : chain === 'penny'
          ? readPenny(first.text, today)
          : readAldi(first.text, 'current', today),
    chain,
    'current',
    foodCounts,
    today,
    at,
  );
  if (typeof page === 'string') return failed(page);
  const { result } = page;
  const pages = [page];
  let reason: Reason | null = null;

  if (chain === 'aldi-nord') {
    const next =
      other === null
        ? 'preview'
        : checked(() => readAldi(other, 'next', today), chain, 'next', foodCounts, today, at);
    if (typeof next === 'string') reason = 'preview';
    else pages.push(next);
  }

  // one product on both pages is one row: the earlier end holds
  const offers = new Map<string, ReadOffer>();
  const near = (day: DateStr) => Math.abs(Date.parse(day) - Date.parse(today)) <= MOST_DAYS_AWAY * 86_400_000;
  for (const offer of pages.flatMap((p) => p.result.offers)) {
    const known = offers.get(offer.id);
    if (near(offer.validFrom) && (!known || offer.validTo < known.validTo)) offers.set(offer.id, offer);
  }
  return {
    state: 'ok',
    reason,
    offers: [...offers.values()],
    coverage: pages.flatMap((p) => p.rows),
    counts: {
      food: weekFood(result, today, 'current'),
      seen: result.seen,
      badItems: result.badItems,
      noPack: result.noPack,
      unreadDeals: result.unreadDeals,
    },
  };
}

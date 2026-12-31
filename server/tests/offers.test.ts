// The offer job's three functions. That the job reaches no table is in access.test.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import { asService, rows } from './harness.ts';
import {
  breakFunction,
  contents,
  prepare,
  pull,
  push,
  sent,
  stamp,
  world,
  type Prepared,
  type World,
} from './world.ts';

let prepared: Prepared;
beforeAll(async () => {
  prepared = await prepare();
}, 60_000);

/** The sample household, without what the sample says about offers. */
async function withWorld<T>(fn: (w: World) => Promise<T>): Promise<T> {
  const w = await world(prepared);
  try {
    for (const table of ['offers', 'offer_coverage', 'offer_sources']) {
      await w.db.query(`delete from public.${table}`);
    }
    return await fn(w);
  } finally {
    await w.db.close();
  }
}

const job = <T>(w: World, statement: string, params: unknown[] = []) =>
  asService(w.db, null, () => rows<T>(w.db, statement, params), 'caveshop_offers');

const begin = async (w: World, chain = 'shop-a') => {
  const [made] = await job<{ r: boolean }>(w, 'select private.begin_offer_run($1, $2) as r', [w.home, chain]);
  return made!.r;
};

const replace = (w: World, run: object) =>
  job(w, 'select private.replace_offers($1, $2, $3)', [w.home, 'shop-a', JSON.stringify(run)]);

/** As if the last try had been yesterday. */
const nextDay = (w: World) =>
  w.db.query("update public.offer_sources set last_try = '2026-01-01T05:00:00.000Z'");

interface Stored {
  title: string;
  price_cents: number;
  withdrawn: boolean;
  source: string;
  seq: number;
  pack: unknown;
  hints: string[];
}

const stored = async (w: World) => {
  const found = (await contents(w.db, w.home)).offers as Stored[];
  return new Map(found.map((o) => [o.title, o]));
};

const source = async (w: World) =>
  ((await contents(w.db, w.home)).offer_sources as Record<string, unknown>[])[0]!;

// Two weeks: Mondays 2027-01-04 and 2027-01-11.
const offer = (id: string, validFrom: string, priceCents = 100) => ({
  id,
  chain: 'shop-a',
  title: id,
  priceCents,
  usualCents: null,
  pack: id === 'loose' ? null : { amount: 500, unit: 'g', loose: false },
  packCount: 1,
  packText: '500 g',
  hints: ['hint'],
  validFrom,
  validTo: validFrom,
  validToAssumed: false,
  condition: 'none',
});

const run = (offers: object[], weeks: string[] = [], over: object = {}) => ({
  state: 'ok',
  reason: null,
  at: '2027-01-04T05:10:00.000Z',
  ms: 10,
  robotsAt: '2027-01-04T05:10:00.000Z',
  withdrawIn: weeks,
  offers,
  coverage: weeks.map((validOn) => ({ chain: 'shop-a', validOn, status: 'complete', checkedAt: null })),
  counts: { food: offers.length },
  ...over,
});

const bothWeeks = [offer('first', '2027-01-04'), offer('loose', '2027-01-06'), offer('second', '2027-01-11')];

async function filled(w: World) {
  expect(await begin(w)).toBe(true);
  await replace(w, run(bothWeeks, ['2027-01-04', '2027-01-11']));
  await nextDay(w);
}

// -----------------------------------------------------------------------------

async function oneStartADay(w: World): Promise<void> {
  expect(await begin(w, 'no-such-shop')).toBe(false);
  expect(await begin(w)).toBe(true);
  // A run that dies here stays visible, and is not repeated the same day.
  expect(await source(w)).toMatchObject({ state: 'failed', reason: 'interrupted', failures: 1 });
  expect(await begin(w)).toBe(false);
  await nextDay(w);
  expect(await begin(w)).toBe(true);
  expect(await source(w)).toMatchObject({ failures: 2 });
  // Switched off by a person.
  const [chain] = (await contents(w.db, w.home)).chains as { id: string; slug: string }[];
  const off = sent('chains', chain!.id, { slug: chain!.slug, enabled: false }, ['enabled'], stamp());
  expect((await push(w.db, w.a, [off])).rejected).toEqual([]);
  await nextDay(w);
  expect(await begin(w)).toBe(false);
}

async function needsAStartedRun(w: World): Promise<void> {
  await expect(replace(w, run([]))).rejects.toThrow('no run');
  await filled(w);
  // The same run cannot hand in twice.
  await expect(replace(w, run([]))).rejects.toThrow('no run');
}

async function storesAndReports(w: World): Promise<void> {
  const cursor = (await pull(w.db, w.a)).next;
  await filled(w);
  const offers = await stored(w);
  expect(offers.get('first')).toMatchObject({ source: 'auto', withdrawn: false, hints: ['hint'] });
  expect(offers.get('loose')!.pack).toBeNull();
  expect(await source(w)).toMatchObject({ state: 'ok', failures: 0, food_count: 3 });
  const reply = await pull(w.db, w.a, cursor);
  expect(new Set(reply.rows.map((r) => r.table))).toEqual(
    new Set(['offers', 'offer_coverage', 'offer_sources']),
  );
  const [config] = await job<{ chain: string; enabled: boolean; food_counts: number[]; failures: number }>(
    w,
    'select * from private.offer_job_config() where household_id = $1',
    [w.home],
  );
  expect(config).toMatchObject({ chain: 'shop-a', enabled: true, food_counts: [3], failures: 0 });
}

async function withdrawsOnlyNamedWeeks(w: World): Promise<void> {
  await filled(w);
  const before = await stored(w);
  await begin(w);
  // Only the first week was read completely; "loose" is gone from it, "second" is not listed either.
  await replace(w, run([offer('first', '2027-01-04')], ['2027-01-04']));
  const after = await stored(w);
  expect(after.get('loose')!.withdrawn).toBe(true);
  expect(after.get('second')!.withdrawn).toBe(false);
  // Unchanged offers keep their number.
  expect(after.get('first')!.seq).toBe(before.get('first')!.seq);
  await nextDay(w);
  await begin(w);
  await replace(w, run([offer('first', '2027-01-04', 90), offer('loose', '2027-01-06')]));
  const back = await stored(w);
  expect(back.get('first')!.price_cents).toBe(90);
  expect(back.get('first')!.seq).toBeGreaterThan(after.get('first')!.seq);
  expect(back.get('loose')!.withdrawn).toBe(false);
}

async function failedRunsKeepOffers(w: World): Promise<void> {
  await filled(w);
  const offers = JSON.stringify((await contents(w.db, w.home)).offers);
  const coverage = JSON.stringify((await contents(w.db, w.home)).offer_coverage);
  for (const [state, reason] of [
    ['failed', 'timeout'],
    ['refused', 'refused'],
  ]) {
    await nextDay(w);
    expect(await begin(w)).toBe(true);
    await replace(w, run([offer('other', '2027-01-04')], ['2027-01-04'], { state, reason, counts: {} }));
    expect(await source(w)).toMatchObject({ state, reason, food_count: 3 });
  }
  expect((await source(w)).failures).toBe(2);
  expect(JSON.stringify((await contents(w.db, w.home)).offers) === offers, 'offers changed').toBe(true);
  expect(JSON.stringify((await contents(w.db, w.home)).offer_coverage) === coverage, 'coverage changed').toBe(
    true,
  );
}

async function typedOffersStay(w: World): Promise<void> {
  const typed = JSON.stringify((await contents(w.db, w.home)).manual_offers);
  await filled(w);
  await begin(w);
  await replace(w, run([], ['2027-01-04', '2027-01-11']));
  expect(JSON.stringify((await contents(w.db, w.home)).manual_offers) === typed, 'typed offers changed').toBe(
    true,
  );
}

const RUN_LOG = 'select run from private.offer_runs where done';

/** Every part of a run has its limit, and nothing unknown reaches the run log. */
async function keepsItsLimits(w: World): Promise<void> {
  await begin(w);
  const one = offer('first', '2027-01-04');
  const week = { chain: 'shop-a', validOn: '2027-01-04', status: 'complete', checkedAt: null };
  const long = (n: number) => 'x'.repeat(n);
  const many = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));
  const withOffer = (over: object) => run([{ ...one, ...over }]);
  const bad: [string, object][] = [
    ['offers', run(many(3001, (i) => ({ ...one, id: `o${i}` })))],
    ['coverage', run([], [], { coverage: many(101, () => week) })],
    [
      'weeks',
      run(
        [],
        many(21, () => '2027-01-04'),
        { coverage: [] },
      ),
    ],
    ['counts', run([], [], { counts: Object.fromEntries(many(31, (i) => [`c${i}`, 1])) })],
    ['a count', run([], [], { counts: { food: 'many' } })],
    ['a fraction', run([], [], { state: 'failed', reason: 'tooFew', counts: { food: 3.5 } })],
    ['a key of counts', run([], [], { counts: { [long(41)]: 1 } })],
    ['state', run([], [], { state: long(10) })],
    ['reason', run([], [], { reason: long(41) })],
    ['ms', run([], [], { ms: 1e9 })],
    ['at', run([], [], { at: '1999-01-01T00:00:00Z' })],
    ['at as a word', run([], [], { at: 'now' })],
    ['at without a time', run([], [], { at: '2027-01-04' })],
    ['robotsAt', run([], [], { robotsAt: 'infinity' })],
    ['robotsAt as a word', run([], [], { robotsAt: 'today' })],
    ['a week', run([], ['2031-01-06'], { coverage: [] })],
    ['a day of coverage', run([], [], { coverage: [{ ...week, validOn: '2031-01-06' }] })],
    ['a status', run([], [], { coverage: [{ ...week, status: long(21) }] })],
    ['no status', run([], [], { coverage: [{ chain: 'shop-a', validOn: '2027-01-04' }] })],
    ['no id', withOffer({ id: '' })],
    ['id', withOffer({ id: long(101) })],
    ['title', withOffer({ title: long(201) })],
    ['no title', withOffer({ title: null })],
    ['brand', withOffer({ brand: long(201) })],
    ['packText', withOffer({ packText: long(201) })],
    ['articleNo', withOffer({ articleNo: long(41) })],
    ['hints', withOffer({ hints: many(51, () => 'hint') })],
    ['a hint', withOffer({ hints: [long(41)] })],
    ['price', withOffer({ priceCents: 0 })],
    ['no price', withOffer({ priceCents: null })],
    ['usual price', withOffer({ usualCents: 100001 })],
    ['packCount', withOffer({ packCount: 101 })],
    ['fatPercent', withOffer({ fatPercent: 101 })],
    ['pack amount', withOffer({ pack: { amount: 0, unit: 'g', loose: false } })],
    ['pack unit', withOffer({ pack: { amount: 1, unit: long(5), loose: false } })],
    ['pack key', withOffer({ pack: { amount: 1, unit: 'g', loose: false, more: long(10) } })],
    ['validFrom', withOffer({ validFrom: '2031-01-06', validTo: '2031-01-06' })],
    ['validTo before', withOffer({ validTo: '2027-01-03' })],
    ['validTo far', withOffer({ validTo: '2027-03-01' })],
    ['size', run([], [], { note: long(5_000_001) })],
  ];
  const through: string[] = [];
  for (const [what, value] of bad) {
    try {
      await replace(w, value);
      through.push(what);
    } catch (error) {
      if ((error as { code?: string }).code !== 'CS001') through.push(`${what}: ${(error as Error).message}`);
    }
  }
  expect(through).toEqual([]);
  // Written as `3.0`, a whole number would be stored so and fail to be read.
  const written = JSON.stringify(run([])).replace('"food":0', '"food":3.0');
  await expect(
    job(w, 'select private.replace_offers($1, $2, $3)', [w.home, 'shop-a', written]),
  ).rejects.toMatchObject({ code: 'CS001' });
  expect((await contents(w.db, w.home)).offers).toEqual([]);
  // The run is still open. What it says beyond the known is not kept.
  await replace(w, run([{ ...one, secret: 'x' }], [], { debug: long(100) }));
  const [logged] = await rows<{ run: Record<string, unknown> }>(w.db, RUN_LOG);
  expect(Object.keys(logged!.run).sort()).toEqual([
    'at',
    'counts',
    'ms',
    'reason',
    'robotsAt',
    'state',
    'withdrawIn',
  ]);
}

const CASES = {
  'a run over a limit is refused, and unknown keys are dropped': keepsItsLimits,
  'one start a day, of a shop that is switched on': oneStartADay,
  'no result without a started run': needsAStartedRun,
  'a good run stores offers, coverage and state': storesAndReports,
  'offers are withdrawn only in weeks read completely': withdrawsOnlyNamedWeeks,
  'a failed run changes only the state': failedRunsKeepOffers,
  'typed offers are never touched': typedOffersStay,
};

describe('the offer job', () => {
  it.each(Object.entries(CASES))(
    '%s',
    async (_, check) => {
      await withWorld(check);
    },
    30_000,
  );
});

const BEGIN = 'private.begin_offer_run(uuid,text)';
const REPLACE = 'private.replace_offers(uuid,text,jsonb)';

/** what, which check must fail, function, its text, the broken text */
const BROKEN: [string, keyof typeof CASES, string, string, string][] = [
  [
    'no limits',
    'a run over a limit is refused, and unknown keys are dropped',
    REPLACE,
    'perform private.check_offer_run(p_run);',
    '',
  ],
  [
    'the run logged as it came',
    'a run over a limit is refused, and unknown keys are dropped',
    REPLACE,
    "where e.key in ('state', 'reason', 'at', 'ms', 'robotsAt', 'withdrawIn', 'counts')",
    '',
  ],
  [
    'two starts a day',
    'one start a day, of a shop that is switched on',
    BEGIN,
    "< (now() at time zone 'Europe/Berlin')::date",
    "<= (now() at time zone 'Europe/Berlin')::date",
  ],
  [
    'no run needed',
    'no result without a started run',
    REPLACE,
    "if not found then raise exception 'no run was started' using errcode = '22023'; end if;",
    '',
  ],
  [
    'withdraws in every week',
    'offers are withdrawn only in weeks read completely',
    REPLACE,
    'and o.valid_from - (extract(isodow from o.valid_from)::int - 1) in (',
    'and true or o.valid_from in (',
  ],
  [
    'a failed run replaces offers',
    'a failed run changes only the state',
    REPLACE,
    '  if good then',
    '  if true then',
  ],
];

describe('the checks fail against a broken version', () => {
  it.each(BROKEN)(
    '%s',
    async (_, check, fn, find, put) => {
      await withWorld(async (w) => {
        await breakFunction(w.db, fn, find, put);
        await expect(CASES[check](w)).rejects.toThrow();
      });
    },
    30_000,
  );
});

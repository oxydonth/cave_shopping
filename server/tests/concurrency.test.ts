// What only two real connections show: waiting, the order of numbers, deadlocks
// and signals. PGlite has one connection, so this runs only when PGHOST names a
// PostgreSQL server; on GitHub that is every run.
import { beforeAll, describe, expect, it } from 'vitest';
import { onServer, type Db } from './db.ts';
import { asService, asUser, heardBy, keyOf, rows, signIn, type Device } from './harness.ts';
import {
  breakFunction,
  claim,
  contents,
  newId,
  own,
  personA,
  personB,
  prepare,
  pull,
  push,
  pushNow,
  sent,
  setShare,
  stamp,
  world,
  type Prepared,
  type World,
} from './world.ts';

/** A world with two further connections; the first one looks on. */
interface Both extends World {
  one: Db;
  two: Db;
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

/** Runs `fn` in a transaction that stays open until `commit` is called. */
async function held<T>(run: (fn: () => Promise<T>) => Promise<T>, fn: () => Promise<T>) {
  const reached = gate();
  const released = gate();
  const finished = run(async () => {
    const value = await fn();
    reached.open();
    await released.opened;
    return value;
  });
  // A failing `fn` ends the wait as well.
  await Promise.race([reached.opened, finished]);
  return {
    commit: () => {
      released.open();
      return finished;
    },
  };
}

const by =
  (db: Db, device: Device) =>
  <T>(fn: () => Promise<T>) =>
    asUser(db, device, fn);

/** Whether a statement of this database waits for a lock before `running` ends. */
async function blocked(observer: Db, running: Promise<unknown>): Promise<boolean> {
  let ended = false;
  const end = () => {
    ended = true;
  };
  running.then(end, end);
  for (let i = 0; i < 100 && !ended; i++) {
    const [found] = await rows<{ n: number }>(
      observer,
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (found!.n > 0) return true;
    await new Promise((done) => setTimeout(done, 50));
  }
  return false;
}

async function waits(observer: Db, running: Promise<unknown>): Promise<void> {
  if (!(await blocked(observer, running))) throw new Error('did not wait for the other transaction');
}

const pot = (id: string, name: string, grams: number, groups: string[], at = stamp()) =>
  sent('pots', id, { name, empty_g: grams }, groups, at);

const storedPot = async (w: World, id: string) => {
  const all = (await contents(w.db, w.home)).pots as { id: string; name: string; empty_g: number }[];
  return all.find((p) => p.id === id);
};

const size = async (w: World) =>
  Object.values(await contents(w.db, w.home)).reduce((n, list) => n + list.length, 0);

const claimNow = async (db: Db, person: string) => {
  const [made] = await rows<{ r: boolean }>(db, 'select private.claim_person($1) as r', [person]);
  return made!.r;
};

const countTry = (db: Db, device: Device) =>
  asService(db, device, () => rows(db, 'select * from private.password_start()'));

/** Confirms the password and wipes, as the service does in one transaction. */
const wipeBy = (db: Db, device: Device) => (fn: () => Promise<unknown>) => asService(db, device, fn);

const wipeNow = async (db: Db) => {
  await rows(db, 'select private.password_confirm($1)', [keyOf('person-a')]);
  await db.exec('set local role authenticated');
  await rows(db, 'select private.wipe_household()');
};

const job = <T>(db: Db, fn: () => Promise<T>) => asService(db, null, fn, 'caveshop_offers');

const beginRun = async (db: Db, home: string) => {
  const [made] = await rows<{ r: boolean }>(db, "select private.begin_offer_run($1, 'shop-a') as r", [home]);
  return made!.r;
};

const replaceRun = (db: Db, home: string) =>
  rows(db, "select private.replace_offers($1, 'shop-a', $2)", [
    home,
    JSON.stringify({ state: 'ok', offers: [], coverage: [], withdrawIn: [], counts: {} }),
  ]);

// The cases ---------------------------------------------------------------------

async function bothEditsStay(w: Both): Promise<void> {
  const id = newId();
  await push(w.db, w.a, [pot(id, 'Pot', 1, ['name', 'weight'], stamp(Date.now() - 100_000))]);
  const first = await held(by(w.one, w.a), () => pushNow(w.one, [pot(id, 'Renamed', 1, ['name'])]));
  const second = push(w.two, w.b, [pot(id, 'Older name', 2, ['name', 'weight'], stamp(Date.now() - 50_000))]);
  await waits(w.db, second);
  await first.commit();
  expect((await second).rejected).toEqual([]);
  expect(await storedPot(w, id)).toMatchObject({ name: 'Renamed', empty_g: 2 });
}

async function claimedByOneOnly(w: Both): Promise<void> {
  await own(w.db, 'update private.members set person_id = null');
  const otherPerson = await held(by(w.one, w.a), () => claimNow(w.one, personA));
  const samePerson = claim(w.two, w.b, personA);
  await waits(w.db, samePerson);
  expect(await otherPerson.commit()).toBe(true);
  expect(await samePerson).toBe(false);

  // One account on two devices, two persons.
  await own(w.db, 'update private.members set person_id = null');
  const again = (await signIn(w.db, 'person-a')).device;
  const first = await held(by(w.one, w.a), () => claimNow(w.one, personA));
  const second = claim(w.two, again, personB);
  await waits(w.db, second);
  expect(await first.commit()).toBe(true);
  expect(await second).toBe(false);
}

/** A number taken first and committed late must not be skipped by a pull in between. */
async function noRowSkipped(w: Both): Promise<void> {
  const cursor = (await pull(w.db, w.b)).next;
  const [early, late] = [newId(), newId()];
  const first = await held(by(w.one, w.a), () => pushNow(w.one, [pot(early, 'Early', 1, ['name'])]));
  // Another household is not held up.
  expect((await push(w.two, w.c, [pot(newId(), 'Elsewhere', 1, ['name'])])).status).toBe('ok');
  const second = push(w.two, w.b, [pot(late, 'Late', 1, ['name'])]);
  const waited = await blocked(w.db, second);
  // What a phone takes now and, from the cursor it got, after both have committed.
  const between = await pull(w.db, w.b, cursor);
  await first.commit();
  await second;
  const after = await pull(w.db, w.b, between.next);
  expect([...between.rows, ...after.rows].map((r) => r.row.id)).toEqual([early, late]);
  expect(waited).toBe(true);
}

async function wipeThenPush(w: Both): Promise<void> {
  const epoch = (await pull(w.db, w.b)).epoch!;
  await countTry(w.one, w.a);
  const wipe = await held(wipeBy(w.one, w.a), () => wipeNow(w.one));
  const late = push(w.two, w.b, [pot(newId(), 'Late', 1, ['name'])], { epoch });
  await waits(w.db, late);
  await wipe.commit();
  expect((await late).status).toBe('reset');
  expect(await size(w)).toBe(0);
}

async function pushThenWipe(w: Both): Promise<void> {
  await countTry(w.two, w.a);
  const entry = await held(by(w.one, w.b), () => pushNow(w.one, [pot(newId(), 'Just in', 1, ['name'])]));
  const wipe = wipeBy(w.two, w.a)(() => wipeNow(w.two));
  await waits(w.db, wipe);
  await entry.commit();
  await wipe;
  expect(await size(w)).toBe(0);
}

async function wipeAgainstOffers(w: Both): Promise<void> {
  await w.db.query("update public.offer_sources set last_try = '2026-01-01T05:00:00.000Z'");
  expect(await job(w.two, () => beginRun(w.two, w.home))).toBe(true);
  await countTry(w.one, w.a);
  const wipe = await held(wipeBy(w.one, w.a), () => wipeNow(w.one));
  const result = job(w.two, () => replaceRun(w.two, w.home));
  await waits(w.db, result);
  await wipe.commit();
  await expect(result).rejects.toThrow('no run');
  expect(await size(w)).toBe(0);
}

/** Everything that touches several tables, at once and in many orders. */
async function noDeadlock(w: Both): Promise<void> {
  const three = await w.db.again!();
  const four = await w.db.again!();
  const shared = newId();
  const failures: string[] = [];
  const many = async (what: string, step: (i: number) => Promise<unknown>) => {
    for (let i = 0; i < 12; i++) {
      try {
        await step(i);
      } catch (error) {
        failures.push(`${what} ${i}: ${(error as Error).message}`);
      }
    }
  };
  const weigh = (person: string, day: number) =>
    sent(
      'weight_entries',
      newId(),
      { person_id: person, date: `2027-03-${String(day + 1).padStart(2, '0')}`, kg: 70 },
      ['kg'],
    );
  await Promise.all([
    many('push A', (i) => push(w.one, w.a, [pot(shared, 'by A', i, ['name']), weigh(personA, i)])),
    many('push B', (i) => push(w.two, w.b, [weigh(personB, i), pot(shared, 'by B', i, ['weight'])])),
    many('share', (i) => setShare(three, i % 2 ? w.a : w.b, 'weight_entries', i % 3 !== 0)),
    many('job and wipe', async (i) => {
      if (i === 0) await job(four, async () => (await beginRun(four, w.home)) && replaceRun(four, w.home));
      if (i === 6) {
        await countTry(four, w.a);
        await wipeBy(four, w.a)(() => wipeNow(four));
      }
      await claim(four, w.a, personA);
    }),
  ]);
  expect(failures).toEqual([]);
}

async function signalsAfterCommit(w: Both): Promise<void> {
  const heard: string[] = [];
  const stop = await w.db.listen('caveshop', (payload) => heard.push(payload));
  const first = await held(by(w.one, w.a), () => pushNow(w.one, [pot(newId(), 'One', 1, ['name'])]));
  await heardBy();
  expect(heard).toEqual([]);
  await first.commit();
  await heardBy();
  expect(heard).toEqual([`household:${w.home}`]);
  // What is rolled back is never heard of.
  await expect(
    asUser(w.two, w.a, async () => {
      await pushNow(w.two, [pot(newId(), 'Two', 1, ['name'])]);
      throw new Error('stop');
    }),
  ).rejects.toThrow('stop');
  await heardBy();
  expect(heard).toHaveLength(1);
  await stop();
}

// -----------------------------------------------------------------------------

const CASES = {
  'two phones writing one row at once keep both changes': bothEditsStay,
  'a person is claimed by one only': claimedByOneOnly,
  'a number committed late is not skipped': noRowSkipped,
  'a push waiting behind a wipe brings nothing back': wipeThenPush,
  'a wipe waiting behind a push removes it too': pushThenWipe,
  'the offer job waiting behind a wipe finds no run': wipeAgainstOffers,
  'no deadlock when everything happens at once': noDeadlock,
  'the signal reaches another connection only after commit': signalsAfterCommit,
};

const PUSH = 'public.push(uuid,integer,json,uuid[])';

const sql = (fn: string, find: string, put: string) => (db: Db) => breakFunction(db, fn, find, put);

/** what, which case must fail, how the database is broken for it */
const BROKEN: [string, keyof typeof CASES, (db: Db) => Promise<unknown>][] = [
  [
    'numbers from a sequence instead of the locked clock',
    'a number committed late is not skipped',
    async (db) => {
      await own(db, 'create sequence private.test_seq start 1000000');
      await sql(
        'private.next_seq(uuid)',
        'update private.sync_clock set seq = seq + 1 where household_id = p_household returning seq',
        "select nextval('private.test_seq')",
      )(db);
      await sql('private.lock_household()', 'for update', '')(db);
    },
  ],
  [
    'the epoch read before the lock',
    'a push waiting behind a wipe brings nothing back',
    sql(
      PUSH,
      `start_seq := private.lock_household();
  head := private.context(p_epoch, p_client, p_wipes);`,
      `head := private.context(p_epoch, p_client, p_wipes);
  start_seq := private.lock_household();`,
    ),
  ],
];

describe.skipIf(!onServer)('with two connections', () => {
  let prepared: Prepared;
  beforeAll(async () => {
    prepared = await prepare();
  }, 60_000);

  async function withBoth(fn: (w: Both) => Promise<void>): Promise<void> {
    const w = await world(prepared);
    try {
      await fn({ ...w, one: await w.db.again!(), two: await w.db.again!() });
    } finally {
      // Also ends the further connections, whatever they were doing.
      await w.db.close();
    }
  }

  it.each(Object.entries(CASES))(
    '%s',
    async (_, check) => {
      await withBoth(check);
    },
    30_000,
  );

  it.each(BROKEN)(
    'fails against a broken version: %s',
    async (_, check, breakIt) => {
      await withBoth(async (w) => {
        await breakIt(w.db);
        await expect(CASES[check](w)).rejects.toThrow();
      });
    },
    30_000,
  );
});

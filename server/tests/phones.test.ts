// privacy: sample-data
// Two phones with the real engine and store, against the real service and SQL.
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createEngine,
  fromServer,
  SEND_LIMIT,
  type Engine,
  type EngineOptions,
  type Send,
} from '../../src/sync/engine.ts';
import { eventStream, type Listen, type LiveEvents } from '../../src/sync/live.ts';
import { LIMITS } from '../app/server.ts';
import { SEND_TIMEOUT } from '../app/service.ts';
import { mergeRow, type StoredRow } from '../../src/sync/merge.ts';
import { AHEAD_MS, newDevice, parseStamp } from '../../src/sync/stamp.ts';
import { STORE_VERSION } from '../../src/sync/store-version.ts';
import { openStore, type Store } from '../../src/sync/store.ts';
import { groupsOf, type TableName } from '../../src/sync/tables.ts';
import type { Tx } from '../../src/sync/tx.ts';
import { asOwner, rows } from './harness.ts';
import {
  call,
  closeServed,
  copy,
  eventSource,
  open,
  passwordOf,
  phone as networkPhone,
  prepareServed,
  restore,
  serve,
  type Phone,
  type Served,
} from './served.ts';
import { breakFunction, contents, newId, personA, personB, own, sent } from './world.ts';

// Two phones and a database each time: slow on a busy machine.
vi.setConfig({ testTimeout: 60_000 });
beforeAll(prepareServed, 60_000);
afterEach(closeServed);

// A phone -------------------------------------------------------------------------

interface Device {
  /** The name of the phone's store: a second tab has the same. */
  database: string;
  engine: Engine;
  store: Store;
  from: Phone;
  /** What this phone's clock is wrong by. */
  skew: number;
  online: boolean;
  /** Whether the next such request, or its reply, is lost. */
  lose: ((path: string) => 'request' | 'reply' | null) | null;
  /** Runs while a reply is on its way. */
  during: ((path: string) => Promise<void>) | null;
  /** Answers a request with this status in the server's place. */
  refuse: ((path: string, body?: object) => number | null) | null;
  /** Runs just before something is stored, so that what it stores comes first. */
  changing: (() => void) | null;
  /** Every request made. */
  calls: { path: string; body?: object }[];
  /** The release the app is started as. */
  release?: string;
  /** As after the app was killed: only what is stored is left. */
  restart(): Promise<void>;
  /** As the person the phone was set up for, or as `as`. */
  signIn(as?: string): Promise<boolean>;
}

let devices = 0;

/** A phone with the app just started, its store and cookie as `like` has them. */
async function appOn(
  s: Served,
  database: string,
  from: Phone,
  name: string,
  over: Partial<EngineOptions> & { openLimit?: number } = {},
): Promise<Device> {
  const send: Send = async (path, body) => {
    d.calls.push({ path, body });
    if (!d.online) throw new Error('offline');
    const status = d.refuse?.(path, body);
    if (status) {
      await d.during?.(path);
      // 503 as the service says it of one request too many.
      return { status, body: status === 503 ? { error: 'busy' } : {} };
    }
    const lost = d.lose?.(path);
    if (lost) d.lose = null;
    if (lost === 'request') throw new Error('lost');
    const reply = await call(s, d.from, path, body ? { body } : {});
    await d.during?.(path);
    if (lost === 'reply') throw new Error('lost');
    return { status: reply.status, body: reply.body };
  };
  const begin = async () => {
    d.store = await openStore(newDevice, database, over.openLimit);
    const change = d.store.change;
    d.store.change = (fn) => {
      d.changing?.();
      return change(fn);
    };
    const now = () => Date.now() + d.skew;
    d.engine = await createEngine({ store: d.store, send, now, release: d.release, ...over });
  };
  const d = {
    database,
    from,
    skew: 0,
    online: true,
    lose: null,
    during: null,
    refuse: null,
    changing: null,
    calls: [],
    restart: async () => {
      d.engine.close();
      await begin();
    },
    signIn: async (as = name) => {
      const body = { name: as, password: passwordOf(as), confirm: true };
      expect((await call(s, d.from, '/api/signin', { body })).body).toEqual({ result: 'ok' });
      return d.engine.signedIn(as);
    },
  } as unknown as Device;
  await begin();
  open.push(async () => d.engine.close());
  return d;
}

async function device(s: Served, name = 'person-a', over: Partial<EngineOptions> = {}): Promise<Device> {
  const d = await appOn(s, `phone-${++devices}`, networkPhone(`login of ${name}`), name, over);
  expect(await d.signIn()).toBe(true);
  await d.engine.sync();
  expect(d.engine.state().server).toBe('ok');
  return d;
}

/** Both send and take until both have all. */
async function settle(a: Device, b: Device): Promise<void> {
  for (const d of [a, b]) {
    d.online = true;
    d.lose = null;
    d.during = null;
  }
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
}

const edit = (d: Device, fn: (tx: Tx) => void) => d.engine.edit(newId(), fn);
const record = (d: Device, table: TableName, id: string) => d.store.contents.records.get(`${table}/${id}`);
const row = (d: Device, table: TableName, id: string) => record(d, table, id)?.row;
const held = (d: Device, table: TableName): StoredRow[] => [
  ...(d.store.contents.tables.get(table)?.values() ?? []),
];

async function onServer(s: Served, table: TableName): Promise<Map<string, StoredRow>> {
  const found = (await contents(s.w.db, s.w.home))[table] as Record<string, unknown>[];
  return new Map(found.map((r) => [r.id as string, fromServer(r)]));
}

/** The phones hold what the server holds, and nothing is left to send. */
async function same(s: Served, phones: Device[], table: TableName, ids?: string[]): Promise<void> {
  const server = await onServer(s, table);
  for (const d of phones) {
    for (const id of ids ?? [...server.keys()])
      expect(row(d, table, id), `${table} ${id}`).toEqual(server.get(id));
    expect(d.engine.state().unsent).toBe(0);
  }
}

const pair = async (s: Served, over: Partial<EngineOptions> = {}) =>
  [await device(s, 'person-a', over), await device(s, 'person-b', over)] as const;

// The live stream -----------------------------------------------------------------

describe('a phone and the live stream', () => {
  it('hears at once of what the other phone did', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    let opened = false;
    const listen: Listen = (events) =>
      eventStream(
        '/api/live',
        eventSource(s, a.from),
      )({
        ...events,
        opened: () => {
          opened = true;
          events.opened();
        },
      });
    const tab = await appOn(s, a.database, a.from, 'person-a', { listen });
    tab.engine.start(new EventTarget() as unknown as Window);
    await vi.waitFor(() => expect(opened).toBe(true));
    await vi.waitFor(() => expect(tab.engine.state().server).toBe('ok'));
    const id = newId();
    await edit(b, (tx) => void tx.put('pots', id, { name: 'from b' }));
    await b.engine.sync();
    // Without the signal the next round would come after a minute.
    await vi.waitFor(() => expect(row(tab, 'pots', id)?.name).toBe('from b'), { timeout: 5_000 });
  });

  it('listens only while it is seen and signed in', async () => {
    const s = await serve();
    let opened = 0;
    let closed = 0;
    let events!: LiveEvents;
    const listen: Listen = (given) => {
      events = given;
      opened++;
      return () => void closed++;
    };
    let seen = true;
    const a = await device(s, 'person-a', { listen, seen: () => seen });
    expect(opened).toBe(0);
    const page = new EventTarget();
    a.engine.start(page as unknown as Window);
    const open = () => opened - closed;
    expect(open()).toBe(1);
    a.calls.length = 0;
    events.changed();
    await vi.waitFor(() => expect(a.calls.length).toBeGreaterThan(0));
    for (const [now, streams] of [
      [false, 0],
      [true, 1],
    ] as const) {
      seen = now;
      page.dispatchEvent(new Event('visibilitychange'));
      expect(open(), `seen ${now}`).toBe(streams);
    }
    await a.engine.forget();
    expect(open(), 'signed out').toBe(0);
    await a.signIn();
    expect(open(), 'signed in').toBe(1);
    a.engine.close();
    expect(open(), 'closed').toBe(0);
  });

  it('still syncs every minute beside an open stream', async () => {
    const s = await serve();
    const listen: Listen = (events) => {
      events.opened();
      return () => {};
    };
    const a = await device(s, 'person-a', { listen, seen: () => true });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      a.calls.length = 0;
      a.engine.start(new EventTarget() as unknown as Window);
      const after = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        // The round itself runs on real promises.
        for (let i = 0; i < 100; i++) await new Promise((done) => setImmediate(done));
        return a.calls.length;
      };
      await after(0);
      const first = await after(1);
      expect(first).toBeGreaterThan(0);
      expect(await after(60_000)).toBeGreaterThan(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks nothing again while nobody sees the app', async () => {
    const s = await serve();
    let seen = false;
    const a = await device(s, 'person-a', { seen: () => seen });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      a.online = false;
      a.calls.length = 0;
      const page = new EventTarget();
      a.engine.start(page as unknown as Window);
      const after = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        // The round itself runs on real promises.
        for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
        return a.calls.length;
      };
      // What was entered just before is still sent, and not tried again.
      expect(await after(0)).toBe(1);
      expect(await after(10 * 60_000)).toBe(1);
      seen = true;
      page.dispatchEvent(new Event('visibilitychange'));
      expect(await after(0)).toBe(2);
      expect(await after(60_000)).toBeGreaterThan(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

// A newer app -------------------------------------------------------------------

describe('a phone whose store a newer app has used', () => {
  const pot = (name: string) => (tx: Tx) => void tx.put('pots', newId(), { name });

  it('says that the app must be loaded again, and loses nothing', async () => {
    const s = await serve();
    let opened = 0;
    let closed = 0;
    const listen: Listen = () => {
      opened++;
      return () => void closed++;
    };
    const a = await device(s, 'person-a', { listen });
    a.engine.start(new EventTarget() as unknown as Window);
    await vi.waitFor(() => expect(a.engine.state().server).toBe('ok'));
    a.online = false;
    await edit(a, pot('unsent'));
    const app = await openDB(a.database, STORE_VERSION + 1);
    expect(a.engine.state().server).toBe('upgrade');
    // Nothing is shown: a sign-out in the newer app would not be heard of here.
    expect(a.engine.state()).toMatchObject({ account: 'out', unsent: 0, lastSync: null });
    const { me, pots, people, profiles } = a.engine.snapshot();
    expect([me, pots, people, profiles]).toEqual([null, [], [], []]);
    expect([opened, closed]).toEqual([1, 1]);
    // Nothing more is taken or sent.
    await expect(edit(a, pot('later'))).rejects.toMatchObject({ name: 'VersionError' });
    a.online = true;
    a.calls.length = 0;
    await a.engine.sync();
    expect(a.calls).toEqual([]);
    await expect(a.engine.forget()).rejects.toThrow('Not erased');
    const kept = (await app.getAll('rows')) as { dirty: boolean; row: { name?: string } }[];
    expect(kept.filter((r) => r.dirty).map((r) => r.row.name)).toEqual(['unsent']);
    app.close();
  });

  it('tells the screens at once, also where nothing else happens', async () => {
    const s = await serve();
    const a = await device(s);
    const told: string[] = [];
    a.engine.onState((state) => told.push(state.server));
    const app = await openDB(a.database, STORE_VERSION + 1);
    expect(told).toEqual(['upgrade']);
    app.close();
  });

  it('says so from the start where the older app is started after it', async () => {
    const s = await serve();
    const a = await device(s);
    a.engine.close();
    const app = await openDB(a.database, STORE_VERSION + 1);
    const before = await app.getAll('rows');
    const old = await appOn(s, a.database, a.from, 'person-a', { release: 'older' });
    expect(old.engine.state().server).toBe('upgrade');
    await old.engine.sync();
    expect(old.calls).toEqual([]);
    await expect(edit(old, pot('new'))).rejects.toMatchObject({ name: 'VersionError' });
    // Nothing holds it open now, so that it could be deleted.
    app.close();
    await expect(old.engine.forget()).rejects.toThrow('Not erased');
    const after = await openDB(a.database);
    expect(await after.getAll('rows')).toEqual(before);
    after.close();
  });
});

// Seeded histories ------------------------------------------------------------------

function seeded(seed: number) {
  let state = seed;
  return (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
}

/**
 * Two phones edit two pots in every order, offline, with wrong clocks, lost
 * requests and replies, a killed app and edits during a sync. An own record keeps
 * the highest stamp of every group with what was written; all three must end so.
 */
async function histories(s: Served, runs: number, over: Partial<EngineOptions> = {}): Promise<void> {
  const [a, b] = await pair(s, over);
  for (let history = 0; history < runs; history++) {
    const random = seeded(history + 1);
    const ids = [newId(), newId()];
    const expected = new Map<string, { stamp: string; values: unknown[] }>();
    const trail: string[] = [];

    /** Notes what `fn` wrote: the groups whose stamp it changed. */
    const noted = async (d: Device, fn: () => Promise<unknown>) => {
      const before = new Map(ids.map((id) => [id, row(d, 'pots', id)?.stamps ?? {}]));
      await fn();
      for (const id of ids) {
        const after = row(d, 'pots', id);
        for (const [group, stamp] of Object.entries(after?.stamps ?? {})) {
          const key = `${id} ${group}`;
          if (before.get(id)![group] === stamp || stamp <= (expected.get(key)?.stamp ?? '')) continue;
          expected.set(key, { stamp, values: groupsOf('pots')[group]!.map((c) => after![c] ?? null) });
        }
      }
    };

    const write = (d: Device) => {
      const id = ids[random(2)]!;
      const kind = random(5);
      return noted(d, () =>
        d.engine.edit(newId(), (tx) => {
          if (kind === 0) tx.remove('pots', id);
          else if (kind < 3) tx.put('pots', id, { name: `name ${random(1000)}` });
          else tx.put('pots', id, { emptyG: random(1000) });
        }),
      );
    };
    const undo = (d: Device) => {
      const step = d.store.contents.undo.at(-1);
      return step ? noted(d, () => d.engine.undo(step.opId)) : Promise.resolve();
    };

    for (let step = 0; step < 14; step++) {
      const d = random(2) ? a : b;
      const what = random(12);
      trail.push(`${d === a ? 'a' : 'b'}${what}`);
      if (what < 4) await write(d);
      else if (what === 4) await undo(d);
      else if (what === 5) d.online = !d.online;
      else if (what === 6) d.skew = (random(3) - 1) * 50_000;
      else if (what === 7) d.lose = (path) => (path === '/api/push' ? 'reply' : null);
      else if (what === 8) d.lose = (path) => (path === '/api/push' ? 'request' : null);
      else if (what === 9) await d.restart();
      else {
        if (what === 11) {
          await write(d);
          let once = true;
          d.during = async (path) => {
            if (path !== (random(2) ? '/api/push' : '/api/pull') || !once) return;
            once = false;
            await write(d);
          };
        }
        await d.engine.sync();
        d.during = null;
      }
    }
    await settle(a, b);
    const server = await onServer(s, 'pots');
    for (const [key, { stamp, values }] of expected) {
      const [id, group] = key.split(' ') as [string, string];
      const columns = groupsOf('pots')[group]!;
      for (const [where, found] of [
        ['server', server.get(id)],
        ['a', row(a, 'pots', id)],
        ['b', row(b, 'pots', id)],
      ] as const) {
        expect(
          [found?.stamps[group], ...columns.map((c) => found?.[c] ?? null)],
          `history ${history} (${trail.join(' ')}): ${group} on ${where}`,
        ).toEqual([stamp, ...values]);
      }
    }
    for (const d of [a, b]) expect(d.engine.state()).toMatchObject({ unsent: 0, rejected: 0 });
  }
}

const RUNS = process.env.GITHUB_REF === 'refs/heads/main' ? 500 : 50;

describe('two phones, one of them often offline', () => {
  it(
    `lose no entry over ${RUNS} histories`,
    async () => {
      await histories(await serve(), RUNS);
    },
    RUNS * 1_000 + 30_000,
  );

  it('fails if a reply overwrites what was changed meanwhile', async () => {
    const careless: typeof mergeRow = (_, server) => server!;
    await expect(histories(await serve(), RUNS, { merge: careless })).rejects.toThrow(/history \d+/);
  }, 120_000);

  it('fails if a later edit does not bring a removed row back', async () => {
    const s = await serve();
    await breakFunction(
      s.w.db,
      'private.merge_row()',
      'loop\n      if coalesce',
      "loop\n      if g <> 'life' and coalesce",
    );
    await expect(histories(s, RUNS)).rejects.toThrow(/history \d+/);
  }, 120_000);
});

const PEOPLE: Record<string, string> = { 'person-a': personA, 'person-b': personB };

/**
 * Two phones with two tabs each, on which the person changes, with clocks that are
 * a day or an hour wrong, lost replies, killed tabs and edits at any moment. What
 * a tab took ends on the server, a tab of a former person takes nothing, and no
 * phone keeps the weight of who signed out of it.
 */
async function households(s: Served, runs: number): Promise<void> {
  const phones = [];
  for (const person of Object.keys(PEOPLE)) {
    const first = await device(s, person);
    const second = await appOn(s, first.database, first.from, person);
    const tabs = [first, second].map((d) => ({ d, person }));
    phones.push({ person, tabs, from: first.from });
  }
  type Home = (typeof phones)[number];
  type Open = Home['tabs'][number];
  /** The names of the pots that were taken, and who may rename each. */
  const pots = new Map<string, { name: string; phone: Home }>();
  const weights = new Map<string, number>();
  let made = 0;

  /** A tab of the person the phone has takes it; any other takes nothing. */
  const take = async (phone: Home, tab: Open, fn: (tx: Tx) => void): Promise<boolean> => {
    const current = tab.person === phone.person;
    try {
      await edit(tab.d, fn);
    } catch (error) {
      expect([current, String(error)]).toEqual([false, 'Error: Not signed in']);
      return false;
    }
    expect(current, 'a tab of a former person took an entry').toBe(true);
    return true;
  };
  const add = async (phone: Home, tab: Open) => {
    const id = newId();
    const name = `entry ${++made}`;
    if (await take(phone, tab, (tx) => void tx.put('pots', id, { name }))) pots.set(id, { name, phone });
  };
  const rename = async (phone: Home, tab: Open) => {
    await tab.d.store.look();
    const id = [...pots].find(([id, pot]) => pot.phone === phone && row(tab.d, 'pots', id))?.[0];
    const name = `entry ${++made}`;
    if (id && (await take(phone, tab, (tx) => void tx.put('pots', id, { name }))))
      pots.set(id, { name, phone });
  };
  const weigh = async (phone: Home, tab: Open) => {
    const personId = PEOPLE[tab.person]!;
    const date = new Date(Date.UTC(2028, 0, ++made)).toISOString().slice(0, 10);
    const kg = 50 + (made % 40);
    if (await take(phone, tab, (tx) => void tx.put('weight_entries', { personId, date }, { kg }))) {
      weights.set(`${personId} ${date}`, kg);
    }
  };

  const reach = (phone: Home) => {
    for (const { d } of phone.tabs) {
      d.online = true;
      d.lose = null;
      d.during = null;
      d.changing = null;
    }
  };
  /** Sends all, signs out, and the other person signs in on the same phone. */
  const changePerson = async (phone: Home, tab: Open) => {
    if (tab.person !== phone.person) return;
    reach(phone);
    await tab.d.engine.sync();
    expect(tab.d.engine.state()).toMatchObject({ server: expect.stringMatching(/ok|restored/), unsent: 0 });
    // What the store holds, not only what this tab has read of it.
    await tab.d.store.look();
    expect([...tab.d.store.contents.records.values()].filter((r) => r.dirty)).toEqual([]);
    expect((await call(s, phone.from, '/api/signout', { body: {} })).status).toBe(200);
    await tab.d.engine.forget();
    const next = Object.keys(PEOPLE).find((person) => person !== phone.person)!;
    // The phone's network account changes with the person.
    phone.from.login = `login of ${next}`;
    phone.person = next;
    tab.person = next;
    expect(await tab.d.signIn(next)).toBe(true);
    await tab.d.engine.sync();
  };

  for (let history = 0; history < runs; history++) {
    const random = seeded(history + 1);
    const trail: string[] = [];
    try {
      for (let step = 0; step < 14; step++) {
        const at = random(2);
        const phone = phones[at]!;
        const which = random(2);
        const tab = phone.tabs[which]!;
        const other = phone.tabs[1 - which]!;
        const what = random(15);
        trail.push(`${at}${which}:${what}`);
        if (what < 2) await add(phone, tab);
        else if (what === 2 || what > 12) await rename(phone, tab);
        else if (what === 3) await weigh(phone, tab);
        else if (what === 4) {
          const online = !tab.d.online;
          for (const { d } of phone.tabs) d.online = online;
        } else if (what === 5) {
          // Some the server leaves alone, some it would not.
          const skews = [-86_400_000, -50_000, 0, 50_000, 90_000, 3_600_000, 30 * 86_400_000];
          const skew = skews[random(skews.length)]!;
          for (const { d } of phone.tabs) d.skew = skew;
        } else if (what === 6) {
          const lost = random(2) ? 'reply' : 'request';
          tab.d.lose = (path) => (path === '/api/push' ? lost : null);
        } else if (what === 7) {
          await tab.d.restart();
          tab.person = phone.person;
        } else if (what === 8) await tab.d.engine.sync();
        else if (what === 9) await changePerson(phone, tab);
        else if (what === 10) {
          const path = ['/api/pull', '/api/push', '/api/me'][random(3)]!;
          const [by, then] = [random(2) ? tab : other, random(3)];
          tab.d.during = async (answered) => {
            if (answered !== path) return;
            tab.d.during = null;
            if (then === 0) await changePerson(phone, other);
            else await (then === 1 ? add : weigh)(phone, by);
          };
          await tab.d.engine.sync();
          tab.d.during = null;
        } else {
          let count = 0;
          let taken: Promise<void> | null = null;
          const [by, before] = [random(2) ? tab : other, random(6)];
          await add(phone, tab);
          tab.d.changing = () => {
            if (count++ !== before) return;
            tab.d.changing = null;
            taken = add(phone, by);
          };
          await tab.d.engine.sync();
          tab.d.changing = null;
          await taken;
        }
      }

      for (const phone of phones) {
        reach(phone);
        for (const tab of phone.tabs) {
          await tab.d.restart();
          tab.person = phone.person;
        }
      }
      for (const phone of [...phones, phones[0]!]) await phone.tabs[0]!.d.engine.sync();
      const server = await onServer(s, 'pots');
      for (const [id, { name }] of pots) {
        expect(server.get(id)?.name, `${name} on the server`).toBe(name);
        for (const { tabs } of phones) expect(row(tabs[0]!.d, 'pots', id), name).toEqual(server.get(id));
      }
      const stored = [...(await onServer(s, 'weight_entries')).values()];
      const found = new Map(stored.map((w) => [`${String(w.personId)} ${String(w.date)}`, Number(w.kg)]));
      for (const [key, kg] of weights) expect(found.get(key), `weight ${key}`).toBe(kg);
      for (const { person, tabs } of phones) {
        const { d } = tabs[0]!;
        expect(d.engine.state()).toMatchObject({ unsent: 0, rejected: 0 });
        expect(d.store.contents.meta.identity).toMatchObject({ name: person, personId: PEOPLE[person] });
        expect(held(d, 'weight_entries').filter((w) => w.personId !== PEOPLE[person])).toEqual([]);
      }
    } catch (error) {
      throw new Error(`history ${history} (${trail.join(' ')})`, { cause: error });
    }
  }
}

describe('two phones with two tabs, and people who change', () => {
  afterEach(() => void vi.unstubAllGlobals());

  it.each([
    ['whose tabs tell each other', true],
    ['whose tabs hear nothing', false],
  ])(
    `lose and leak nothing, ${RUNS / 2} histories, %s`,
    async (_, told) => {
      if (!told) vi.stubGlobal('BroadcastChannel', undefined);
      await households(await serve(), RUNS / 2);
    },
    RUNS * 1_000 + 30_000,
  );
});

// Fixed cases ------------------------------------------------------------------------

/**
 * So that what comes next is later by its stamp too: two changes in one
 * millisecond are told apart by the phones' letters, which are drawn by chance.
 */
const aMoment = () => new Promise<void>((done) => setTimeout(done, 10));

const milk = (d: Device) =>
  edit(
    d,
    (tx) =>
      void tx.put(
        'list_items',
        { source: 'manual', list: 'week', part: 1, planId: null },
        { text: 'Milk', packs: [] },
      ),
  );

describe('fixed cases', () => {
  it('keeps both "Milk" that were added apart', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    await milk(a);
    await milk(b);
    await settle(a, b);
    for (const d of [a, b]) {
      expect(held(d, 'list_items').filter((i) => i.text === 'Milk')).toHaveLength(2);
    }
    await same(s, [a, b], 'list_items');
  });

  it('keeps a tick and an edit, and brings back what was edited after a removal', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    await milk(a);
    await settle(a, b);
    const { id } = held(a, 'list_items').find((i) => i.text === 'Milk')!;
    await edit(a, (tx) => void tx.put('list_items', id, { checked: true }));
    await edit(b, (tx) => void tx.put('list_items', id, { text: 'Oat drink' }));
    await settle(a, b);
    expect(row(b, 'list_items', id)).toMatchObject({ checked: true, text: 'Oat drink', deleted: false });
    await edit(a, (tx) => tx.remove('list_items', id));
    await aMoment();
    await edit(b, (tx) => void tx.put('list_items', id, { checked: false }));
    await settle(a, b);
    expect(row(a, 'list_items', id)).toMatchObject({ deleted: false, checked: false });
    await same(s, [a, b], 'list_items', [id]);
  });

  it('lets a later edit win over an earlier one, however long a reply was on its way', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'first' }));
    await settle(a, b);
    b.during = () => new Promise((done) => setTimeout(done, 1_500));
    await b.engine.sync();
    b.during = null;
    await edit(a, (tx) => tx.remove('pots', id));
    await aMoment();
    await edit(b, (tx) => void tx.put('pots', id, { name: 'after the removal' }));
    await settle(a, b);
    expect(row(a, 'pots', id)).toMatchObject({ deleted: false, name: 'after the removal' });
    await same(s, [a, b], 'pots', [id]);
  });

  it("keeps another account out of a phone that holds someone's entries", async () => {
    const s = await serve();
    const [a] = await pair(s);
    expect(await a.engine.signedIn('person-b')).toBe(false);
    expect(a.store.contents.meta.identity?.name).toBe('person-a');
    expect(a.engine.state().account).toBe('in');
  });

  /** How far the phone's correction is from `ms`. */
  const offBy = (d: Device, ms: number) => Math.abs(d.store.contents.meta.correction - ms);
  const slowly = () => new Promise<void>((done) => setTimeout(done, 1_500));

  it('keeps its correction over a slow reply, also after a restart', async () => {
    const s = await serve();
    const [a] = await pair(s);
    a.skew = 3_600_000;
    await a.engine.sync();
    expect(offBy(a, -3_600_000)).toBeLessThan(500);
    a.during = slowly;
    await a.engine.sync();
    expect(offBy(a, -3_600_000)).toBeLessThan(500);
    a.during = null;
    await a.restart();
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'stamped after a restart' }));
    const stamp = Object.values(row(a, 'pots', id)!.stamps)[0]!;
    expect(Math.abs(parseStamp(stamp)!.ms - Date.now())).toBeLessThan(500);
  });

  // A reply a minute on its way: the correction held still fits it, and is not
  // moved to whichever end of what the reply allows.
  it.each([3_600_000, -3_600_000])('keeps the correction it holds, the clock %i ms off', async (off) => {
    const s = await serve();
    const [a] = await pair(s);
    a.skew = off;
    await a.engine.sync();
    expect(offBy(a, -off)).toBeLessThan(500);
    a.during = async () => {
      a.during = null;
      a.skew += 60_000;
    };
    await a.engine.sync();
    expect(offBy(a, -off)).toBeLessThan(500);
  });

  it('follows a clock that is set back while a request is on its way', async () => {
    const s = await serve();
    const [a] = await pair(s);
    a.during = async () => void (a.skew = -3_600_000);
    await a.engine.sync();
    expect(offBy(a, 3_600_000)).toBeLessThan(500);
  });

  // For the phone, a sleep during a request and a clock set ahead during it look
  // the same: the correction still fits the reply, and is kept until the next.
  it('keeps its correction over a sleep during a request, and follows a clock set ahead', async () => {
    const s = await serve();
    const [a] = await pair(s);
    a.during = async () => void (a.skew = 3_600_000);
    await a.engine.sync();
    expect(offBy(a, 0)).toBeLessThan(500);
    a.during = null;
    await a.engine.sync();
    expect(offBy(a, -3_600_000)).toBeLessThan(500);
  });

  it('keeps both chosen plans of a week until one is chosen', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const plans = [newId(), newId()];
    for (const [i, d] of [a, b].entries()) {
      await edit(d, (tx) => {
        tx.put('week_plans', plans[i]!, { weekStart: '2027-03-07', shoppingDay: '2027-03-08', chains: [] });
        tx.choosePlan(plans[i]!);
      });
    }
    await settle(a, b);
    expect(a.engine.state().planConflicts).toContainEqual({
      weekStart: '2027-03-07',
      planIds: [...plans].sort(),
    });
    await edit(a, (tx) => tx.choosePlan(plans[1]!));
    await settle(a, b);
    expect(b.engine.state().planConflicts.filter((c) => c.weekStart === '2027-03-07')).toEqual([]);
    expect(b.engine.snapshot().planInfo.get(plans[1]!)?.chosen).toBe(true);
  });

  it('keeps allergies that each phone added', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const add = (d: Device, ref: string) =>
      edit(d, (tx) => void tx.put('exclusions', { personId: personA, kind: 'label', ref }, {}));
    await add(a, 'celery');
    await add(b, 'mustard');
    await settle(a, b);
    for (const d of [a, b]) {
      expect(held(d, 'exclusions').map((e) => e.ref)).toEqual(expect.arrayContaining(['celery', 'mustard']));
    }
  });

  it('lets "cooked" beat a recipe swap, says so, and lets who knows take it back', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const [plan, batch] = [newId(), newId()];
    await edit(a, (tx) => {
      tx.put('week_plans', plan, { weekStart: '2027-03-07', shoppingDay: '2027-03-08', chains: [] });
      tx.put('batches', batch, { planId: plan, recipeId: 'lentil-stew', scale: 1, cookDate: '2027-03-09' });
    });
    await settle(a, b);
    const log = { batchId: batch, group: null, cookedOn: '2027-03-09', netGrams: 100, potId: null };
    await edit(a, (tx) => tx.cookBatch(batch, [log], []));
    // Later by the clock, on the phone that has not heard of it.
    await edit(b, (tx) => void tx.put('batches', batch, { recipeId: 'bean-soup' }));
    await settle(a, b);
    for (const d of [a, b]) {
      expect(row(d, 'batches', batch)).toMatchObject({ recipeId: 'lentil-stew', cookedOn: '2027-03-09' });
    }
    expect(b.engine.state().overruled).toEqual([batch]);
    expect(a.engine.state().overruled).toEqual([]);
    await edit(b, (tx) => void tx.put('batches', batch, { cookedOn: null }));
    await settle(b, a);
    expect(row(a, 'batches', batch)!.cookedOn).toBeNull();
    expect(b.engine.state().overruled).toEqual([]);
  });

  it('lets a person beat what the app writes by itself, in both orders', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const ids = [newId(), newId()];
    await edit(a, (tx) =>
      tx.auto((auto) => ids.forEach((id) => auto.put('pots', id, { name: 'from the app' }))),
    );
    await settle(a, b);
    const byApp = (d: Device, id: string) =>
      edit(d, (tx) => tx.auto((auto) => void auto.put('pots', id, { name: 'from the app, later' })));
    const byPerson = (d: Device, id: string) => edit(d, (tx) => void tx.put('pots', id, { name: 'by hand' }));
    await byPerson(a, ids[0]!);
    await byApp(b, ids[0]!);
    await byApp(b, ids[1]!);
    b.skew = -60_000;
    await byPerson(a, ids[1]!);
    await settle(b, a);
    for (const id of ids) expect(row(b, 'pots', id)!.name).toBe('by hand');
    await same(s, [a, b], 'pots', ids);
  });
});

// A wrong clock, lost replies ---------------------------------------------------------

describe('a phone whose clock is wrong', () => {
  it('moves its stamps back before sending, and undo still works', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'first', emptyG: 1 }));
    await settle(a, b);
    a.online = false;
    a.skew = 3_600_000;
    await a.engine.edit('mine', (tx) => void tx.put('pots', id, { name: 'an hour ahead' }));
    a.online = true;
    a.lose = (path) => (path === '/api/push' ? 'reply' : null);
    await a.engine.sync();
    // As far ahead as the server leaves alone, and no further.
    const moved = Number(row(a, 'pots', id)!.stamps.name!.slice(2, 15));
    expect(moved).toBeLessThanOrEqual(Date.now() + AHEAD_MS);
    expect(moved).toBeGreaterThan(Date.now() + AHEAD_MS - 10_000);
    // Sent again, it keeps the time it was moved to and does not beat what came since.
    await b.engine.sync();
    await edit(b, (tx) => void tx.put('pots', id, { emptyG: 5 }));
    await b.engine.sync();
    await a.engine.sync();
    expect(await a.engine.undo('mine')).toEqual({ ok: true });
    await settle(a, b);
    expect(row(b, 'pots', id)).toMatchObject({ name: 'first', emptyG: 5 });
    await same(s, [a, b], 'pots', [id]);
  });

  it('keeps a change that follows one the server took a little ahead', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    a.skew = 90_000;
    await edit(a, (tx) => void tx.put('pots', id, { name: 'a little ahead' }));
    await a.engine.sync();
    a.skew = 3_600_000;
    await edit(a, (tx) => void tx.put('pots', id, { name: 'an hour ahead' }));
    await settle(a, b);
    expect(row(a, 'pots', id)!.name).toBe('an hour ahead');
    await same(s, [a, b], 'pots', [id]);
  });

  it('does not beat the other phone by sending again after a lost reply', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'first' }));
    await settle(a, b);
    a.skew = 3_600_000;
    await edit(a, (tx) => void tx.put('pots', id, { name: 'from a' }));
    a.lose = (path) => (path === '/api/push' ? 'reply' : null);
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ server: 'offline', unsent: 1 });
    await b.engine.sync();
    await edit(b, (tx) => void tx.put('pots', id, { name: 'from b, later' }));
    await b.engine.sync();
    await settle(a, b);
    expect(row(a, 'pots', id)!.name).toBe('from b, later');
  });
});

// Read, wait, write ----------------------------------------------------------------------

describe('what is done while a sync is under way', () => {
  it('keeps an edit made just before anything is stored, with the clock ahead', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    let at = 0;
    // Once for every time the sync stores something.
    for (; at < 20; at++) {
      const id = newId();
      a.online = false;
      a.skew = (at + 1) * 600_000;
      await edit(a, (tx) => void tx.put('pots', id, { name: 'first' }));
      a.online = true;
      let count = 0;
      let made: Promise<void> | null = null;
      a.changing = () => {
        if (count++ !== at) return;
        a.changing = null;
        made = edit(a, (tx) => void tx.put('pots', id, { name: `at ${at}` }));
      };
      await a.engine.sync();
      if (!made) break;
      await made;
      await settle(a, b);
      expect(row(a, 'pots', id)!.name, `before write ${at}`).toBe(`at ${at}`);
      await same(s, [a, b], 'pots', [id]);
    }
    expect(at).toBeGreaterThan(4);
  });

  it('fetches the weight again that is kept again meanwhile', async () => {
    const s = await serve();
    const [a] = await pair(s);
    await a.engine.keepWeightHere(false);
    await a.engine.sync();
    expect(held(a, 'weight_entries')).toEqual([]);
    a.during = async (path) => {
      if (path !== '/api/pull') return;
      a.during = null;
      await a.engine.keepWeightHere(true);
    };
    await a.engine.sync();
    await a.engine.sync();
    expect(held(a, 'weight_entries').length).toBeGreaterThan(0);
  });

  it('lets only one of two accounts take a new phone that signs both in at once', async () => {
    const send: Send = () => Promise.reject(new Error('offline'));
    const tab = async () => createEngine({ store: await openStore(newDevice, 'phone-at-once'), send });
    const [first, second] = [await tab(), await tab()];
    open.push(async () => {
      first.close();
      second.close();
    });
    expect(await Promise.all([first.signedIn('person-a'), second.signedIn('person-b')])).toEqual([
      true,
      false,
    ]);
  });
});

/** As a phone whose storage takes nothing more. */
const fullPhone = () =>
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('no room', 'QuotaExceededError');
  });

// Signing out ----------------------------------------------------------------------------

describe('signing out', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** One after another, as the browser's locks between tabs. */
  function locks() {
    let last: Promise<unknown> = Promise.resolve();
    return {
      request: (_: string, fn: () => Promise<unknown>) => {
        const turn = last.then(fn);
        last = turn.catch(() => {});
        return turn;
      },
    };
  }
  /**
   * A reply that does not come until the test lets it. A request counts in `calls` before the
   * server has answered it: `held` waits until the reply is there to be let, and letting it
   * earlier fails instead of leaving the round waiting for good.
   */
  function hang(d: Device) {
    let answer: (() => void) | undefined;
    d.during = () => new Promise<void>((done) => (answer = done));
    return {
      held: () => vi.waitFor(() => expect(answer).toBeDefined()),
      answer: () => answer!(),
    };
  }
  const twoTabs = async (s: Served) => {
    const a = await device(s);
    return [a, await appOn(s, a.database, a.from, 'person-a')] as const;
  };

  it('brings back nothing of a round under way after "Delete all data"', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    await edit(b, (tx) => void tx.put('pots', newId(), { name: 'from before' }));
    await b.engine.sync();
    // Everything is fetched again, from the start, as after the wipe.
    await a.engine.keepWeightHere(true);
    let wiped: Promise<void> | undefined;
    // As the first answer is stored.
    a.changing = () => {
      a.changing = null;
      wiped = a.engine.wiped();
    };
    await a.engine.sync();
    await wiped;
    expect([...a.store.contents.records.keys()]).toEqual([]);
  });

  it('forgets with the data what the last round said', async () => {
    const s = await serve();
    const a = await device(s);
    s.status = { full: false, notices: [{ code: 'spaceLow', since: '2027-01-01T00:00:00.000Z' }] };
    await a.engine.sync();
    a.refuse = (path) => (path === '/api/pull' ? 503 : null);
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ server: 'unreachable', notices: s.status.notices });
    const told: string[] = [];
    a.engine.onState((state) => told.push(state.server));
    await a.engine.wiped();
    expect(a.engine.state()).toMatchObject({ server: 'ok', notices: [] });
    expect(told.at(-1)).toBe('ok');
  });

  it('does not wait for another tab whose request gets no answer', async () => {
    vi.stubGlobal('navigator', { locks: locks() });
    const s = await serve();
    const [a, tab] = await twoTabs(s);
    tab.calls.length = 0;
    const reply = hang(tab);
    const round = tab.engine.sync();
    await reply.held();
    await a.engine.forget();
    expect([...a.store.contents.records.keys()]).toEqual([]);
    reply.answer();
    await round;
  }, 10_000);

  it('stores no reply that a newer round has overtaken', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const tab = await appOn(s, a.database, a.from, 'person-a');
    const id = newId();
    await edit(b, (tx) => void tx.put('pots', id, { name: 'first' }));
    await b.engine.sync();
    tab.calls.length = 0;
    const reply = hang(tab);
    const round = tab.engine.sync();
    await reply.held();
    await edit(b, (tx) => void tx.put('pots', id, { name: 'second' }));
    await b.engine.sync();
    await a.engine.forget();
    expect(await a.signIn()).toBe(true);
    await a.engine.sync();
    tab.during = null;
    reply.answer();
    await round;
    await a.engine.sync();
    expect(row(a, 'pots', id)?.name).toBe('second');
  });

  it('gives a request as long as the server gives it', () => {
    expect(SEND_LIMIT).toBeGreaterThanOrEqual(LIMITS.requestTimeout + SEND_TIMEOUT);
  });

  it('does not wait for a request of its own that gets no answer', async () => {
    const s = await serve();
    const a = await device(s);
    a.calls.length = 0;
    const reply = hang(a);
    const round = a.engine.sync();
    await reply.held();
    await a.engine.forget();
    await round;
    expect(a.engine.state().account).toBe('out');
    expect([...a.store.contents.records.keys()]).toEqual([]);
    reply.answer();
  });

  it('sends nothing more of a round once it has begun', async () => {
    const s = await serve();
    const a = await device(s);
    a.calls.length = 0;
    let out: Promise<void> | undefined;
    // Between two requests, as the first answer is stored.
    a.changing = () => {
      a.changing = null;
      hang(a);
      out = a.engine.forget();
    };
    await a.engine.sync();
    await out;
    expect(a.calls.length).toBe(1);
  });

  it('says that the server does not answer where a request gets none', async () => {
    const s = await serve();
    const a = await device(s, 'person-a', { sendLimit: 2 * 1000 });
    const reply = hang(a);
    await a.engine.sync();
    expect(a.engine.state().server).toBe('unreachable');
    await reply.held();
    reply.answer();
  }, 10_000);

  it('asks once more on "Try again", and goes on with that answer while the first is still out', async () => {
    const s = await serve();
    const a = await device(s);
    const reply = hang(a);
    a.calls.length = 0;
    const round = a.engine.sync();
    await reply.held();
    a.during = null;
    a.engine.retry();
    await round;
    expect(a.engine.state().server).toBe('ok');
    expect(a.calls.length).toBeGreaterThan(1);
    reply.answer();
  }, 10_000);

  /** A round whose first request waits for `answer`; the later ones are answered at once. */
  async function held(a: Device) {
    const reply = hang(a);
    a.calls.length = 0;
    const round = a.engine.sync();
    await reply.held();
    a.during = null;
    return { round, answer: reply.answer };
  }

  it.each([
    ['is lost', (a: Device) => (a.lose = () => 'request')],
    [
      'is one too many for the server',
      (a: Device) =>
        (a.refuse = () => {
          a.refuse = null;
          return 503;
        }),
    ],
  ])('goes on waiting for the first request where the second %s', async (_, spoil) => {
    const s = await serve();
    const a = await device(s);
    const first = await held(a);
    spoil(a);
    // The try is over, the round is not.
    await a.engine.retry();
    expect(a.calls.length).toBe(2);
    expect(a.engine.state().server).toBe('syncing');
    first.answer();
    await first.round;
    expect(a.engine.state().server).toBe('ok');
  });

  it('gives each try the whole time for an answer', async () => {
    const s = await serve();
    const limit = 2 * 1000;
    const a = await device(s, 'person-a', { sendLimit: limit });
    const answers: (() => void)[] = [];
    a.during = () => new Promise<void>((done) => answers.push(done));
    const round = a.engine.sync();
    const wait = () => new Promise((done) => setTimeout(done, 0.6 * limit));
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await wait();
    void a.engine.retry();
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    await wait();
    // Longer than the limit since the first, not since the second.
    expect(a.engine.state().server).toBe('syncing');
    a.during = null;
    answers[1]!();
    await round;
    expect(a.engine.state().server).toBe('ok');
  }, 20_000);

  it('leaves another tab signed out where the whole database was deleted', async () => {
    const s = await serve();
    const [a, tab] = await twoTabs(s);
    const put = fullPhone();
    await a.engine.forget();
    put.mockRestore();
    tab.calls.length = 0;
    // Before anything is stored anew, so that nothing tells it who is signed in.
    await tab.engine.sync();
    expect(tab.engine.state().account).toBe('out');
    expect(tab.calls).toEqual([]);
    expect([...tab.store.contents.records.keys()]).toEqual([]);
  });

  it('starts no round during a sign-out', async () => {
    const s = await serve();
    const a = await device(s);
    const seen: string[] = [];
    a.engine.onState((state) => seen.push(state.server));
    a.calls.length = 0;
    const out = a.engine.forget();
    const round = a.engine.sync();
    await Promise.all([out, round]);
    expect(seen).not.toContain('syncing');
    expect(a.calls).toEqual([]);
  });

  it('erases everything also where the phone is full', async () => {
    const s = await serve();
    const [a, tab] = await twoTabs(s);
    expect(a.engine.snapshot().weight.length).toBeGreaterThan(0);
    const put = fullPhone();
    await a.engine.forget();
    expect(a.engine.state().account).toBe('out');
    expect(a.engine.snapshot()).toMatchObject({ me: null, weight: [], pots: [] });
    put.mockRestore();
    const again = await openStore(newDevice, a.database);
    expect([...again.contents.records.keys()]).toEqual([]);
    expect(again.contents.meta).toMatchObject({ account: 'out', identity: null });
    again.close();
    await tab.engine.sync();
    expect(tab.engine.snapshot().weight).toEqual([]);
    // And the phone can be signed in again.
    expect(await a.signIn()).toBe(true);
    await a.engine.sync();
    expect(a.engine.snapshot().weight.length).toBeGreaterThan(0);
  });

  it('says so where the entries can not be erased at all, and does not hang after it', async () => {
    const s = await serve();
    const a = await device(s);
    const tab = await appOn(s, a.database, a.from, 'person-a', { openLimit: 500 });
    // A connection that does not make way keeps the database from being deleted.
    const stuck = await new Promise<IDBDatabase>((done) => {
      const asked = indexedDB.open(a.database);
      asked.onsuccess = () => done(asked.result);
    });
    const put = fullPhone();
    await expect(a.engine.forget()).rejects.toThrow('Not erased');
    put.mockRestore();
    const pot = (tx: Tx) => void tx.put('pots', newId(), { name: 'new' });
    await expect(edit(a, pot)).rejects.toThrow('still in use');
    await expect(edit(tab, pot)).rejects.toThrow('does not open');
    await expect(a.engine.forget()).rejects.toThrow('Not erased');
    // Once the other one closes, the delete goes through after all.
    stuck.close();
    await expect
      .poll(async () => {
        await a.engine.sync().catch(() => {});
        return a.engine.state().account;
      })
      .toBe('out');
    expect([...a.store.contents.records.keys()]).toEqual([]);
    expect(await a.signIn()).toBe(true);
    await a.engine.sync();
    expect(a.engine.state().server).toBe('ok');
  });
});

// A second tab ---------------------------------------------------------------------------

describe.each([
  ['told by the tab that changed it', true],
  ['that hears nothing', false],
])('a second tab %s', (_, told) => {
  afterEach(() => void vi.unstubAllGlobals());

  async function opened() {
    if (!told) vi.stubGlobal('BroadcastChannel', undefined);
    const s = await serve();
    const a = await device(s, 'person-a');
    const tab = await appOn(s, a.database, a.from, 'person-a');
    expect(tab.engine.snapshot().weight.length).toBeGreaterThan(0);
    const signOut = async () => {
      expect((await call(s, a.from, '/api/signout', { body: {} })).status).toBe(200);
      await a.engine.forget();
    };
    const otherSignsIn = async () => {
      // The phone's network account changes with them: one belongs to one account.
      a.from.login = 'login of person-b';
      const body = { name: 'person-b', password: passwordOf('person-b'), confirm: true };
      expect((await call(s, a.from, '/api/signin', { body })).body).toEqual({ result: 'ok' });
      expect(await a.engine.signedIn('person-b')).toBe(true);
      await a.engine.sync();
    };
    return { s, a, tab, signOut, otherSignsIn };
  }
  const weigh = (d: Device) =>
    edit(d, (tx) => void tx.put('weight_entries', { personId: personA, date: '2027-03-01' }, { kg: 60 }));
  /** What the phone holds is the other person's, and nothing of the former one. */
  async function onlyTheOther(a: Device) {
    await a.store.look();
    expect(a.store.contents.meta.identity).toMatchObject({ name: 'person-b', personId: personB });
    expect(held(a, 'weight_entries').filter((w) => w.personId === personA)).toEqual([]);
    expect(a.engine.state().unsent).toBe(0);
  }
  const hidden = (tab: Device) => {
    expect(tab.engine.snapshot()).toMatchObject({ me: null, weight: [], pots: [] });
    expect(tab.engine.state()).toMatchObject({ account: 'out', unsent: 0, rejected: 0, notices: [] });
  };

  it('stores and shows nothing after a sign-out', async () => {
    const { a, tab, signOut } = await opened();
    await signOut();
    if (told) await vi.waitFor(() => hidden(tab));
    await expect(weigh(tab)).rejects.toThrow('Not signed in');
    hidden(tab);
    expect(await tab.engine.undo('any')).toEqual({ ok: false, reason: 'unknown' });
    await tab.engine.keepWeightHere(false);
    await a.store.look();
    expect([...a.store.contents.records.keys()]).toEqual([]);
    expect(a.store.contents.meta).toMatchObject({ account: 'out', identity: null, keepsWeight: true });
  });

  it('stores, sends and shows nothing once another person has signed in', async () => {
    const { a, tab, signOut, otherSignsIn } = await opened();
    await signOut();
    await otherSignsIn();
    if (told) await vi.waitFor(() => hidden(tab));
    tab.calls.length = 0;
    await tab.engine.sync();
    expect(tab.calls).toEqual([]);
    hidden(tab);
    await expect(weigh(tab)).rejects.toThrow('Not signed in');
    await tab.engine.forget();
    await onlyTheOther(a);
    // Signing in there as the person the phone now has shows that one.
    expect(await tab.engine.signedIn('person-a')).toBe(false);
    hidden(tab);
    expect(await tab.engine.signedIn('person-b')).toBe(true);
    expect(tab.engine.snapshot().me).toBe(personB);
  });

  it('sends again what its person entered, once that one is back', async () => {
    const { s, a, tab, signOut, otherSignsIn } = await opened();
    await signOut();
    await otherSignsIn();
    await tab.engine.sync();
    hidden(tab);
    await signOut();
    a.from.login = 'login of person-a';
    expect(await a.signIn()).toBe(true);
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'back again' }));
    await tab.engine.sync();
    expect((await onServer(s, 'pots')).get(id)?.name).toBe('back again');
  });

  it.each(['/api/pull', '/api/push', '/api/me'])(
    'leaves the other person alone when they change while %s is answered',
    async (at) => {
      const { a, tab, signOut, otherSignsIn } = await opened();
      await edit(tab, (tx) => void tx.put('pots', newId(), { name: 'unsent' }));
      await weigh(tab);
      tab.during = async (path) => {
        if (path !== at) return;
        tab.during = null;
        await signOut();
        await otherSignsIn();
        tab.calls.length = 0;
      };
      tab.calls.length = 0;
      await tab.engine.sync();
      expect(tab.during).toBeNull();
      expect(tab.calls).toEqual([]);
      hidden(tab);
      await onlyTheOther(a);
    },
  );

  it('does not try again once the phone is someone else’s', async () => {
    const { tab, signOut, otherSignsIn } = await opened();
    tab.refuse = () => 401;
    tab.during = async () => {
      tab.during = null;
      await signOut();
      await otherSignsIn();
    };
    tab.calls.length = 0;
    await tab.engine.sync();
    expect(tab.calls).toHaveLength(1);
  });

  it('does not try again once the account has another person', async () => {
    const { a, tab } = await opened();
    tab.refuse = () => 401;
    tab.during = async () => {
      tab.during = null;
      await a.store.change((draft) =>
        draft.meta({ identity: { ...a.store.contents.meta.identity!, personId: null } }),
      );
    };
    tab.calls.length = 0;
    await tab.engine.sync();
    expect(tab.calls).toHaveLength(1);
  });

  // The other tab signs its person out, and this one signs the next one in.
  it('ends its own round where it signs in someone else meanwhile', async () => {
    const { s, a, tab, signOut } = await opened();
    await edit(await device(s, 'person-b'), (tx) => void tx.put('pots', newId(), { name: 'shared' }));
    await edit(tab, (tx) => void tx.put('pots', newId(), { name: 'unsent' }));
    let changed: Promise<void> | undefined;
    const change = async () => {
      await signOut();
      tab.from.login = 'login of person-b';
      const body = { name: 'person-b', password: passwordOf('person-b'), confirm: true };
      expect((await call(s, tab.from, '/api/signin', { body })).body).toEqual({ result: 'ok' });
      expect(await tab.engine.signedIn('person-b')).toBe(true);
      // Before the reply to the other person is here.
      tab.calls.length = 0;
    };
    tab.during = async () => {
      tab.during = null;
      await (changed = change());
    };
    await tab.engine.sync();
    await changed;
    expect(tab.calls).toEqual([]);
    await a.store.look();
    expect(a.store.contents.meta).toMatchObject({
      cursor: 0,
      identity: { name: 'person-b', householdId: null, personId: null },
    });
    expect([...a.store.contents.records.keys()]).toEqual([]);
  });

  it('does not ask the other person to sign in again because of its own old session', async () => {
    const { a, tab, signOut, otherSignsIn } = await opened();
    tab.refuse = () => 401;
    tab.during = async () => {
      tab.during = null;
      await signOut();
      await otherSignsIn();
    };
    await tab.engine.sync();
    await onlyTheOther(a);
    expect(a.store.contents.meta.account).toBe('in');
  });
});

// Refused rows, a full server, large sends ----------------------------------------------

const PUSHES = (d: Device) => d.calls.filter((c) => c.path === '/api/push');

describe('what the server does not take', () => {
  it('shows a bad row, sends the others, and tries it again after an edit', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const [good, bad] = [newId(), newId()];
    await edit(a, (tx) => {
      tx.put('pots', bad, { name: 'bad', emptyG: -1 });
      tx.put('pots', good, { name: 'good', emptyG: 1 });
    });
    await settle(a, b);
    expect(row(b, 'pots', good)!.name).toBe('good');
    expect(row(b, 'pots', bad)).toBeUndefined();
    expect(a.engine.state()).toMatchObject({ unsent: 1, rejected: 1, server: 'ok' });
    // Not sent again as it is.
    const before = PUSHES(a).length;
    await a.engine.sync();
    expect(PUSHES(a).length).toBe(before);
    // Still there after a restart, and tried again by a new release.
    await a.restart();
    expect(a.engine.state()).toMatchObject({ unsent: 1, rejected: 1 });
    a.release = 'next';
    await a.restart();
    expect(a.engine.state()).toMatchObject({ unsent: 1, rejected: 0 });
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ unsent: 1, rejected: 1 });
    await edit(a, (tx) => void tx.put('pots', bad, { emptyG: 2 }));
    await settle(a, b);
    expect(a.engine.state()).toMatchObject({ unsent: 0, rejected: 0 });
    expect(row(b, 'pots', bad)!.emptyG).toBe(2);
  });

  it('tries a row again whose parent was missing', async () => {
    const s = await serve();
    const [a] = await pair(s);
    const [plan, batch] = [newId(), newId()];
    await edit(a, (tx) => {
      tx.put('week_plans', plan, { weekStart: '2027-03-07', shoppingDay: 'soon', chains: [] });
      tx.put('batches', batch, { planId: plan, recipeId: 'lentil-stew', scale: 1, cookDate: '2027-03-09' });
    });
    await a.engine.sync();
    expect(a.store.contents.rejected.get(`batches/${batch}`)!.code).toBe('23503');
    await edit(a, (tx) => void tx.put('week_plans', plan, { shoppingDay: '2027-03-08' }));
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ unsent: 0, rejected: 0 });
  });

  it('says that the phone is full, instead of ok, at a sync and at an edit', async () => {
    const s = await serve();
    const [a] = await pair(s);
    for (const act of [
      () => a.engine.sync(),
      () => edit(a, (tx) => void tx.put('pots', newId(), { name: 'new' })),
    ]) {
      expect(a.engine.state().server).toBe('ok');
      const put = fullPhone();
      try {
        await expect(act()).rejects.toThrow('no room');
        expect(a.engine.state().server).toBe('storageFull');
      } finally {
        put.mockRestore();
      }
      await a.engine.sync();
    }
    expect(a.engine.state().server).toBe('ok');
  });

  it('keeps entries while the server is full', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'kept' }));
    s.status = { full: true, notices: [{ code: 'spaceLow', since: '2027-01-01T00:00:00.000Z' }] };
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ server: 'full', unsent: 1, rejected: 0 });
    expect(a.engine.state().notices).toEqual(s.status.notices);
    s.status = { full: false, notices: [{ code: 'spaceLow', since: '2027-01-01T00:00:00.000Z' }] };
    await settle(a, b);
    expect(a.engine.state().notices).toEqual(s.status.notices);
    await same(s, [a, b], 'pots', [id]);
  });

  it('halves a call that is refused whole until the bad row is alone', async () => {
    const s = await serve();
    const [a] = await pair(s);
    const ids = Array.from({ length: 9 }, () => newId());
    a.refuse = (path, body) => (path === '/api/push' && JSON.stringify(body).includes('huge') ? 413 : null);
    await edit(a, (tx) =>
      ids.forEach((id, i) => tx.put('pots', id, { name: i === 6 ? 'huge' : `pot ${i}` })),
    );
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ unsent: 1, rejected: 1, server: 'ok' });
    expect(a.store.contents.rejected.get(`pots/${ids[6]}`)!.code).toBe('request');
    expect([...(await onServer(s, 'pots')).keys()]).toEqual(
      expect.arrayContaining(ids.filter((_, i) => i !== 6)),
    );
  });

  it('sends many rows in calls of at most 500', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    await edit(a, (tx) => {
      for (let i = 0; i < 1100; i++) tx.put('pots', newId(), { name: `pot ${i}` });
    });
    a.calls.length = 0;
    await a.engine.sync();
    expect(PUSHES(a).map((c) => (c.body as { rows: unknown[] }).rows.length)).toEqual([500, 500, 100]);
    await b.engine.sync();
    expect(held(b, 'pots').filter((p) => String(p.name).startsWith('pot ')).length).toBe(1100);
  }, 60_000);

  it('asks for an update and keeps the entries', async () => {
    const s = await serve();
    const [a] = await pair(s);
    await edit(a, (tx) => void tx.put('pots', newId(), { name: 'kept' }));
    await own(s.w.db, 'update private.meta set min_client = 2');
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ server: 'upgrade', unsent: 1 });
  });
});

// Restored copies and wipes -------------------------------------------------------------

const wipe = async (s: Served, d: Device) =>
  expect((await call(s, d.from, '/api/wipe', { body: { password: passwordOf('person-a') } })).body).toEqual({
    result: 'ok',
  });

describe('a restored copy, and "Delete all data"', () => {
  it('gets back what was entered after the copy, once both have signed in again', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const image = await copy(s);
    const [one, two] = [newId(), newId()];
    await edit(a, (tx) => void tx.put('pots', one, { name: 'after the copy' }));
    await settle(a, b);
    await restore(s, image);
    await edit(b, (tx) => void tx.put('pots', two, { name: 'while signed out' }));
    for (const d of [a, b]) {
      await d.engine.sync();
      expect(d.engine.state().account).toBe('signInAgain');
      expect(held(d, 'pots').length).toBeGreaterThan(0);
      await d.signIn();
      await d.engine.sync();
      expect(d.engine.state().server).toBe('restored');
    }
    await settle(a, b);
    await same(s, [a, b], 'pots', [one, two]);
  });

  it('keeps every entry over one copy and then an older one, with sharing off', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const ids = [newId(), newId()];
    const older = await copy(s);
    await edit(a, (tx) => void tx.put('pots', ids[0]!, { name: 'first' }));
    await settle(a, b);
    const newer = await copy(s);
    await call(s, a.from, '/api/share', { body: { table: 'weight_entries', on: true } });
    await edit(b, (tx) => void tx.put('pots', ids[1]!, { name: 'second' }));
    await settle(b, a);
    await settle(a, b);
    const others = () => held(b, 'weight_entries').filter((w) => w.personId === personA);
    expect(others().length).toBeGreaterThan(0);
    for (const image of [newer, older]) {
      await restore(s, image);
      for (const d of [a, b]) {
        await d.engine.sync();
        await d.signIn();
        await d.engine.sync();
      }
      await settle(a, b);
      await same(s, [a, b], 'pots', ids);
      expect(others()).toEqual([]);
    }
  });

  it('claims the person again after a copy from before "I am …"', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    await own(s.w.db, 'update private.members set person_id = null');
    await a.engine.sync();
    await b.engine.sync();
    const [found] = await rows<{ n: number }>(
      s.w.db,
      'select count(*)::int as n from private.members where person_id in ($1, $2)',
      [personA, personB],
    );
    expect(found!.n).toBe(2);
    expect(a.engine.state().wrongPerson).toBe(false);
  });

  it("erases one's own weight after a wrong claim was taken back", async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const others = held(b, 'weight_entries');
    expect(others.length).toBeGreaterThan(0);
    expect(held(a, 'weight_entries').length).toBeGreaterThan(0);
    a.online = false;
    await edit(
      a,
      (tx) => void tx.put('weight_entries', { personId: personA, date: '2027-03-01' }, { kg: 60 }),
    );
    await asOwner(s.w.db, () => s.w.db.query("select private.unclaim('person-a')"));
    a.online = true;
    await a.engine.sync();
    expect(held(a, 'weight_entries')).toEqual([]);
    expect(a.engine.snapshot().me).toBeNull();
    expect(a.engine.state().unsent).toBe(0);
    expect(await a.engine.undo('unknown')).toEqual({ ok: false, reason: 'unknown' });
    // The other phone keeps its own.
    await b.engine.sync();
    expect(held(b, 'weight_entries')).toEqual(others);
  });

  it('brings nothing back after a wipe, not even from a phone that was offline', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    b.online = false;
    await edit(b, (tx) => void tx.put('pots', newId(), { name: 'offline' }));
    await wipe(s, a);
    b.online = true;
    await b.engine.sync();
    expect(b.engine.state()).toMatchObject({ server: 'reset', unsent: 1 });
    expect(Object.values(await contents(s.w.db, s.w.home)).flat()).toEqual([]);
    await b.engine.forget();
    expect(b.engine.state()).toMatchObject({ account: 'out', unsent: 0 });
    expect(b.engine.snapshot().pots).toEqual([]);
  });

  it('asks before anything moves when the copy is older than a wipe', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const image = await copy(s);
    await wipe(s, a);
    await a.engine.sync();
    expect(a.engine.state().server).toBe('reset');
    await b.engine.forget();
    expect(await b.signIn()).toBe(true);
    await b.engine.sync();
    await restore(s, image);
    // The server of the new machine has not heard of the wipe.
    await own(s.w.db, "delete from private.epochs where kind in ('wiped', 'restored')");
    await own(
      s.w.db,
      "insert into private.epochs (household_id, kind) select id, 'restored' from private.households",
    );
    await b.signIn();
    const id = newId();
    await edit(b, (tx) => void tx.put('pots', id, { name: 'after the wipe' }));
    b.calls.length = 0;
    await b.engine.sync();
    expect(b.engine.state()).toMatchObject({ server: 'wipeUnknown', unsent: 1 });
    expect(b.calls.map((c) => c.path)).toEqual(['/api/pull']);
    const body = { password: passwordOf('person-b'), wipes: b.store.contents.meta.wipes, keepDeleted: true };
    expect((await call(s, b.from, '/api/settle-wipe', { body })).body).toEqual({ result: 'ok' });
    await b.engine.sync();
    expect([...(await onServer(s, 'pots')).keys()]).toEqual([id]);
  });
});

/**
 * Entries are added, synced, copied, restored and deleted in any order. A record
 * of its own says what the server and each phone must hold: after a restore, what
 * the copy had and what a phone still has.
 */
async function lives(seed: number, carried = true): Promise<void> {
  const random = seeded(seed);
  const s = await serve();
  const phones = await pair(s);
  const kept = [new Set<string>(), new Set<string>()];
  let server = new Set<string>();
  const copies = [{ image: await copy(s), server: new Set<string>() }];
  const trail: number[] = [];

  const sync = async () => {
    await settle(...phones);
    server = new Set([...server, ...kept[0]!, ...kept[1]!]);
    kept.forEach((mine) => server.forEach((id) => mine.add(id)));
  };
  const signInAgain = async () => {
    for (const d of phones) {
      await d.engine.sync();
      await d.signIn();
      await d.engine.sync();
    }
  };

  for (let step = 0; step < 10; step++) {
    const what = random(8);
    trail.push(what);
    if (what < 3) {
      const [i, id] = [random(2), newId()];
      await edit(phones[i]!, (tx) => void tx.put('pots', id, { name: 'entry' }));
      kept[i]!.add(id);
    } else if (what === 3) await sync();
    else if (what === 4) copies.push({ image: await copy(s), server: new Set(server) });
    else if (what < 7) {
      const found = copies[random(copies.length)]!;
      await restore(s, found.image, carried);
      server = new Set(found.server);
      await signInAgain();
      await sync();
    } else {
      await sync();
      await wipe(s, phones[0]);
      server.clear();
      kept.forEach((mine) => mine.clear());
      for (const d of phones) {
        await d.engine.forget();
        expect(await d.signIn()).toBe(true);
        await d.engine.sync();
      }
    }
  }
  await sync();

  const entries = async () =>
    [...(await onServer(s, 'pots')).values()].filter((p) => p.name === 'entry').map((p) => p.id);
  const expected = [...server].sort();
  const note = `seed ${seed} (${trail.join('')})`;
  expect((await entries()).sort(), `${note}: server`).toEqual(expected);
  for (const d of phones) {
    const mine = held(d, 'pots').filter((p) => p.name === 'entry' && !p.deleted);
    expect(mine.map((p) => p.id).sort(), `${note}: phone`).toEqual(expected);
  }
}

const SEEDS = [1, 6, 8, 13, 18, 20];

describe('copies, restores and wipes in any order', () => {
  it('end with every entry that a copy or a phone still had', async () => {
    for (const seed of SEEDS) {
      await lives(seed);
      await closeServed();
    }
  }, 300_000);

  it('lose entries where a restore forgets the epochs of what it replaces', async () => {
    await expect(
      (async () => {
        for (const seed of SEEDS) {
          await lives(seed, false);
          await closeServed();
        }
      })(),
    ).rejects.toThrow(/seed \d+/);
  }, 300_000);
});

// Weight on the phone -------------------------------------------------------------------

describe('weight on a phone', () => {
  const weights = (d: Device, person: string) =>
    held(d, 'weight_entries').filter((w) => w.personId === person && !w.deleted).length;

  it('is the own one only, and the other one while it is shared', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    expect(weights(a, personA)).toBeGreaterThan(0);
    expect(weights(a, personB)).toBe(0);
    const share = (on: boolean) => call(s, a.from, '/api/share', { body: { table: 'weight_entries', on } });
    await share(true);
    await b.engine.sync();
    expect(weights(b, personA)).toBe(weights(a, personA));
    await share(false);
    await b.engine.sync();
    expect(weights(b, personA)).toBe(0);
    expect(weights(b, personB)).toBeGreaterThan(0);
  });

  it('of someone who stopped sharing goes also where nobody is chosen', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const share = (on: boolean) => call(s, b.from, '/api/share', { body: { table: 'weight_entries', on } });
    await share(true);
    await a.engine.sync();
    expect(weights(a, personB)).toBeGreaterThan(0);
    await asOwner(s.w.db, () => s.w.db.query("select private.unclaim('person-a')"));
    await a.engine.sync();
    expect(a.engine.snapshot().me).toBeNull();
    await share(false);
    await a.engine.sync();
    expect(held(a, 'weight_entries')).toEqual([]);
  });

  it('is not kept if the phone is told so, after unsent entries are sent', async () => {
    const s = await serve();
    const [a] = await pair(s);
    a.online = false;
    await a.engine.edit(
      'weigh',
      (tx) => void tx.put('weight_entries', { personId: personA, date: '2027-03-01' }, { kg: 60 }),
    );
    await a.engine.keepWeightHere(false);
    expect(held(a, 'weight_entries').map((w) => w.date)).toEqual(['2027-03-01']);
    expect(a.engine.snapshot().weight).toEqual([]);
    a.online = true;
    await a.engine.sync();
    expect(held(a, 'weight_entries')).toEqual([]);
    // Nor in the undo steps.
    expect(a.store.contents.undo).toEqual([]);
    expect(await a.engine.undo('weigh')).toEqual({ ok: false, reason: 'unknown' });
    expect([...(await onServer(s, 'weight_entries')).values()].map((w) => w.date)).toContain('2027-03-01');
    await a.engine.keepWeightHere(true);
    await a.engine.sync();
    expect(a.engine.snapshot().weight.map((w) => w.date)).toContain('2027-03-01');
  });
});

// The interface ----------------------------------------------------------------------

describe('a server that is older than the app', () => {
  it('is sent the new column again until it knows it', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    // The server as it was before the column.
    await own(s.w.db, "update private.synced_tables set groups = groups - 'weight' where name = 'pots'");
    await own(s.w.db, 'alter table public.pots drop column empty_g');
    await own(s.w.db, "select private.build_upsert('pots')");
    await edit(a, (tx) => void tx.put('pots', id, { name: 'new app', emptyG: 5 }));
    await a.engine.sync();
    expect(row(a, 'pots', id)).toMatchObject({ name: 'new app', emptyG: 5 });
    expect(a.engine.state()).toMatchObject({ unsent: 1, rejected: 0, server: 'ok' });
    await a.restart();
    expect(row(a, 'pots', id)!.emptyG).toBe(5);
    await own(s.w.db, "select private.add_column('pots', 'empty_g', 'numeric', 'weight')");
    await settle(a, b);
    expect(row(b, 'pots', id)!.emptyG).toBe(5);
    await same(s, [a, b], 'pots', [id]);
  });

  it('keeps a column that this app does not know, also when it edits the row', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'first' }));
    await settle(a, b);
    await own(s.w.db, "select private.add_column('pots', 'colour', 'text', 'colour')");
    // As a newer app on the other phone would fill it.
    const filled = sent('pots', id, { colour: 'red' }, ['colour']);
    const { epoch, wipes } = b.store.contents.meta;
    const body = { epoch, client: 1, rows: [filled], wipes };
    expect((await call(s, b.from, '/api/push', { body })).body).toMatchObject({ rejected: [] });
    await a.engine.sync();
    expect(row(a, 'pots', id)).toMatchObject({ colour: 'red' });
    await edit(a, (tx) => void tx.put('pots', id, { name: 'renamed' }));
    await settle(a, b);
    expect((await onServer(s, 'pots')).get(id)).toMatchObject({ name: 'renamed', colour: 'red' });
  });
});

describe('what the app sees', () => {
  it('tells of what arrived from the other phone, and keeps the other account out', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const arrived: string[] = [];
    b.engine.onSynced((tables) => arrived.push(...tables));
    let drawn = 0;
    b.engine.subscribe(() => drawn++);
    await edit(a, (tx) => void tx.put('pots', newId(), { name: 'new' }));
    await settle(a, b);
    expect(arrived).toEqual(['pots']);
    expect(drawn).toBeGreaterThan(0);
    expect(b.engine.snapshot().pots.map((p) => p.name)).toContain('new');
    expect(b.engine.state().lastSync).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await a.engine.signedIn('person-b')).toBe(false);
  });

  it('erases the phone for good while a sync is under way', async () => {
    const s = await serve();
    const [a] = await pair(s);
    let answer!: () => void;
    const held = new Promise<void>((done) => (answer = done));
    a.during = async (path) => {
      if (path !== '/api/pull') return;
      a.during = null;
      await held;
    };
    const round = a.engine.sync();
    await vi.waitFor(() => expect(a.during).toBeNull());
    await a.engine.forget();
    // What arrives only now is not stored.
    answer();
    await round;
    await a.store.look();
    expect([...a.store.contents.records.keys()]).toEqual([]);
    expect(a.engine.state().account).toBe('out');
  });

  it('takes and sends nothing where the server is of another household', async () => {
    const s = await serve();
    const [a] = await pair(s);
    // As a server that was set up anew at the same address.
    await a.store.change((draft) => {
      draft.meta({ identity: { ...a.store.contents.meta.identity!, householdId: newId() } });
    });
    const id = newId();
    await edit(a, (tx) => void tx.put('pots', id, { name: 'of the other one' }));
    const before = [...a.store.contents.records];
    a.calls.length = 0;
    await a.engine.sync();
    expect(a.engine.state()).toMatchObject({ server: 'reset', unsent: 1 });
    expect(a.calls.map((c) => c.path)).toEqual(['/api/pull']);
    expect([...a.store.contents.records]).toEqual(before);
    expect((await onServer(s, 'pots')).has(id)).toBe(false);
  });

  it('keeps an unsent entry and its undo step over a restart', async () => {
    const s = await serve();
    const [a, b] = await pair(s);
    const id = newId();
    a.online = false;
    await a.engine.edit('add', (tx) => void tx.put('pots', id, { name: 'offline' }));
    await a.restart();
    expect(a.engine.state().unsent).toBe(1);
    expect(await a.engine.undo('add')).toEqual({ ok: true });
    await settle(a, b);
    expect(row(b, 'pots', id)!.deleted).toBe(true);
  });

  it('syncs by itself and waits longer after each failure, a minute at most', async () => {
    const s = await serve();
    const [a] = await pair(s);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      a.online = false;
      a.calls.length = 0;
      const page = new EventTarget();
      a.engine.start(page as unknown as Window);
      const after = async (ms: number) => {
        await vi.advanceTimersByTimeAsync(ms);
        // The round itself runs on real promises.
        for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
        return a.calls.length;
      };
      expect(await after(0)).toBe(1);
      expect(await after(1_999)).toBe(1);
      expect(await after(1)).toBe(2);
      for (const [wait, calls] of [
        [4_000, 3],
        [8_000, 4],
        [16_000, 5],
        [32_000, 6],
        [60_000, 7],
        [60_000, 8],
      ]) {
        expect(await after(wait!)).toBe(calls);
      }
      page.dispatchEvent(new Event('online'));
      expect(await after(0)).toBe(9);
    } finally {
      vi.useRealTimers();
    }
  });
});

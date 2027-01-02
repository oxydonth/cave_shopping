// privacy: sample-data
// `openSync` as the screens will have it: over the real service and SQL, and step
// by step beside `openMemorySync`, which they are built on.
import { getEventListeners } from 'node:events';
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  NoStorage,
  NotErased,
  openMemorySync,
  openSync,
  rowId,
  type OpenSync,
  type Sync,
  type Tx,
} from '../../src/sync/index.ts';
import { either } from '../../src/sync/session.ts';
import { STORE_VERSION } from '../../src/sync/store-version.ts';
import { API, type ApiRoute } from '../app/routes.ts';
import { asOwner, rows } from './harness.ts';
import {
  call,
  closeServed,
  copy,
  emptyHousehold,
  eventSource,
  open,
  passwordOf,
  phone,
  prepareServed,
  restore,
  serve,
  type Phone,
  type Served,
} from './served.ts';
import { contents, newId, personA, personB } from './world.ts';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(prepareServed, 60_000);
afterEach(async () => {
  await closeServed();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// A phone -------------------------------------------------------------------------

interface Net {
  online: boolean;
  /** A page of the network's own that comes instead of every answer. */
  portal?: boolean;
  /** A request waits for this before it is sent. */
  hold: ((url: string) => Promise<void> | null) | null;
  /** The server has answered; the answer, with its cookie, arrives after this. */
  late?: (url: string) => Promise<void> | null;
  /** Answers with this status in the server's place. */
  status?: (url: string) => number | null;
  /** How every request was to be made, by address. */
  made?: Map<string, RequestInit>;
  /** Every request made: its address and what was sent. */
  asked: { url: string; body?: string }[];
}

interface Rig {
  sync: OpenSync;
  net: Net;
  from: Phone;
  /** The name of the phone's store. */
  database: string;
  /** What the app hears of the browser. */
  page: EventTarget;
}

let phones = 0;

/** The app just opened on a phone, or on the phone of `like` once more. */
async function app(s: Served, name = 'person-a', like: Partial<Rig> & { live?: true } = {}): Promise<Rig> {
  const from = like.from ?? phone(`login of ${name}`);
  const database = like.database ?? `session-${++phones}`;
  const net: Net = like.net ?? { online: true, hold: null, asked: [] };
  const page = new EventTarget();
  const request = (async (input, init) => {
    const url = String(input);
    const body = init?.body as string | undefined;
    net.asked.push({ url, body });
    net.made?.set(url, init!);
    await net.hold?.(url);
    if (!net.online) throw new TypeError('Failed to fetch');
    if (net.portal) return new Response('<!doctype html><title>Welcome</title>');
    const status = net.status?.(url);
    if (status) return new Response('{}', { status });
    // As a browser: the cookie is taken along, and changes when the answer is here.
    const jar = init?.credentials === 'omit' ? { ...from, cookie: null } : { ...from };
    const reply = await call(s, jar, url, { method: init?.method ?? 'GET', raw: body });
    await net.late?.(url);
    if (reply.headers['set-cookie']) from.cookie = jar.cookie;
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
  const sync = await openSync(
    { baseUrl: '' },
    {
      fetch: request,
      database,
      page: page as unknown as Window,
      EventSource: like.live && eventSource(s, from),
    },
  );
  open.push(async () => sync.close());
  return { sync, net, from, database, page };
}

/** What was sent, but for a signed-out phone asking whether the server is there. */
const told = (net: Net) => net.asked.filter((r) => r.url !== '/api/me');

const signIn = (rig: Rig, name: string, password = passwordOf(name)) => rig.sync.signIn(name, password, true);

/** A phone of `name`, signed in and with everything. */
async function signedIn(s: Served, name = 'person-a', like: Partial<Rig> & { live?: true } = {}) {
  const rig = await app(s, name, like);
  expect(await signIn(rig, name)).toBe('ok');
  await rig.sync.sync();
  expect(rig.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
  return rig;
}

const edit = (rig: { sync: Sync }, fn: (tx: Tx) => void) => rig.sync.edit(newId(), fn);
const addPot = (rig: { sync: Sync }, name: string) =>
  edit(rig, (tx) => void tx.put('pots', newId(), { name }));
const pots = (rig: { sync: Sync }) => rig.sync.snapshot().pots.map((p) => p.name);
const weigh = (rig: { sync: Sync }, date: string, kg: number) =>
  edit(rig, (tx) => {
    const fixed = { personId: rig.sync.snapshot().me!, date };
    tx.put('weight_entries', rowId('weight_entries', fixed), { ...fixed, kg });
  });
const owners = (rig: { sync: Sync }) =>
  [...new Set(rig.sync.snapshot().weight.map((w) => w.personId))].sort();

async function serverPots(s: Served): Promise<string[]> {
  const found = (await contents(s.w.db, s.w.home)).pots as { name: string; deleted: boolean }[];
  return found.filter((p) => !p.deleted).map((p) => p.name);
}

const sql = (s: Served, statement: string, params?: unknown[]) =>
  asOwner(s.w.db, () => rows(s.w.db, statement, params));

/** The store of a phone, as it is on the disk. */
async function stored(database: string): Promise<string> {
  const db = await openDB(database);
  const all = await db.getAll('rows');
  db.close();
  return JSON.stringify(all);
}

/** As a phone whose storage takes nothing more. */
const fullPhone = () =>
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('no room', 'QuotaExceededError');
  });

/** `localStorage`, which Node does not have. */
function browserStorage(entries: Record<string, string>): Map<string, string> {
  const kept = new Map(Object.entries(entries));
  vi.stubGlobal('localStorage', {
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    removeItem: (key: string) => void kept.delete(key),
  });
  return kept;
}

/** As WP15 will add it. */
function barcodeRoute(reply: object): void {
  const route: ApiRoute = { method: 'POST', path: '/api/barcode', handle: async () => ({ body: reply }) };
  API.push(route);
  open.push(async () => void API.splice(API.indexOf(route), 1));
}

// Beside the stand-in -------------------------------------------------------------

const NAMES = ['contract-a', 'contract-b'];
const FIRST = rowId('people', { position: 1 });
const SECOND = rowId('people', { position: 2 });
// Both tell of the same rows only if both are given the same ids.
const POT = rowId('settings', { key: 'the pot' });
const SILENT = rowId('settings', { key: 'the silent one' });

/**
 * What a screen can tell of a `Sync`, step by step. The stand-in takes any
 * password that is not empty, so a wrong one is left empty here.
 */
async function story(sync: Sync, settle: () => Promise<unknown>): Promise<unknown[]> {
  const log: unknown[] = [];
  let states = 0;
  let changes = 0;
  sync.onState(() => states++);
  sync.subscribe(() => changes++);
  const note = async (step: string, value: unknown = null) => {
    await settle();
    // The stand-in never syncs, so it has no time of one.
    const state = { ...sync.state(), lastSync: null };
    const data: unknown = JSON.parse(
      JSON.stringify(sync.snapshot(), (__, v: unknown) => (v instanceof Map ? [...v] : v)),
    );
    log.push({ step, value, state, data });
  };
  const exported = async () => {
    const files = [await sync.exportAll(), await sync.exportOwn()];
    return Promise.all(
      files.map(async (f) => {
        const file = JSON.parse(await f.text()) as { tables: { person_shares?: { id: string }[] } };
        // The server makes these rows, with ids of its own.
        for (const share of file.tables.person_shares ?? []) share.id = '';
        return [f.name, f.type, file];
      }),
    );
  };
  const password = passwordOf(NAMES[0]!);
  const next = passwordOf('the next one');

  await note('opened');
  await note('an unknown name', await sync.signIn('nobody', password, true));
  await note('no password', await sync.signIn(NAMES[0]!, '', true));
  await note('signed in', await sync.signIn(NAMES[0]!, password, true));
  await note('told', [states > 0, changes > 0]);
  await sync.edit('people', (tx) => {
    tx.put('people', FIRST, { position: 1, displayName: 'One', language: 'en' });
    tx.put('people', SECOND, { position: 2, displayName: 'Two', language: 'de' });
  });
  await note('two people');
  await note('shared before "I am"', await sync.setShare(true));
  await note('"I am"', await sync.claimPerson(FIRST));
  await note('again', await sync.claimPerson(FIRST));
  await note('the other too', await sync.claimPerson(SECOND));
  await sync.edit('pot', (tx) => void tx.put('pots', POT, { name: 'Pot' }));
  await sync.edit('weight', (tx) => {
    const fixed = { personId: FIRST, date: '2027-01-04' };
    tx.put('weight_entries', rowId('weight_entries', fixed), { ...fixed, kg: 70.5 });
  });
  await note('a pot and a weight');
  await note('undone', [await sync.undo('pot'), await sync.undo('pot'), await sync.undo('never')]);
  await sync.edit('silent', (tx) => void tx.put('pots', SILENT, { name: 'Silent' }), { silent: true });
  await note('no undo of a silent step', await sync.undo('silent'));
  await note('shared', await sync.setShare(true));
  await note('not shared', await sync.setShare(false));
  await note('no weight here', await sync.keepWeightHere(false));
  await note('weight here again', await sync.keepWeightHere(true));
  await note('exports', await exported());
  await note('looked up while off', await sync.lookupBarcode('4000000000006'));
  await sync.edit('on', (tx) => {
    tx.put('settings', rowId('settings', { key: 'onlineLookup' }), { key: 'onlineLookup', value: true });
  });
  await note('looked up', await sync.lookupBarcode('4000000000006'));
  await note('a password too short', await sync.changePassword(password, 'short'));
  await note('a password change without the password', await sync.changePassword('', next));
  await note('a password change', await sync.changePassword(password, next));
  await note('settled without the password', await sync.settleWipe('', 'deleted'));
  await note('nothing to settle', await sync.settleWipe(next, 'deleted'));
  await note('not deleted without the password', await sync.deleteAll(''));
  await note('all deleted', await sync.deleteAll(next));
  await note('signed out', await sync.signOut({ discardUnsent: false }));
  await note(
    'an edit',
    await sync
      .edit('late', (tx) => void tx.put('pots', POT, { name: 'No' }))
      .then(
        () => 'stored',
        () => 'refused',
      ),
  );
  await note('the other calls', [
    await sync.undo('weight'),
    await sync.claimPerson(FIRST),
    await sync.setShare(true),
    await sync.changePassword(next, password),
    await sync.deleteAll(next),
    await sync.signOut({ discardUnsent: false }),
    await sync.lookupBarcode('4000000000006'),
  ]);
  await note('a short password when signed out', await sync.changePassword(next, 'short'));
  await note('exports when signed out', await exported());
  return log;
}

describe('the stand-in and the real one', () => {
  it('tell a screen the same, step by step', async () => {
    const s = await serve();
    await emptyHousehold(s, NAMES);
    barcodeRoute({ status: 'missing' });
    const real = await app(s, NAMES[0]);
    const memory = openMemorySync({
      signedIn: false,
      accounts: NAMES.map((name) => ({ name, personId: null })),
    });
    const expected = await story(memory, async () => {});
    const found = await story(real.sync, () => real.sync.sync());
    // Step by step, so that a difference names its step.
    for (const [i, step] of expected.entries()) expect(found[i]).toEqual(step);
    expect(found).toHaveLength(expected.length);
  });
});

// What only the real one has to do --------------------------------------------------

describe('a phone without its server', () => {
  it('opens with what it had, takes entries, and sends them later', async () => {
    const s = await serve();
    const a = await signedIn(s);
    await addPot(a, 'before');
    await a.sync.sync();
    a.sync.close();
    a.net.online = false;
    const again = await app(s, 'person-a', a);
    expect(again.sync.state().account).toBe('in');
    expect(pots(again)).toContain('before');
    await addPot(again, 'without a server');
    await again.sync.sync();
    expect(again.sync.state()).toMatchObject({ account: 'in', server: 'offline', unsent: 1 });
    expect(await (await again.sync.exportAll()).text()).toContain('without a server');
    await expect(again.sync.claimPerson(personA)).rejects.toThrow('not reached');
    await expect(again.sync.setShare(true)).rejects.toThrow('not reached');
    expect(await again.sync.changePassword('the old', passwordOf('the next'))).toBe('offline');
    expect(await again.sync.deleteAll('the password')).toBe('offline');
    again.net.online = true;
    await again.sync.sync();
    expect(await serverPots(s)).toContain('without a server');
  });

  it('takes the page of a network in between for no answer', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const had = pots(a);
    await addPot(a, 'behind a portal');
    a.net.portal = true;
    await a.sync.sync();
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'offline', unsent: 1 });
    expect(await a.sync.changePassword('the old', passwordOf('the next'))).toBe('offline');
    expect(pots(a)).toEqual([...had, 'behind a portal']);
  });

  it('says that the home server is not reached, not "No internet", while the phone has a connection', async () => {
    const s = await serve();
    const a = await signedIn(s);
    vi.stubGlobal('navigator', { onLine: true });
    a.net.online = false;
    await addPot(a, 'while the server is off');
    await a.sync.sync();
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'unreachable', unsent: 1 });
  });

  it('asks once more on "Try again" and when the connection returns, never piling requests up', async () => {
    const s = await serve();
    const { sync, net, page } = await signedIn(s);
    // A slow server: nothing is answered until the test lets it.
    const held: { stop: AbortSignal; answer: () => void }[] = [];
    net.made = new Map();
    net.hold = (url) =>
      url === '/api/pull'
        ? new Promise<void>((answer) => held.push({ stop: net.made!.get(url)!.signal!, answer }))
        : null;
    const open = () => held.filter((one) => !one.stop.aborted);
    const round = sync.sync();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    for (let tap = 0; tap < 10; tap++) sync.retry();
    expect(held).toHaveLength(11);
    // The first, which a slow server will still answer, and the newest.
    expect(open()).toEqual([held[0], held[10]]);
    page.dispatchEvent(new Event('online'));
    expect(held).toHaveLength(12);
    expect(open()).toEqual([held[0], held[11]]);
    // As when the phone wakes.
    page.dispatchEvent(new Event('visibilitychange'));
    expect(held).toHaveLength(13);
    expect(open()).toEqual([held[0], held[12]]);
    // The answer to the first counts, and nothing stays open.
    net.hold = null;
    held[0]!.answer();
    await round;
    expect(sync.state().server).toBe('ok');
    expect(open()).toEqual([]);
  });

  it('starts signed out, and can sign in once there is one', async () => {
    const s = await serve();
    const a = await app(s);
    a.net.online = false;
    expect(a.sync.state()).toMatchObject({ account: 'out', unsent: 0, lastSync: null });
    expect(a.sync.snapshot()).toMatchObject({ me: null, pots: [] });
    expect(await signIn(a, 'person-a')).toBe('offline');
    // Nobody is signed in, so that there is nothing to tell the server, also later.
    a.net.asked.length = 0;
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('ok');
    a.page.dispatchEvent(new Event('online'));
    await new Promise((done) => setTimeout(done, 200));
    expect(told(a.net)).toEqual([]);
    a.net.online = true;
    expect(await signIn(a, 'person-a')).toBe('ok');
    await a.sync.sync();
    expect(a.sync.state().lastSync).not.toBeNull();
  });
});

describe('a session that has ended', () => {
  it('keeps the entries, and only the same account goes on', async () => {
    const s = await serve();
    const a = await signedIn(s);
    await sql(
      s,
      "delete from private.sessions s using private.accounts x where x.id = s.user_id and x.name = 'person-a'",
    );
    await a.sync.sync();
    expect(a.sync.state().account).toBe('signInAgain');
    expect(pots(a).length).toBeGreaterThan(0);
    await addPot(a, 'while signed out');
    a.net.asked.length = 0;
    expect(await signIn(a, 'person-b')).toBe('otherPhone');
    // Not even asked: the server might open a session for it.
    expect(a.net.asked).toEqual([]);
    expect(await signIn(a, ' person-a ', 'not the password')).toBe('wrong');
    expect(await signIn(a, ' person-a ', passwordOf('person-a'))).toBe('ok');
    await a.sync.sync();
    expect(a.sync.state()).toMatchObject({ account: 'in', unsent: 0 });
    expect(await serverPots(s)).toContain('while signed out');
  });

  it('is noticed by a call of the account too', async () => {
    const s = await serve();
    const a = await signedIn(s);
    await sql(s, 'delete from private.sessions');
    expect(await a.sync.changePassword(passwordOf('person-a'), passwordOf('a new one'))).toBe('offline');
    expect(a.sync.state().account).toBe('signInAgain');
  });

  it('by a password change on another of the person’s devices', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const tablet = await signedIn(s, 'person-a', { from: phone('login of person-a') });
    const next = passwordOf('a new one');
    expect(await a.sync.changePassword('not the password', next)).toBe('wrong');
    expect(await a.sync.changePassword(passwordOf('person-a'), next)).toBe('ok');
    await addPot(tablet, 'on the tablet');
    await tablet.sync.sync();
    expect(tablet.sync.state()).toMatchObject({ account: 'signInAgain', unsent: 1 });
    expect(await signIn(tablet, 'person-a')).toBe('wrong');
    expect(await signIn(tablet, 'person-a', next)).toBe('ok');
    await tablet.sync.sync();
    await a.sync.sync();
    expect([a.sync.state().account, pots(a).includes('on the tablet')]).toEqual(['in', true]);
  });
});

describe('a wrong "I am …"', () => {
  it('is taken back, and the right one is chosen', async () => {
    const s = await serve();
    await emptyHousehold(s, ['claim-a', 'claim-b']);
    const a = await signedIn(s, 'claim-a');
    await edit(a, (tx) => {
      tx.put('people', FIRST, { position: 1, displayName: 'One', language: 'en' });
      tx.put('people', SECOND, { position: 2, displayName: 'Two', language: 'en' });
    });
    expect(await a.sync.claimPerson(SECOND)).toBe(true);
    await weigh(a, '2027-01-04', 71);
    await a.sync.sync();
    await sql(s, "select private.unclaim('claim-a')");
    await a.sync.sync();
    expect([a.sync.snapshot().me, a.sync.snapshot().weight]).toEqual([null, []]);
    expect(await stored(a.database)).not.toContain('"kg"');
    expect(await a.sync.claimPerson(FIRST)).toBe(true);
    expect(a.sync.snapshot().me).toBe(FIRST);
    // Taken, by this phone or the other.
    const b = await signedIn(s, 'claim-b');
    expect(await b.sync.claimPerson(FIRST)).toBe(false);
    expect(await b.sync.claimPerson(SECOND)).toBe(true);
  });
});

describe('a phone whose storage fails', () => {
  it('says that it is full, and still opens with what it has', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const had = pots(a);
    fullPhone();
    await expect(addPot(a, 'too much')).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(a.sync.state().server).toBe('storageFull');
    a.sync.close();
    const again = await app(s, 'person-a', a);
    expect(pots(again)).toEqual(had);
    await again.sync.sync();
    expect(again.sync.state()).toMatchObject({ account: 'in', server: 'storageFull' });
    // Nor can anybody sign in on such a phone: the state says why.
    const other = await app(s, 'person-b');
    await expect(signIn(other, 'person-b')).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(other.sync.state()).toMatchObject({ account: 'out', server: 'storageFull' });
  });

  it('says where there is none to be had', async () => {
    const s = await serve();
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('refused', 'SecurityError');
    });
    await expect(app(s)).rejects.toBeInstanceOf(NoStorage);
  });

  it('keeps the person signed in where entries can not be erased, and says so', async () => {
    const s = await serve();
    const a = await signedIn(s);
    fullPhone();
    vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
      throw new DOMException('refused', 'UnknownError');
    });
    a.net.asked.length = 0;
    await expect(a.sync.signOut({ discardUnsent: true })).rejects.toBeInstanceOf(NotErased);
    expect(a.sync.state().account).toBe('in');
    expect(pots(a).length).toBeGreaterThan(0);
    expect(a.net.asked.map((r) => r.url)).not.toContain('/api/signout');
  });

  it('asks the browser to keep the store, once somebody is signed in', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist } });
    const s = await serve();
    const a = await app(s);
    expect(persist).not.toHaveBeenCalled();
    await signIn(a, 'person-a');
    expect(persist).toHaveBeenCalledTimes(1);
    a.sync.close();
    await app(s, 'person-a', a);
    expect(persist).toHaveBeenCalledTimes(2);
  });
});

describe('signing out', () => {
  it('sends what is unsent first, or says that it would be lost', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.online = false;
    await addPot(a, 'not yet sent');
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('unsent');
    expect([a.sync.state().account, pots(a).includes('not yet sent')]).toEqual(['in', true]);
    a.net.online = true;
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('ok');
    expect(await serverPots(s)).toContain('not yet sent');
    expect(a.sync.state().account).toBe('out');
    expect(await stored(a.database)).toBe('[]');
    // The session ends too, though the sign-out did not wait for it.
    await vi.waitFor(async () => expect(await sql(s, 'select 1 from private.sessions')).toHaveLength(0));
  });

  it('knows of what another tab has entered and not sent', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const s = await serve();
    const a = await signedIn(s);
    const tab = await app(s, 'person-a', a);
    await tab.sync.sync();
    a.net.online = false;
    await addPot(tab, 'in the other tab');
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('unsent');
  });

  it('erases without the server, when told to', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.online = false;
    await addPot(a, 'given up');
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    expect(await stored(a.database)).toBe('[]');
  });

  it('does not wait for the server, and the next sign-in waits for the last sign-out', async () => {
    const s = await serve();
    const a = await signedIn(s);
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    a.net.hold = (url) => (url === '/api/signout' ? held : null);
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('ok');
    a.net.asked.length = 0;
    const next = signIn(a, 'person-a');
    await new Promise((done) => setTimeout(done, 200));
    expect(a.net.asked.map((r) => r.url)).not.toContain('/api/signin');
    release();
    expect(await next).toBe('ok');
    await a.sync.sync();
    // The late sign-out did not take the new cookie away.
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
  });

  it('erases the codes waiting to be looked up, and nothing else of the browser', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const kept = browserStorage({
      'cave_shopping:barcode:queue': '[]',
      'cave_shopping:barcode:asked': '1',
      'cave_shopping:lang': 'de',
    });
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('ok');
    expect([...kept.keys()]).toEqual(['cave_shopping:lang']);
  });
});

describe('"Delete all data"', () => {
  it('empties this phone, keeps it signed in, and tells the other', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const b = await signedIn(s, 'person-b');
    await a.sync.keepWeightHere(false);
    const kept = browserStorage({ 'cave_shopping:barcode:queue': '[]' });
    const accounts: string[] = [];
    a.sync.onState((state) => accounts.push(state.account));
    expect(await a.sync.deleteAll('not the password')).toBe('wrong');
    expect(await a.sync.deleteAll(passwordOf('person-a'))).toBe('ok');
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'ok', unsent: 0 });
    // Signed out for a moment, the screens would leave for the first start.
    expect(accounts).not.toContain('out');
    expect(a.sync.snapshot()).toMatchObject({ me: null, pots: [], people: [], keepsWeight: false });
    expect(kept.size).toBe(0);
    await addPot(a, 'after it all');
    await a.sync.sync();
    expect(await serverPots(s)).toEqual(['after it all']);
    await b.sync.sync();
    expect(b.sync.state().server).toBe('reset');
    // "Erase this phone", after which it starts again.
    expect(await b.sync.signOut({ discardUnsent: true })).toBe('ok');
    await signIn(b, 'person-b');
    await b.sync.sync();
    expect([b.sync.state().server, pots(b)]).toEqual(['ok', ['after it all']]);
  });

  it.each(['deleted', 'old'] as const)(
    'is settled with "%s" on a new server that does not know of it',
    async (keep) => {
      const s = await serve();
      const a = await signedIn(s);
      await addPot(a, 'old');
      await a.sync.sync();
      const image = await copy(s);
      expect(await a.sync.deleteAll(passwordOf('person-a'))).toBe('ok');
      await addPot(a, 'new');
      await a.sync.sync();
      await restore(s, image, false);
      await a.sync.sync();
      expect(a.sync.state().account).toBe('signInAgain');
      expect(await signIn(a, 'person-a')).toBe('ok');
      await a.sync.sync();
      expect(a.sync.state().server).toBe('wipeUnknown');
      expect(await a.sync.settleWipe('not the password', keep)).toBe('wrong');
      expect(await a.sync.settleWipe(passwordOf('person-a'), keep)).toBe('ok');
      await a.sync.sync();
      expect(a.sync.state().unsent).toBe(0);
      const found = await serverPots(s);
      expect([found.includes('old'), found.includes('new')]).toEqual([keep === 'old', true]);
    },
  );
});

describe('looking up a barcode', () => {
  it('sends what is unsent first, and says where there is no answer', async () => {
    const s = await serve();
    const a = await signedIn(s);
    await edit(a, (tx) => {
      tx.put('settings', rowId('settings', { key: 'onlineLookup' }), { key: 'onlineLookup', value: true });
    });
    // The route is not there before WP15.
    expect(await a.sync.lookupBarcode('4000000000006')).toEqual({ status: 'error' });
    barcodeRoute({ status: 'busy', retryAfterS: 7 });
    a.net.asked.length = 0;
    await addPot(a, 'unsent');
    expect(await a.sync.lookupBarcode('4000000000006')).toEqual({ status: 'busy', retryAfterS: 7 });
    const asked = a.net.asked.map((r) => r.url);
    expect(asked.indexOf('/api/push')).toBeLessThan(asked.indexOf('/api/barcode'));
    expect(asked).toContain('/api/push');
    a.net.online = false;
    expect(await a.sync.lookupBarcode('4000000000006')).toEqual({ status: 'offline' });
  });
});

describe('the live stream of openSync', () => {
  it('brings what the other phone did, without waiting', async () => {
    const s = await serve();
    const a = await signedIn(s, 'person-a', { live: true });
    const b = await signedIn(s, 'person-b');
    // Open, or the signal would go unheard: it says so by the pull it causes.
    await new Promise((done) => setTimeout(done, 500));
    await addPot(b, 'from the other phone');
    await b.sync.sync();
    await vi.waitFor(() => expect(pots(a)).toContain('from the other phone'), { timeout: 5_000 });
  });
});

describe('a sign-out that did not reach the server', () => {
  const sessions = (s: Served) => sql(s, 'select 1 from private.sessions');

  async function signedOutOffline(s: Served) {
    const a = await signedIn(s);
    a.net.online = false;
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    // Until the try that fails here is over.
    await vi.waitFor(() => expect(a.net.asked.map((r) => r.url)).toContain('/api/signout'));
    expect(await sessions(s)).toHaveLength(1);
    a.net.online = true;
    a.net.asked.length = 0;
    return a;
  }

  /** What the phone's store holds besides rows. */
  async function kept(database: string): Promise<Record<string, unknown>> {
    const db = await openDB(database);
    const meta = (await db.get('kv', 'meta')) as Record<string, unknown>;
    db.close();
    return meta;
  }

  it('keeps no more of the account than that one is still to be sent', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    expect(await stored(a.database)).toBe('[]');
    expect(await kept(a.database)).toMatchObject({
      account: 'out',
      identity: null,
      cursor: 0,
      epoch: null,
      wipes: [],
      lastSync: null,
      unended: true,
    });
  });

  it.each(['online', 'visibilitychange'])('is sent on "%s"', async (event) => {
    const s = await serve();
    const a = await signedOutOffline(s);
    a.page.dispatchEvent(new Event(event));
    await vi.waitFor(async () => expect(await sessions(s)).toHaveLength(0));
    await vi.waitFor(async () => expect(await kept(a.database)).toMatchObject({ unended: false }));
    // Once: there is nothing left to say.
    a.net.asked.length = 0;
    a.page.dispatchEvent(new Event(event));
    await new Promise((done) => setTimeout(done, 200));
    expect(told(a.net)).toEqual([]);
  });

  it('is not sent by an app that was closed', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    a.sync.close();
    a.page.dispatchEvent(new Event('online'));
    a.page.dispatchEvent(new Event('visibilitychange'));
    await new Promise((done) => setTimeout(done, 200));
    expect(a.net.asked).toEqual([]);
  });

  it('is sent when the app is opened again', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    a.sync.close();
    await app(s, 'person-a', a);
    await vi.waitFor(async () => expect(await sessions(s)).toHaveLength(0));
  });

  it('ends the session also after the phone changed its network login', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    // Under the old login the session would work again.
    a.from.login = 'another login';
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(async () => expect(await sessions(s)).toHaveLength(0));
    await vi.waitFor(async () => expect(await kept(a.database)).toMatchObject({ unended: false }));
  });

  it.each([401, 403])('is kept where the answer is %i, which ends no session', async (status) => {
    const s = await serve();
    const a = await signedOutOffline(s);
    a.net.status = () => status;
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(a.net.asked).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 200));
    expect(await kept(a.database)).toMatchObject({ unended: true });
  });

  it('is kept while the server does not take it, and dropped where the session is gone', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    a.net.status = () => 503;
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(a.net.asked).toHaveLength(1));
    expect(await kept(a.database)).toMatchObject({ unended: true });
    a.net.status = undefined;
    await sql(s, 'delete from private.sessions');
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(async () => expect(await kept(a.database)).toMatchObject({ unended: false }));
  });

  it('is not sent after a sign-in, which ends the old session itself', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    expect(await signIn(a, 'person-a')).toBe('ok');
    a.page.dispatchEvent(new Event('online'));
    await a.sync.sync();
    expect(await sessions(s)).toHaveLength(1);
    expect(a.net.asked.map((r) => r.url)).not.toContain('/api/signout');
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
    expect(await kept(a.database)).toMatchObject({ unended: false });
  });

  it('is not sent into a sign-in that is under way', async () => {
    const s = await serve();
    const a = await signedOutOffline(s);
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    a.net.late = (url) => (url === '/api/signin' ? held : null);
    const next = signIn(a, 'person-a');
    await vi.waitFor(() => expect(a.net.asked.map((r) => r.url)).toContain('/api/signin'));
    a.page.dispatchEvent(new Event('online'));
    await new Promise((done) => setTimeout(done, 200));
    release();
    expect(await next).toBe('ok');
    await a.sync.sync();
    expect(a.net.asked.map((r) => r.url)).not.toContain('/api/signout');
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
  });

  it('is remembered where the store had to be deleted to erase it', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.online = false;
    // The erasing finds no room; deleting the database makes some.
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('no room', 'QuotaExceededError');
    });
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    expect(await stored(a.database)).toBe('[]');
    expect(await kept(a.database)).toMatchObject({ unended: true });
  });

  it('is sent once the store had to be deleted and has no room to note it', async () => {
    const s = await serve();
    const a = await signedIn(s);
    // Nothing is stored any more; only deleting the database goes through.
    fullPhone();
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    await vi.waitFor(async () => expect(await sessions(s)).toHaveLength(0));
    expect(await stored(a.database)).toBe('[]');
    a.net.asked.length = 0;
    a.page.dispatchEvent(new Event('online'));
    await new Promise((done) => setTimeout(done, 200));
    expect(told(a.net)).toEqual([]);
  });

  it('is sent later from memory where there is no room and no server', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.online = false;
    const put = fullPhone();
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    await vi.waitFor(() => expect(a.net.asked.map((r) => r.url)).toContain('/api/signout'));
    put.mockRestore();
    a.net.online = true;
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(async () => expect(await sessions(s)).toHaveLength(0));
  });

  it('is not sent from memory into a sign-in made since', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.online = false;
    const put = fullPhone();
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    await vi.waitFor(() => expect(a.net.asked.map((r) => r.url)).toContain('/api/signout'));
    put.mockRestore();
    a.net.online = true;
    expect(await signIn(a, 'person-a')).toBe('ok');
    await a.sync.sync();
    // Signed out again, and the server knows of that one at once.
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    await vi.waitFor(async () => expect(await sessions(s)).toHaveLength(0));
    await vi.waitFor(async () => expect(await kept(a.database)).toMatchObject({ unended: false }));
    a.net.asked.length = 0;
    a.page.dispatchEvent(new Event('online'));
    await new Promise((done) => setTimeout(done, 200));
    expect(told(a.net)).toEqual([]);
  });
});

// Someone else since the tap ------------------------------------------------------

describe('a call that is tried again', () => {
  const B_LOGIN = 'login of person-b';

  /** The phone's network account and who is signed in change to the other person. */
  async function toTheOther(a: Rig) {
    a.from.login = B_LOGIN;
    expect(await a.sync.signOut({ discardUnsent: true })).toBe('ok');
    expect(await signIn(a, 'person-b')).toBe('ok');
    await a.sync.sync();
  }

  /** Person A signed in, the network login already changed: every call is answered 401. */
  async function changed(s: Served) {
    const a = await signedIn(s);
    await a.sync.claimPerson(personA);
    await edit(a, (tx) => {
      tx.put('settings', rowId('settings', { key: 'onlineLookup' }), { key: 'onlineLookup', value: true });
    });
    await a.sync.sync();
    barcodeRoute({ status: 'missing' });
    return a;
  }

  const CALLS: [string, (a: Rig) => Promise<unknown>][] = [
    ['/api/share', (a) => a.sync.setShare(true)],
    ['/api/claim', (a) => a.sync.claimPerson(personA)],
    ['/api/wipe', (a) => a.sync.deleteAll(passwordOf('person-a'))],
    ['/api/settle-wipe', (a) => a.sync.settleWipe(passwordOf('person-a'), 'old')],
    ['/api/barcode', (a) => a.sync.lookupBarcode('4000000000006')],
  ];

  it.each(CALLS)('%s is not sent again for someone else', async (path, tap) => {
    const s = await serve();
    const a = await changed(s);
    // The other person's login: this one's session is answered 401.
    a.from.login = B_LOGIN;
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let first = true;
    a.net.late = (url) => {
      if (url !== path || !first) return null;
      first = false;
      return held;
    };
    a.net.asked.length = 0;
    const done = tap(a).catch(() => 'rejected');
    await vi.waitFor(() => expect(a.net.asked.map((r) => r.url)).toContain(path));
    await toTheOther(a);
    release();
    await done;
    expect(a.net.asked.filter((r) => r.url === path)).toHaveLength(1);
    expect(await sql(s, 'select 1 from public.person_shares where shared')).toEqual([]);
    // Nor is the other one asked to sign in again.
    expect(a.sync.state().account).toBe('in');
  });

  it('is not sent at all by a tab that has not heard of the change', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const s = await serve();
    const a = await changed(s);
    const tab = await app(s, 'person-a', a);
    // Its first round is over: nothing tells it anything from here on.
    await tab.sync.sync();
    await toTheOther(a);
    await a.sync.claimPerson(personB);
    expect(tab.sync.state().account).toBe('in');
    a.net.asked.length = 0;
    await expect(tab.sync.setShare(true)).rejects.toThrow('not reached');
    expect(a.net.asked).toEqual([]);
    expect(await sql(s, 'select 1 from public.person_shares where shared')).toEqual([]);
  });

  it('is not taken over where the reply is for someone who has signed out', async () => {
    const s = await serve();
    const a = await signedIn(s);
    await addPot(a, 'kept');
    await a.sync.sync();
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    a.net.late = (url) => (url === '/api/wipe' ? held : null);
    const wiped = a.sync.deleteAll(passwordOf('person-a'));
    await vi.waitFor(async () => expect(await serverPots(s)).toEqual([]));
    await toTheOther(a);
    await addPot(a, 'of the other');
    release();
    expect(await wiped).toBe('ok');
    expect(pots(a)).toContain('of the other');
  });
});

describe('a reply that sets the cookie and is late', () => {
  /** A password change whose answer waits for `meanwhile`. */
  async function changing(s: Served, a: Rig, meanwhile: () => Promise<unknown>) {
    const states: string[] = [];
    a.sync.onState((state) => states.push(state.account));
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let served = () => {};
    const ended = new Promise<void>((done) => (served = done));
    a.net.late = (url) => {
      if (url !== '/api/password') return null;
      served();
      return held;
    };
    const changed = a.sync.changePassword(passwordOf('person-a'), passwordOf('a new one'));
    // The server has ended the old session, and the new cookie is on its way.
    await ended;
    const other = meanwhile();
    await new Promise((done) => setTimeout(done, 200));
    release();
    expect(await changed).toBe('ok');
    await other;
    return states;
  }

  it('does not sign out a round that asked with the old one', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const states = await changing(s, a, () => a.sync.sync());
    expect(states).not.toContain('signInAgain');
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
  });

  it('nor a call of the account', async () => {
    const s = await serve();
    const a = await signedIn(s);
    let done: boolean | undefined;
    const states = await changing(s, a, async () => (done = await a.sync.setShare(true)));
    expect(done).toBe(true);
    expect(states).not.toContain('signInAgain');
  });

  it('nor another tab', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const tab = await app(s, 'person-a', a);
    const states: string[] = [];
    tab.sync.onState((state) => states.push(state.account));
    await changing(s, a, () => tab.sync.sync());
    expect(states).not.toContain('signInAgain');
    await tab.sync.sync();
    expect(tab.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
  });
});

describe('a new password', () => {
  it('that is too short is told apart from a wrong one, and no try is counted', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.asked.length = 0;
    const eleven = 'é'.repeat(11);
    for (let i = 0; i < 6; i++) {
      expect(await a.sync.changePassword(passwordOf('person-a'), eleven)).toBe('tooShort');
    }
    // Signs of two units each count once.
    expect(await a.sync.changePassword(passwordOf('person-a'), '\u{1f511}'.repeat(11))).toBe('tooShort');
    expect(a.net.asked).toEqual([]);
    // Twelve, as the server counts them: each of these six is two.
    expect(await a.sync.changePassword(passwordOf('person-a'), '\ufb01'.repeat(6))).toBe('ok');
  });

  it('is wrong where the server takes the request for none', async () => {
    const s = await serve();
    const a = await signedIn(s);
    expect(await a.sync.changePassword(passwordOf('person-a'), 'x'.repeat(201))).toBe('wrong');
    const out = await app(s, 'person-a', { from: phone('login of person-a') });
    expect(await signIn(out, 'x'.repeat(101), passwordOf('person-a'))).toBe('wrong');
  });
});

describe('a pause after too many tries', () => {
  it('is no yes: nothing is deleted or settled, and nobody is signed in', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const had = pots(a);
    for (let i = 0; i < 5; i++) expect(await a.sync.deleteAll('not the password')).toBe('wrong');
    const paused = { waitSeconds: expect.any(Number) as number };
    expect(await a.sync.deleteAll(passwordOf('person-a'))).toEqual(paused);
    expect(await a.sync.settleWipe(passwordOf('person-a'), 'deleted')).toEqual(paused);
    expect(await a.sync.changePassword(passwordOf('person-a'), passwordOf('a new one'))).toEqual(paused);
    await a.sync.sync();
    expect(pots(a)).toEqual(had);
    expect(await serverPots(s)).toEqual(had);
    const tablet = await app(s, 'person-a', { from: phone('login of person-a') });
    for (let i = 0; i < 5; i++) await signIn(tablet, 'person-a', 'not the password');
    expect(await signIn(tablet, 'person-a')).toEqual(paused);
    expect(tablet.sync.state().account).toBe('out');
  });
});

describe('what openSync asks of the browser', () => {
  it('goes to the service it is told of, stores nothing of a reply, and lasts past the app only to sign out', async () => {
    const s = await serve();
    const net: Net = { online: true, hold: null, asked: [], made: new Map() };
    const from = phone('login of person-a');
    const base = 'https://home.test';
    const page = new EventTarget();
    const streams: string[] = [];
    class Source {
      constructor(url: string) {
        streams.push(url);
      }
      close() {}
    }
    const request = (async (input, init) => {
      const url = String(input);
      expect(url.startsWith(`${base}/api/`)).toBe(true);
      net.made!.set(url.slice(base.length), init!);
      const reply = await call(s, from, url.slice(base.length), {
        method: init?.method ?? 'GET',
        raw: init?.body as string | undefined,
      });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }) as typeof fetch;
    const sync = await openSync(
      { baseUrl: base, release: '2.0.0' },
      {
        fetch: request,
        database: 'asks',
        page: page as unknown as Window,
        EventSource: Source as unknown as typeof EventSource,
      },
    );
    open.push(async () => sync.close());
    expect(await sync.signIn('person-a', passwordOf('person-a'), true)).toBe('ok');
    await sync.sync();
    await vi.waitFor(() => expect(streams).toContain(`${base}/api/live`));
    const db = await openDB('asks');
    expect(await db.get('kv', 'meta')).toMatchObject({ release: '2.0.0' });
    db.close();
    expect(await sync.signOut({ discardUnsent: false })).toBe('ok');
    await vi.waitFor(() => expect(net.made!.has('/api/signout')).toBe(true));
    for (const [path, init] of net.made!) {
      expect([path, init.cache, init.keepalive]).toEqual([path, 'no-store', path === '/api/signout']);
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('syncs when the phone is online again, and hears nothing more once closed', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.online = false;
    await addPot(a, 'waits for the net');
    await a.sync.sync();
    a.net.online = true;
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(async () => expect(await serverPots(s)).toContain('waits for the net'));
    await a.sync.sync();
    a.sync.close();
    a.net.asked.length = 0;
    a.page.dispatchEvent(new Event('online'));
    a.page.dispatchEvent(new Event('visibilitychange'));
    await new Promise((done) => setTimeout(done, 200));
    expect(a.net.asked).toEqual([]);
  });

  it('syncs by itself after a sign-in', async () => {
    const s = await serve();
    const a = await app(s);
    expect(await signIn(a, 'person-a')).toBe('ok');
    await vi.waitFor(() => expect(a.sync.state().lastSync).not.toBeNull());
  });
});

describe('an answer that is none', () => {
  it.each([502, 503])('%i: nothing is taken as done', async (status) => {
    const s = await serve();
    const a = await signedIn(s);
    const out = await app(s, 'person-a', { from: phone('login of person-a') });
    const had = pots(a);
    a.net.status = () => status;
    out.net.status = () => status;
    expect(await a.sync.deleteAll(passwordOf('person-a'))).toBe('offline');
    expect(await a.sync.settleWipe(passwordOf('person-a'), 'deleted')).toBe('offline');
    expect(await a.sync.changePassword(passwordOf('person-a'), passwordOf('a new one'))).toBe('offline');
    expect(await signIn(out, 'person-a')).toBe('offline');
    await expect(a.sync.setShare(true)).rejects.toThrow('not reached');
    await a.sync.sync();
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'unreachable' });
    expect(pots(a)).toEqual(had);
  });

  it('also where a proxy puts a page of its own in its place', async () => {
    const s = await serve();
    const net: Net = { online: true, hold: null, asked: [] };
    const a = await signedIn(s, 'person-a', { net });
    a.sync.close();
    const sync = await openSync(
      { baseUrl: '' },
      {
        fetch: (async () => new Response('<!doctype html>', { status: 502 })) as typeof fetch,
        database: a.database,
      },
    );
    open.push(async () => sync.close());
    await sync.sync();
    expect(sync.state()).toMatchObject({ account: 'in', server: 'unreachable' });
  });
});

describe('after a call that changed the server', () => {
  it('pulls what follows from it, without being asked', async () => {
    const s = await serve();
    await emptyHousehold(s, ['pulls-a', 'pulls-b']);
    const a = await signedIn(s, 'pulls-a');
    await edit(a, (tx) => void tx.put('people', FIRST, { position: 1, displayName: 'One', language: 'en' }));
    /** Whether a pull came after the call to `path`. */
    const pulled = async (path: string, fn: () => Promise<unknown>) => {
      a.net.asked.length = 0;
      await fn();
      const asked = a.net.asked.map((r) => r.url);
      expect(asked).toContain(path);
      expect(asked.slice(asked.indexOf(path))).toContain('/api/pull');
    };
    await pulled('/api/claim', () => a.sync.claimPerson(FIRST));
    await pulled('/api/share', () => a.sync.setShare(true));
    await pulled('/api/wipe', () => a.sync.deleteAll(passwordOf('pulls-a')));
    await pulled('/api/settle-wipe', () => a.sync.settleWipe(passwordOf('pulls-a'), 'deleted'));
  });

  it('knows who the person is, also where nothing can be pulled after it', async () => {
    const s = await serve();
    await emptyHousehold(s, ['knows-a', 'knows-b']);
    const a = await signedIn(s, 'knows-a');
    await edit(a, (tx) => void tx.put('people', FIRST, { position: 1, displayName: 'One', language: 'en' }));
    await a.sync.sync();
    let claimed = false;
    a.net.status = (url) => {
      claimed ||= url === '/api/claim';
      return claimed && url === '/api/pull' ? 503 : null;
    };
    expect(await a.sync.claimPerson(FIRST)).toBe(true);
    expect(a.sync.snapshot().me).toBe(FIRST);
  });

  it('still knows when it last synced after "Delete all data", also if the server is gone then', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const synced = a.sync.state().lastSync;
    a.net.late = (url) => {
      if (url === '/api/wipe') a.net.online = false;
      return null;
    };
    expect(await a.sync.deleteAll(passwordOf('person-a'))).toBe('ok');
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'offline', lastSync: synced });
  });
});

describe('two tabs of one phone', () => {
  it('export what the other has stored', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const s = await serve();
    const a = await signedIn(s);
    const tab = await app(s, 'person-a', a);
    await tab.sync.sync();
    await addPot(a, 'from the first tab');
    expect(await (await tab.sync.exportAll()).text()).toContain('from the first tab');
  });

  it('keep another account out without asking the server', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    const s = await serve();
    const a = await app(s);
    const tab = await app(s, 'person-a', a);
    expect(await signIn(a, 'person-a')).toBe('ok');
    a.net.asked.length = 0;
    expect(await signIn(tab, 'person-b')).toBe('otherPhone');
    expect(a.net.asked.map((r) => r.url)).not.toContain('/api/signin');
  });
});

describe('a phone whose storage fails in other ways', () => {
  it('still starts as a new release where nothing can be stored', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.sync.close();
    fullPhone();
    const sync = await openSync({ baseUrl: '', release: 'the next' }, { database: a.database });
    open.push(async () => sync.close());
    expect(sync.state()).toMatchObject({ account: 'in', server: 'storageFull' });
  });

  it('empties the phone after "Delete all data", if need be with the whole store', async () => {
    const s = await serve();
    const a = await signedIn(s);
    a.net.late = (url) => {
      if (url === '/api/wipe') fullPhone();
      return null;
    };
    expect(await a.sync.deleteAll(passwordOf('person-a'))).toBe('ok');
    expect(a.sync.snapshot().pots).toEqual([]);
    expect(await stored(a.database)).toBe('[]');
  });

  it('can not sign out under a newer app, and says so', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const newer = await openDB(a.database, STORE_VERSION + 1);
    open.push(async () => newer.close());
    await expect(a.sync.signOut({ discardUnsent: true })).rejects.toBeInstanceOf(NotErased);
  });
});

// Privacy -----------------------------------------------------------------------------

describe('weight', () => {
  it('reaches the other phone and their exports only while it is shared', async () => {
    const s = await serve();
    const a = await signedIn(s);
    const b = await signedIn(s, 'person-b');
    await weigh(a, '2027-01-04', 71.3);
    await a.sync.sync();
    await b.sync.sync();
    const text = async (file: Promise<File>) => (await file).text();
    const own = async (rig: Rig) =>
      (JSON.parse(await text(rig.sync.exportOwn())) as { tables: { weight_entries: { personId: string }[] } })
        .tables.weight_entries;
    expect(owners(b)).toEqual([personB]);
    expect(await stored(b.database)).not.toContain('71.3');
    for (const file of [a.sync.exportAll(), b.sync.exportAll(), b.sync.exportOwn()]) {
      expect(await text(file)).not.toContain('71.3');
    }
    expect((await own(a)).map((w) => w.personId)).toContain(personA);

    expect(await a.sync.setShare(true)).toBe(true);
    await b.sync.sync();
    expect(owners(b)).toEqual([personA, personB].sort());
    // Shared to be seen, not to be taken along.
    expect(await text(b.sync.exportAll())).not.toContain('71.3');
    expect((await own(b)).map((w) => w.personId)).toEqual((await own(b)).map(() => personB));

    expect(await a.sync.setShare(false)).toBe(true);
    await b.sync.sync();
    expect(owners(b)).toEqual([personB]);
    expect(await stored(b.database)).not.toContain('71.3');
  });
});

describe('what a phone writes into logs and addresses', () => {
  it('holds no password, session or entry', async () => {
    const said: unknown[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void said.push(args));
    }
    const s = await serve();
    const a = await signedIn(s);
    const next = passwordOf('a new one');
    const cookies = [a.from.cookie!];
    await addPot(a, 'a secret pot');
    await weigh(a, '2027-01-04', 71.3);
    await a.sync.sync();
    await a.sync.changePassword('a wrong password', next);
    await a.sync.changePassword(passwordOf('person-a'), next);
    cookies.push(a.from.cookie!);
    a.net.online = false;
    await a.sync.sync();
    a.net.online = true;
    await a.sync.deleteAll(next);
    await a.sync.signOut({ discardUnsent: false });
    const secrets = [passwordOf('person-a'), next, 'a wrong password', 'a secret pot', '71.3', ...cookies];
    const written = JSON.stringify([said, s.logs, a.net.asked.map((r) => r.url)]);
    for (const secret of secrets) expect(written).not.toContain(secret);
    expect(a.net.asked.map((r) => r.url).filter((url) => url.includes('?'))).toEqual([]);
  });
});

describe('a phone nobody is signed in on', () => {
  it('says whether the home server is there, without being asked to sign in', async () => {
    const s = await serve();
    const net: Net = { online: false, hold: null, asked: [], made: new Map() };
    const a = await app(s, 'person-a', { net });
    await vi.waitFor(() => expect(a.sync.state().server).toBe('offline'));
    net.online = true;
    net.status = () => 404;
    a.page.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(a.sync.state().server).toBe('unreachable'));
    delete net.status;
    a.page.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(a.sync.state()).toMatchObject({ account: 'out', server: 'ok' }));
    expect(net.asked.map((r) => r.url)).toEqual(['/api/me', '/api/me', '/api/me']);
    // Without a cookie, which asking would renew.
    expect(net.made!.get('/api/me')!.credentials).toBe('omit');
    // A sign-in that does not arrive says it anew.
    net.online = false;
    expect(await signIn(a, 'person-a')).toBe('offline');
    await vi.waitFor(() => expect(a.sync.state().server).toBe('offline'));
    net.online = true;
    expect(await signIn(a, 'person-a')).toBe('ok');
    await a.sync.sync();
    expect(a.sync.state()).toMatchObject({ account: 'in', server: 'ok' });
    // And after signing out it asks once more.
    net.asked.length = 0;
    await a.sync.signOut({ discardUnsent: false });
    await vi.waitFor(() => expect(net.asked.map((r) => r.url)).toContain('/api/me'));
    await vi.waitFor(() => expect(a.sync.state()).toMatchObject({ account: 'out', server: 'ok' }));
  });
});

describe('what a signed-out phone takes for an answer', () => {
  const closed: Net = { online: true, hold: null, asked: [] };
  const net = (): Net => ({ ...closed, asked: [] });
  const until = (rig: Rig, server: 'ok' | 'offline' | 'unreachable') =>
    vi.waitFor(() => expect(rig.sync.state()).toMatchObject({ account: 'out', server }), { timeout: 8000 });

  it.each([
    ['a page of somebody else', (n: Net) => (n.portal = true)],
    ['a 401 that is not our own', (n: Net) => (n.status = () => 401)],
  ])('is not %s', async (_, spoil) => {
    const s = await serve();
    const phone = net();
    spoil(phone);
    const a = await app(s, 'person-a', { net: phone });
    await until(a, 'unreachable');
  });

  it('asks again by itself while the server is not there, and then no more', async () => {
    const s = await serve();
    const phone = { ...net(), online: false };
    const a = await app(s, 'person-a', { net: phone });
    await until(a, 'offline');
    // No event says that the server is back.
    phone.online = true;
    await until(a, 'ok');
    const asked = phone.asked.length;
    await new Promise((done) => setTimeout(done, 4500));
    expect(phone.asked.length).toBe(asked);
  }, 15_000);

  it('asks nothing while nobody looks at the app', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    const s = await serve();
    const phone = net();
    const a = await app(s, 'person-a', { net: phone });
    a.page.dispatchEvent(new Event('online'));
    await new Promise((done) => setTimeout(done, 100));
    expect(phone.asked).toEqual([]);
    vi.stubGlobal('document', { visibilityState: 'visible' });
    a.page.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(phone.asked.map((r) => r.url)).toEqual(['/api/me']));
  });
});

describe('a second try that a proxy turns away', () => {
  it('ends the wait for the first: only the server\'s own "busy" says nothing', async () => {
    const s = await serve();
    const a = await signedIn(s);
    let answer = () => {};
    const held = new Promise<void>((done) => (answer = done));
    a.net.hold = (url) => (url === '/api/pull' ? held : null);
    a.net.asked.length = 0;
    const round = a.sync.sync();
    await vi.waitFor(() => expect(a.net.asked).toHaveLength(1));
    a.net.hold = null;
    a.net.status = () => 503;
    a.sync.retry();
    await vi.waitFor(() => expect(a.sync.state().server).toBe('unreachable'), { timeout: 3000 });
    answer();
    await round;
  });
});

describe('asking whether the server is there', () => {
  it('tells a stranger nothing and changes nothing', async () => {
    const s = await serve();
    const kept = () => sql(s, 'select 1 from private.sessions');
    const before = await kept();
    // Anyone on the private network, with or without an account here.
    for (const login of ['login of person-a', 'a stranger']) {
      const reply = await call(s, phone(login), '/api/me');
      expect([reply.status, reply.body]).toEqual([401, { error: 'signed_out' }]);
      expect(reply.headers['set-cookie']).toBeUndefined();
    }
    expect(await kept()).toEqual(before);
    expect(s.hashed).toBe(0);
  });

  it('is one request at a time, however often the phone wakes or finds a connection', async () => {
    const s = await serve();
    let answer = () => {};
    const held = new Promise<void>((done) => (answer = done));
    const net: Net = { online: true, hold: () => held, asked: [] };
    const a = await app(s, 'person-a', { net });
    for (let i = 0; i < 20; i++) {
      a.page.dispatchEvent(new Event('online'));
      a.page.dispatchEvent(new Event('visibilitychange'));
    }
    await new Promise((done) => setTimeout(done, 200));
    expect(net.asked.map((r) => r.url)).toEqual(['/api/me']);
    net.hold = null;
    answer();
    // After the answer, the next event asks anew.
    await vi.waitFor(() => {
      a.page.dispatchEvent(new Event('online'));
      expect(net.asked.length).toBeGreaterThan(1);
    });
  });
});

describe('either', () => {
  it('is aborted by either one and then listens to neither', () => {
    for (const first of [0, 1]) {
      const both = [new AbortController(), new AbortController()];
      const signal = either(both[0]!.signal, both[1]!.signal);
      both[first]!.abort();
      expect(signal.aborted).toBe(true);
      for (const one of both) expect(getEventListeners(one.signal, 'abort')).toEqual([]);
    }
  });
});

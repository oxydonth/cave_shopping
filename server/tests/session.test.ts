// privacy: sample-data
// `openSync` as the screens will have it: over the real service and SQL, and step
// by step beside `openMemorySync`, which they are built on.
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
  /** Every request made: its address and what was sent. */
  asked: { url: string; body?: string }[];
}

interface Rig {
  sync: OpenSync;
  net: Net;
  from: Phone;
  /** The name of the phone's store. */
  database: string;
}

let phones = 0;

/** The app just opened on a phone, or on the phone of `like` once more. */
async function app(s: Served, name = 'person-a', like: Partial<Rig> & { live?: true } = {}): Promise<Rig> {
  const from = like.from ?? phone(`login of ${name}`);
  const database = like.database ?? `session-${++phones}`;
  const net: Net = like.net ?? { online: true, hold: null, asked: [] };
  const request = (async (input, init) => {
    const url = String(input);
    const body = init?.body as string | undefined;
    net.asked.push({ url, body });
    await net.hold?.(url);
    if (!net.online) throw new TypeError('Failed to fetch');
    if (net.portal) return new Response('<!doctype html><title>Welcome</title>');
    const reply = await call(s, from, url, { method: init?.method ?? 'GET', raw: body });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as typeof fetch;
  const sync = await openSync(
    { baseUrl: '' },
    {
      fetch: request,
      database,
      page: new EventTarget() as unknown as Window,
      EventSource: like.live && eventSource(s, from),
    },
  );
  open.push(async () => sync.close());
  return { sync, net, from, database };
}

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

  it('starts signed out, and can sign in once there is one', async () => {
    const s = await serve();
    const a = await app(s);
    a.net.online = false;
    expect(a.sync.state()).toMatchObject({ account: 'out', unsent: 0, lastSync: null });
    expect(a.sync.snapshot()).toMatchObject({ me: null, pots: [] });
    expect(await signIn(a, 'person-a')).toBe('offline');
    expect(await a.sync.signOut({ discardUnsent: false })).toBe('ok');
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
    expect(a.net.asked).toEqual([]);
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

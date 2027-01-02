// `openSync`: the store, the engine and the calls of the account as one `Sync`
// (WP-5 sections 4 to 6). What the server must agree to is asked there first, and
// then taken into the store; everything else works without it.
import { todayBerlin } from '../app/today.ts';
import type { Id, LookupReply } from '../domain/types.ts';
import { buildExport, type ExportKind } from './backup.ts';
import { createEngine, inTurn, SEND_LIMIT } from './engine.ts';
import { NoStorage } from './errors.ts';
import type { Reply, SignInReply, Sync } from './index.ts';
import { eventStream } from './live.ts';
import { newDevice } from './stamp.ts';
import { openStore, STORE_NAME, type Store } from './store.ts';

export interface SyncConfig {
  /** Where the service is; empty where it also delivers the app. */
  baseUrl: string;
  /** The app's release: after an update, refused rows are tried again. */
  release?: string;
}

/** What the browser gives; the tests give their own. */
export interface SyncEnv {
  fetch?: typeof fetch;
  EventSource?: typeof EventSource;
  /** Whose events start a sync; left out, the window. */
  page?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  /** The name of the phone's store. */
  database?: string;
}

export interface OpenSync extends Sync {
  /** Syncs now; what went wrong is in the state. */
  sync(): Promise<void>;
  close(): void;
}

/** How long a sign-out waits for what is unsent to be sent. */
const SEND_FIRST = 10 * 1000;
/** A signed-out phone asks whether the server is there, one request at a time. */
const KNOCK_LIMIT = 10 * 1000;
/** A sign-in waits for the sign-out before it, so this is short. */
const SIGN_OUT_LIMIT = 10 * 1000;
/** The shortest password that can be set, as the server has it. */
const MIN_PASSWORD = 12;
/** The queue of codes to look up (WP-15). */
const CODES = 'cave_shopping:barcode:';

function forgetCodes(): void {
  try {
    const storage = globalThis.localStorage;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
    for (const key of keys) if (key.startsWith(CODES)) storage.removeItem(key);
  } catch {
    // A browser that gives no such storage holds none of them either.
  }
}

/** So that the browser does not clear the store where room runs short. */
function persist(): void {
  void globalThis.navigator?.storage?.persist?.().catch(() => {});
}

/** Until `done` ends, or for `ms`. */
async function within(done: Promise<unknown>, ms: number): Promise<void> {
  let late: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([done, new Promise<void>((end) => (late = setTimeout(end, ms)))]);
  clearTimeout(late);
}

/** Aborted when one of the two is; `AbortSignal.any` is too new for some phones. */
export function either(a: AbortSignal, b: AbortSignal): AbortSignal {
  const both = new AbortController();
  for (const signal of [a, b]) {
    if (signal.aborted) both.abort(signal.reason);
    // Taken off the other one with it: a time limit would keep the listener, and through it
    // all that the request holds, until it runs out.
    else {
      signal.addEventListener('abort', () => both.abort(signal.reason), {
        once: true,
        signal: both.signal,
      });
    }
  }
  return both.signal;
}

export async function openSync(cfg: SyncConfig, env: SyncEnv = {}): Promise<OpenSync> {
  const request = env.fetch ?? ((input, init) => fetch(input, init));

  async function send(path: string, body?: object, stop?: AbortSignal, limit = SEND_LIMIT) {
    const posted = body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
    const response = await request(cfg.baseUrl + path, {
      ...posted,
      cache: 'no-store',
      // A sign-out is sent even where the app is closed right after.
      keepalive: path === '/api/signout',
      signal: stop ? either(stop, AbortSignal.timeout(limit)) : AbortSignal.timeout(limit),
    });
    // A page of somebody else's, as in a hotel's network, is no answer.
    const answer: unknown = await response.json().catch((error: unknown) => {
      if (response.ok) throw error;
      return {};
    });
    return { status: response.status, body: answer };
  }

  let store: Store;
  try {
    store = await openStore(newDevice, env.database ?? STORE_NAME);
  } catch (error) {
    throw new NoStorage(error);
  }
  const Source = env.EventSource ?? globalThis.EventSource;
  const listen = Source && eventStream(`${cfg.baseUrl}/api/live`, Source);
  const engine = await createEngine({ store, send, release: cfg.release, listen });

  const account = () => engine.state().account;
  // What a round could not do is in the state.
  const sync = () => engine.sync().catch(() => {});

  /**
   * The sign-out that has not reached the server, whose session would last for
   * months. In turn with signing in: after that it would end the new session.
   */
  const endSession = () =>
    inTurn(async () => {
      await engine.look();
      if (!engine.unended()) return;
      const reply = await send('/api/signout', {}, undefined, SIGN_OUT_LIMIT);
      if (reply.status === 200) await engine.ended();
    }).catch(() => {});

  /**
   * A call that needs the session. Null: not reached, the session has ended, or
   * the phone is no longer for `from`, who asked for it: what is sent counts for
   * whoever is signed in by then. `again`: a 401 may only mean that the cookie
   * was just being renewed.
   */
  async function ask(path: string, body: object, from = engine.who(), again = true) {
    let reply;
    try {
      await engine.look();
      if (engine.who() !== from) return null;
      reply = await send(path, body);
    } catch {
      return null;
    }
    if (reply.status !== 401) return reply;
    if (again) {
      await inTurn(async () => {});
      return ask(path, body, from, false);
    }
    if (engine.who() === from) await engine.lapsed();
    return null;
  }

  /** As `ask`, for what has no reply of its own to say that it did not get there. */
  async function must<T>(path: string, body: object): Promise<T> {
    const reply = await ask(path, body);
    if (reply?.status !== 200) throw new Error('The server is not reached');
    return reply.body as T;
  }

  /** For the calls that take the password. */
  async function confirmed(path: string, body: object, from = engine.who(), again = true): Promise<Reply> {
    if (account() === 'out') return 'wrong';
    const reply = await ask(path, body, from, again);
    if (reply?.status === 400) return 'wrong';
    if (reply?.status !== 200) return 'offline';
    const { result, waitSeconds } = reply.body as { result: string; waitSeconds: number };
    if (result === 'wait') return { waitSeconds };
    // `nothing`: there was no wipe left to settle.
    return result === 'wrong' ? 'wrong' : 'ok';
  }

  async function exported(kind: ExportKind): Promise<File> {
    await engine.look();
    const { tables, me } = engine.shown();
    return buildExport(tables, kind, me, todayBerlin());
  }

  const page = env.page ?? globalThis.window;
  /** Whether the server is there, asked without the cookie: asking must not renew a session. */
  const knock = async () => {
    const response = await request(`${cfg.baseUrl}/api/me`, {
      credentials: 'omit',
      cache: 'no-store',
      keepalive: false,
      signal: AbortSignal.timeout(KNOCK_LIMIT),
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
  };
  const reach = () => void engine.reach(knock).catch(() => {});
  const retry = () => {
    void endSession();
    reach();
  };
  if (page) {
    engine.start(page);
    page.addEventListener('online', retry);
    page.addEventListener('visibilitychange', retry);
  }
  retry();
  if (account() !== 'out') persist();

  return {
    state: engine.state,
    onState: engine.onState,
    snapshot: engine.snapshot,
    refused: engine.refused,
    subscribe: engine.subscribe,
    onSynced: engine.onSynced,
    edit: engine.edit,
    undo: engine.undo,
    keepWeightHere: engine.keepWeightHere,
    sync,
    retry: engine.retry,
    close() {
      page?.removeEventListener('online', retry);
      page?.removeEventListener('visibilitychange', retry);
      engine.close();
    },

    signIn: (name, password, confirm) =>
      inTurn(async (): Promise<SignInReply> => {
        await engine.look();
        // As the server reads it.
        const typed = name.normalize('NFKC').trim();
        // The entries here would be taken for the other person's.
        if (engine.holds() !== null && engine.holds() !== typed) return 'otherPhone';
        let reply;
        try {
          reply = await send('/api/signin', { name, password, confirm });
        } catch {
          reach();
          return 'offline';
        }
        // What the page says about the server is as old as its last question.
        reach();
        if (reply.status === 400) return 'wrong';
        if (reply.status !== 200) return 'offline';
        const { result, waitSeconds } = reply.body as { result: string; waitSeconds: number };
        if (result === 'wait') return { waitSeconds };
        if (result !== 'ok') return result as 'wrong' | 'confirmPhone' | 'otherPhone';
        // Another tab was quicker, with someone else.
        if (!(await engine.signedIn(typed))) return 'otherPhone';
        persist();
        void sync();
        return 'ok';
      }),

    async changePassword(current, next) {
      // As the server counts it, which would only say that the request is wrong.
      if (account() !== 'out' && [...next.normalize('NFKC')].length < MIN_PASSWORD) return 'tooShort';
      // In turn: who is answered 401 meanwhile waits for the new cookie.
      const from = engine.who();
      return inTurn(() => confirmed('/api/password', { current, next }, from, false));
    },

    async signOut({ discardUnsent }) {
      // A tab that a newer app has overtaken can not look: erasing fails below.
      await engine.look().catch(() => {});
      // A tab that a newer app has overtaken cannot tell what is left.
      if (account() === 'out' && !engine.outdated()) return 'ok';
      if (!discardUnsent && engine.state().unsent > 0) {
        await within(sync(), SEND_FIRST);
        if (engine.state().unsent > 0) return 'unsent';
      }
      await engine.forget();
      forgetCodes();
      // Not waited for: the phone is signed out with or without the server.
      retry();
      return 'ok';
    },

    async claimPerson(id: Id) {
      if (account() !== 'in') return false;
      // The two may only just have been entered here.
      const name = engine.holds();
      await sync();
      // Signed out meanwhile, and perhaps someone else in.
      if (engine.holds() !== name) return false;
      const { claimed } = await must<{ claimed: boolean }>('/api/claim', { personId: id });
      if (!claimed || engine.holds() !== name) return false;
      await engine.claimed(id);
      await sync();
      return true;
    },

    async setShare(on) {
      if (account() !== 'in' || engine.snapshot().me === null) return false;
      const { done } = await must<{ done: boolean }>('/api/share', { table: 'weight_entries', on });
      if (done) await sync();
      return done;
    },

    exportAll: () => exported('household'),
    exportOwn: () => exported('weight'),

    async deleteAll(password) {
      const name = engine.holds();
      const reply = await confirmed('/api/wipe', { password });
      if (reply !== 'ok') return reply;
      // Not what someone else has entered meanwhile.
      if (engine.holds() === name) await engine.wiped();
      forgetCodes();
      await sync();
      return 'ok';
    },

    async settleWipe(password, keep) {
      const body = { password, wipes: engine.wipes(), keepDeleted: keep === 'deleted' };
      const reply = await confirmed('/api/settle-wipe', body);
      if (reply === 'ok') await sync();
      return reply;
    },

    async lookupBarcode(code): Promise<LookupReply | { status: 'offline' }> {
      if (!engine.snapshot().settings.onlineLookup) return { status: 'off' };
      // The server goes by the household's switch as it has it.
      const name = engine.holds();
      await sync();
      const reply = engine.holds() === name ? await ask('/api/barcode', { code }) : null;
      if (!reply) return { status: 'offline' };
      return reply.status === 200 ? (reply.body as LookupReply) : { status: 'error' };
    },
  };
}

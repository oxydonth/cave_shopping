// Edits, undo and syncing on the phone (WP-5 section 4). Everything is stored
// before it is shown or sent, so that nothing is lost when the app is closed.
import type { Id } from '../domain/types.ts';
import { NotErased } from './errors.ts';
import type { Refused, SyncState, Tx, Unsubscribe, UndoReply } from './index.ts';
import { createLive, type Listen } from './live.ts';
import { isoTime, planConflicts, toSyncData, type SyncData } from './map.ts';
import { mergeRow, type StoredRow } from './merge.ts';
import { correctionFrom, createClock, moveBack, newer, rankOf } from './stamp.ts';
import { keyOf, type Draft, type RowRecord, type Store, type UndoStep } from './store.ts';
import { groupsOf, isTableName, snake, TABLES, type TableName } from './tables.ts';
import { runEdit, same, undoChanges } from './tx.ts';

/** What the server may ask apps to have at least. */
export const CLIENT = 1;

const UNDO_STEPS = 20;
const MAX_ROWS = 500;
const MAX_BYTES = 1_000_000;
const RETRY_FIRST = 2 * 1000;
const RETRY_MOST = 60 * 1000;
/**
 * A request without an answer would hold back every later sync. The server gives a
 * request half a minute to arrive and a minute to take its answer, and a slow
 * network may need both.
 */
export const SEND_LIMIT = 90 * 1000;

/** One request to the service; it rejects when the server is not reached. */
export type Send = (
  path: string,
  body?: object,
  stop?: AbortSignal,
) => Promise<{ status: number; body: unknown }>;

export interface EngineOptions {
  store: Store;
  send: Send;
  now?: () => number;
  /** The app's release: after an update, refused rows are tried again. */
  release?: string;
  /** Replaced by the tests, which break it on purpose. */
  merge?: typeof mergeRow;
  /** `SEND_LIMIT`, shorter in tests. */
  sendLimit?: number;
  /** Opens a live stream, as `eventStream`; left out, the app syncs without one. */
  listen?: Listen;
  /** Whether the app is in front of someone; else it neither listens nor polls. */
  seen?: () => boolean;
}

interface Head {
  status: string;
  household_id?: string;
  person_id?: string | null;
  revoked?: string | null;
  epoch?: string;
  wipes?: string[];
  server_now?: number;
}
interface WireRow {
  table: string;
  row: Record<string, unknown>;
}
interface Pulled extends Head {
  rows: WireRow[];
  next: number;
  more: boolean;
}
interface Pushed extends Head {
  rows: WireRow[];
  rejected: { index: number; code: string }[];
}

/** One question whether the server is there, without saying who asks. */
type Knock = () => Promise<{ status: number; body: unknown }>;

/** Ends a round of syncing with what the person should see. */
class Stop {
  readonly server: SyncState['server'] | null;
  constructor(server: SyncState['server'] | null) {
    this.server = server;
  }
}
/** The server's copy was restored: begin again. */
class Again {}

const INTERNAL = new Set(['household_id', 'seq', 'updated_at']);

const camel = (column: string): string =>
  column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

export function fromServer(row: Record<string, unknown>): StoredRow {
  const found = Object.entries(row).filter(([column]) => !INTERNAL.has(column));
  return Object.fromEntries(found.map(([column, value]) => [camel(column), value])) as StoredRow;
}

export const toServer = (row: StoredRow): Record<string, unknown> =>
  Object.fromEntries(Object.entries(row).map(([column, value]) => [snake(column), value]));

/** Whether the phone's storage takes nothing more. */
const noRoom = (error: unknown): boolean =>
  (error as { name?: unknown } | null)?.name === 'QuotaExceededError';

/** Rows that not everyone in the household may see: weight, goals, notes. */
const isPrivate = (table: string): boolean => isTableName(table) && TABLES[table].read !== 'household';

/** Whether an unsent change of this phone gave way to "cooked". */
function overruledBy(record: RowRecord, server: StoredRow): boolean {
  if (!isTableName(record.table)) return false;
  return record.unsent.some((group) => {
    const columns = groupsOf(record.table as TableName)[group] ?? [];
    return (
      newer(server.stamps[group], record.row.stamps[group]) &&
      rankOf(server.stamps[group]) === 2 &&
      rankOf(record.row.stamps[group]) < 2 &&
      columns.some((column) => !same(server[column], record.row[column]))
    );
  });
}

/** A reply, when it arrived by the phone's clock, and how long the request took. */
interface Answered {
  status: number;
  body: unknown;
  received: number;
  took: number;
}

let turn: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` after the other calls that set the session's cookie, also those of
 * other tabs, where the browser can tell of them. Whoever is answered 401 asks
 * once more after them: the new cookie may only just be arriving.
 */
export function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
  if (locks) return locks.request('cave_shopping:session', fn) as Promise<T>;
  const mine = turn.then(fn);
  turn = mine.catch(() => {});
  return mine;
}

export async function createEngine(options: EngineOptions) {
  const { store, send, now = Date.now, release, merge = mergeRow, sendLimit = SEND_LIMIT } = options;
  const seen = options.seen ?? (() => globalThis.document?.visibilityState !== 'hidden');
  const { contents } = store;
  const clock = createClock(contents.meta.device, now);
  const meta = () => contents.meta;

  /** Never behind what is stored, and not ahead of the server because of it. */
  function seeAll() {
    for (const record of contents.records.values()) clock.see(record.row.stamps);
    if (meta().lastSync !== null) clock.correct(meta().correction);
  }
  seeAll();

  let full = false;
  if (release !== undefined && release !== meta().release && !store.outdated) {
    await store
      .change((draft) => {
        for (const { table, id } of [...contents.rejected.values()]) draft.accept(table, id);
        draft.meta({ release });
      })
      .catch((error: unknown) => {
        // A full phone still starts.
        if (!noRoom(error)) throw error;
        full = true;
      });
  }

  const reader = {
    read: (table: TableName, id: Id) => contents.tables.get(table)?.get(id),
    rows: (table: TableName) => contents.tables.get(table)?.values() ?? [],
  };

  // Who this tab is for --------------------------------------------------------

  // Another tab may have signed out, or signed in someone else: a tab of the
  // former person then shows nothing and stores nothing.
  let mine = meta().identity?.name ?? null;
  function ours(): boolean {
    const { account, identity } = meta();
    if (account === 'out' || identity === null) return false;
    mine ??= identity.name;
    return identity.name === mine;
  }
  /**
   * Who the phone is for, to tell whether that changed while something was
   * awaited: a request goes with the cookie of whoever is signed in by then.
   */
  const who = () => JSON.stringify([meta().identity?.name ?? null, meta().identity?.personId ?? null]);
  /** What the other tabs are told of when it changes. */
  const whose = () => JSON.stringify([meta().account, meta().identity, meta().keepsWeight]);

  // When the server can tell of changes -----------------------------------------

  /** Ends what `start` began. */
  let stop: (() => void) | null = null;
  const live =
    options.listen &&
    createLive(
      options.listen,
      () => stop !== null && seen() && ours() && meta().account === 'in' && !store.outdated,
      () => later(0),
    );

  // What the screens read -------------------------------------------------------

  let server: SyncState['server'] = full ? 'storageFull' : 'ok';
  /** Of the server, while nobody is signed in and no round asks it anything. */
  let reached: SyncState['server'] = 'ok';
  let notices: SyncState['notices'] = [];
  let wrongPerson = false;
  const overruled = new Set<Id>();

  /**
   * Whether anything is shown. Not once a newer app has the store: what happens
   * there, such as a sign-out, is not heard of here.
   */
  const showing = () => !store.outdated && ours();
  const none = new Map<string, Map<Id, StoredRow>>();
  const view = () => (showing() ? contents.tables : none);
  const context = () => ({
    me: showing() ? meta().identity!.personId : null,
    keepsWeight: meta().keepsWeight,
  });
  let shown = showing();
  let data: SyncData = toSyncData(view(), context());
  const readState = (): SyncState => {
    const here = showing();
    return {
      account: here ? meta().account : 'out',
      wrongPerson: here && wrongPerson,
      unsent: here ? [...contents.records.values()].filter((r) => r.dirty).length : 0,
      rejected: here ? contents.rejected.size : 0,
      lastSync: here ? meta().lastSync : null,
      notices: here ? notices : [],
      planConflicts: planConflicts(view()),
      overruled: here ? [...overruled] : [],
      // Before anything else: the app must be loaded again.
      // A phone too full to store who signs in says so, also while signed out.
      server: store.outdated
        ? 'upgrade'
        : here || server === 'storageFull'
          ? server
          : meta().account === 'out'
            ? reached
            : 'ok',
    };
  };
  let state = readState();

  const dataListeners = new Set<() => void>();
  const stateListeners = new Set<(state: SyncState) => void>();
  const syncListeners = new Set<(tables: ReadonlySet<TableName>) => void>();
  const listen = <T>(set: Set<T>, cb: T): Unsubscribe => {
    set.add(cb);
    return () => set.delete(cb);
  };

  /** `changed` left out: everything may have. */
  function refresh(changed?: ReadonlySet<string>) {
    // Hidden, or shown again: every table looks different.
    if (showing() !== shown) changed = undefined;
    shown = showing();
    const before = data;
    data = toSyncData(view(), context(), data, changed);
    const next = readState();
    const differs = JSON.stringify(next) !== JSON.stringify(state);
    if (differs) state = next;
    const other = before.me !== data.me || before.keepsWeight !== data.keepsWeight;
    if (changed === undefined || changed.size > 0 || other) for (const cb of dataListeners) cb();
    if (differs) for (const cb of stateListeners) cb(state);
    // Signed in or out meanwhile, here or in another tab.
    live?.check();
  }

  /**
   * Stores, then shows. Returns the tables that changed, or null where nothing
   * was stored because the phone is no longer signed in as this tab is.
   * `always`: the change decides that itself.
   */
  async function write(
    fn: (draft: Draft, changed: Set<string>) => void,
    always = false,
  ): Promise<Set<string> | null> {
    const changed = new Set<string>();
    let stored = false;
    let told = false;
    const change = store.change((draft) => {
      // Asked here, where what other tabs stored is read.
      if (!always && !ours()) return;
      stored = true;
      const was = whose();
      fn(
        {
          ...draft,
          put: (record, local) => {
            changed.add(record.table);
            draft.put(record, local);
          },
          remove: (table, id) => {
            changed.add(table);
            draft.remove(table, id);
          },
          clear: () => {
            for (const table of contents.tables.keys()) changed.add(table);
            draft.clear();
          },
        },
        changed,
      );
      told = whose() !== was;
    });
    await change.catch((error: unknown) => {
      if (noRoom(error)) server = 'storageFull';
      refresh();
      throw error;
    });
    refresh(changed);
    if (told) store.announce();
    return stored ? changed : null;
  }

  /** As `write`, for a round of syncing, which ends if it is not this tab's any more. */
  async function keep(fn: (draft: Draft) => void): Promise<Set<string>> {
    const changed = await write(fn);
    if (!changed) throw new Stop(null);
    return changed;
  }

  store.onOutdated(() => refresh());
  store.onAnnounced(() => {
    // The database may be closing: then there is nothing left to show.
    void store.look().then(
      () => refresh(),
      () => {},
    );
  });

  /** Tells of what arrived, once it is stored. */
  function arrived(tables: Set<string>) {
    const known = new Set([...tables].filter(isTableName));
    if (known.size > 0) for (const cb of syncListeners) cb(known);
  }

  // Weight ------------------------------------------------------------------------

  /** An undo step holds the values: none stays for a private row that is gone. */
  function dropStaleUndo(draft: Draft) {
    const gone = (step: UndoStep) =>
      step.changes.some((c) => isPrivate(c.table) && !contents.records.has(keyOf(c.table, c.id)));
    for (const step of contents.undo.filter(gone)) draft.dropUndo(step.n);
  }

  /**
   * Another person's weight goes unless it is shared; one's own goes if this phone
   * is not to keep it. Unsent rows stay until they are sent.
   */
  function erase(draft: Draft) {
    const me = meta().identity?.personId ?? null;
    const shared = new Set(
      [...(contents.tables.get('person_shares')?.values() ?? [])]
        .filter((s) => s.shared === true && !s.deleted)
        .map((s) => `${String(s.tableName)}/${String(s.personId)}`),
    );
    for (const { table, id, row, dirty } of [...contents.records.values()]) {
      if (dirty || !isPrivate(table)) continue;
      const others = row.personId !== me && !shared.has(`${table}/${String(row.personId)}`);
      if (others || !meta().keepsWeight) draft.remove(table, id);
    }
    dropStaleUndo(draft);
  }

  // Replies -----------------------------------------------------------------------

  /** What a reply says before its rows. Throws if the round ends here. */
  async function heed(head: Head, { received, took }: Answered): Promise<void> {
    // Signed out while the reply was on its way.
    const identity = meta().identity;
    if (!identity || !ours()) throw new Stop(null);
    if (head.status === 'no_household') {
      await keep((draft) => draft.meta({ account: 'signInAgain' }));
      throw new Stop('noHousehold');
    }
    if (head.status === 'upgrade' || head.status === 'reset' || head.status === 'wipeUnknown') {
      throw new Stop(head.status);
    }
    // Another household at this address: nothing of this one belongs there.
    if (identity.householdId !== null && head.household_id !== identity.householdId) throw new Stop('reset');
    const known = { epoch: head.epoch!, wipes: head.wipes! };
    if (head.status === 'restored') {
      // The server went back in time: all that this phone may write is sent again.
      await keep((draft) => {
        const person = head.person_id ?? meta().identity!.personId;
        for (const record of [...contents.records.values()]) {
          // Sharing is off after a restore, also where the copy never knew of it.
          if (record.table === 'person_shares') draft.remove(record.table, record.id);
          else if (mayWrite(record, person)) {
            draft.put({ ...record, dirty: true }, true);
          }
        }
        draft.meta({ ...known, cursor: 0 });
      });
      throw new Again();
    }
    await keep((draft) => {
      const identity = meta().identity!;
      let { personId } = identity;
      // A wrong "I am …" was taken back: those rows are gone, also unsent ones.
      if (personId !== null && head.revoked === personId) {
        const revoked = (row: StoredRow) => row.personId === personId;
        for (const { table, id, row } of [...contents.records.values()]) {
          if (isPrivate(table) && revoked(row)) draft.remove(table, id);
        }
        dropStaleUndo(draft);
        personId = null;
      }
      if (personId === null && head.person_id && head.person_id !== head.revoked) personId = head.person_id;
      const correction = correctionFrom(meta().correction, head.server_now!, received, took);
      clock.correct(correction);
      draft.meta({
        ...known,
        correction,
        identity: { ...identity, householdId: head.household_id!, personId },
      });
    });
  }

  /** Whether this phone sends such a row for this person. */
  function mayWrite(record: RowRecord, person: string | null): boolean {
    if (!isTableName(record.table)) return false;
    const def = TABLES[record.table];
    if (def.writer === 'server') return false;
    return !def.owner || (person !== null && record.row.personId === person);
  }

  /** Each gives up waiting for one request under way: at a sign-out. */
  const waits = new Set<(why: Stop) => void>();

  /** What `fn` gives, unless a sign-out or `sendLimit` comes first. `longer` starts the limit anew. */
  async function waited<T>(fn: (longer: () => void) => Promise<T>): Promise<T> {
    let late: ReturnType<typeof setTimeout> | undefined;
    let giveUp!: (why: Stop) => void;
    const limit = () => {
      clearTimeout(late);
      late = setTimeout(() => giveUp(new Stop('unreachable')), sendLimit);
    };
    try {
      return await Promise.race([
        fn(limit),
        new Promise<never>((_, fail) => {
          waits.add((giveUp = fail));
          limit();
        }),
      ]);
    } catch (error) {
      // "No internet" only where the phone says so too: else it is the home server.
      throw error instanceof Stop
        ? error
        : new Stop(globalThis.navigator?.onLine ? 'unreachable' : 'offline');
    } finally {
      clearTimeout(late);
      waits.delete(giveUp);
    }
  }

  async function timed(path: string, body?: object, stop?: AbortSignal): Promise<Answered> {
    const sent = now();
    const began = performance.now();
    const reply = await send(path, body, stop);
    const received = now();
    // The longer of the two: the clock may be set during the request, and
    // `performance.now` may sleep with the phone.
    return { ...reply, received, took: Math.max(received - sent, Math.ceil(performance.now() - began)) };
  }

  /** Each asks once more for one read that has had no answer yet; settles with that request. */
  const asks = new Set<() => Promise<void>>();
  const askOnceMore = () => Promise.all([...asks].map((ask) => ask()));

  /** The server takes no more from one phone at once: it says nothing about the others. */
  const busy = ({ status, body }: Answered) =>
    status === 503 && (body as { error?: unknown } | null)?.error === 'busy';

  /**
   * A read that can be asked a second time beside the first. The first is not given up, so a
   * slow server is not made to start over; of the later ones only the newest stays. Whichever
   * is answered first counts: all ask for the same, from the same place.
   */
  async function read(path: string, body?: object): Promise<Answered> {
    const first = new AbortController();
    let second: AbortController | undefined;
    let more!: () => Promise<void>;
    try {
      return await waited(
        (longer) =>
          new Promise<Answered>((resolve, reject) => {
            let open = 0;
            let refused: Answered | undefined;
            const ask = (stop: AbortController) => {
              open++;
              return timed(path, body, stop.signal).then(
                (reply) => {
                  if (!busy(reply)) return resolve(reply);
                  refused = reply;
                  if (--open === 0) resolve(refused);
                },
                (error: unknown) => {
                  if (--open > 0) return;
                  if (refused) resolve(refused);
                  else reject(error);
                },
              );
            };
            more = () => {
              second?.abort();
              longer();
              return ask((second = new AbortController()));
            };
            asks.add(more);
            ask(first);
          }),
      );
    } finally {
      asks.delete(more);
      first.abort();
      second?.abort();
    }
  }

  /** `body` is made after the look at the store, from what is there then. */
  async function call(path: string, body?: () => object): Promise<Answered> {
    let asked: string | undefined;
    async function once(): Promise<Answered> {
      // Before every send, also without a word from the tab that changed it.
      if (await store.look()) refresh();
      // Asked once more only for the same account and person as at first.
      if (leaving || !ours() || (asked !== undefined && asked !== who())) throw new Stop(null);
      asked = who();
      const made = body?.();
      // Only what changes nothing on the server may be asked twice.
      if (path === '/api/pull' || path === '/api/me') return read(path, made);
      return waited(() => timed(path, made));
    }
    let reply = await once();
    if (reply.status === 401) {
      // Perhaps only because the session's cookie was just being renewed.
      await waited(() => inTurn(async () => {}));
      reply = await once();
    }
    if (reply.status === 401) {
      await keep((draft) => draft.meta({ account: 'signInAgain' }));
      throw new Stop(null);
    }
    if (reply.status === 507) throw new Stop('full');
    if (reply.status === 400 || reply.status === 413 || reply.status === 200) return reply;
    throw new Stop('unreachable');
  }

  const known = () => ({ epoch: meta().epoch, client: CLIENT, wipes: meta().wipes });

  // Pull --------------------------------------------------------------------------

  async function pull(): Promise<Head> {
    const found: WireRow[] = [];
    const start = meta().cursor;
    let since = start;
    let head: Pulled;
    do {
      const reply = await call('/api/pull', () => ({ since, ...known() }));
      if (reply.status !== 200) throw new Stop('unreachable');
      head = reply.body as Pulled;
      await heed(head, reply);
      found.push(...head.rows);
      since = head.next;
    } while (head.more);

    const changed = await keep((draft) => {
      // Moved meanwhile: set back for weight that is kept here again, or by a
      // newer round, where tabs cannot wait for each other. These rows are old
      // then, and could overwrite newer ones for good.
      if (meta().cursor !== start) return;
      for (const { table, row } of found) {
        const incoming = fromServer(row);
        clock.see(incoming.stamps);
        const local = contents.records.get(keyOf(table, incoming.id));
        if (!local?.dirty) {
          if (!meta().keepsWeight && isPrivate(table)) draft.remove(table, incoming.id);
          // One's own change comes back: nothing to tell anybody.
          else if (!local || !same(local.row, incoming)) {
            draft.put({ table, row: incoming, dirty: false, unsent: [] }, false);
          }
          continue;
        }
        if (overruledBy(local, incoming)) overruled.add(incoming.id);
        // The server's row is the base: what this app does not know stays.
        const merged = merge(table, incoming, local.row);
        const dirty = merged !== incoming;
        if (!dirty) draft.accept(table, incoming.id);
        draft.put({ table, row: merged, dirty, unsent: dirty ? local.unsent : [] }, false);
      }
      erase(draft);
      draft.meta({ cursor: since });
    });
    arrived(changed);
    return head;
  }

  // Push --------------------------------------------------------------------------

  /** Stamps the server would change are moved first, with the undo steps' own. */
  async function settleTime(serverNow: number) {
    await keep((draft) => {
      // Read here, not before: an edit made meanwhile must not be written over.
      const dirty = [...contents.records.values()].filter((r) => r.dirty);
      const moved = moveBack(
        dirty.map((r) => r.row),
        serverNow,
      );
      const steps = contents.undo.map((step) => ({ ...step, changes: [...step.changes] }));
      const touched = new Set<number>();
      moved.forEach((row, i) => {
        const record = dirty[i]!;
        if (row === record.row) return;
        draft.put({ ...record, row }, false);
        for (const step of steps) {
          step.changes.forEach((change, at) => {
            if (change.table !== record.table || change.id !== record.id) return;
            const stamps = { ...change.after.stamps };
            for (const [group, stamp] of Object.entries(record.row.stamps)) {
              if (stamps[group] !== stamp || row.stamps[group] === stamp) continue;
              stamps[group] = row.stamps[group]!;
              touched.add(step.n);
            }
            step.changes[at] = { ...change, after: { ...change.after, stamps } };
          });
        }
      });
      for (const step of steps) if (touched.has(step.n)) draft.setUndo(step);
    });
  }

  /** Unsent rows this phone may send now, parents first. */
  function toSend(person: string | null): RowRecord[] {
    const identity = meta().identity;
    if (!identity) return [];
    // Own rows go only while the server sees the same person as this phone does.
    const own = person !== null && person === identity.personId ? person : null;
    return [...contents.records.values()]
      .filter((record) => {
        if (!record.dirty || !mayWrite(record, own)) return false;
        const refused = contents.rejected.get(keyOf(record.table, record.id));
        // A missing parent may have arrived meanwhile.
        return !refused || refused.rev !== record.rev || refused.code === '23503';
      })
      .sort((a, b) => TABLES[a.table as TableName].position - TABLES[b.table as TableName].position);
  }

  async function pushBatch(batch: RowRecord[]): Promise<void> {
    let going: RowRecord[] = [];
    const reply = await call('/api/push', () => {
      // As they are now: another tab may have removed or changed some.
      going = batch.flatMap((r) => {
        const now = contents.records.get(keyOf(r.table, r.id));
        return now?.dirty ? [now] : [];
      });
      return { rows: going.map((r) => ({ table: r.table, row: toServer(r.row) })), ...known() };
    });
    if (reply.status !== 200) {
      // The call as a whole was refused: halve it until the bad row is alone.
      if (going.length > 1) {
        const half = Math.ceil(going.length / 2);
        await pushBatch(going.slice(0, half));
        await pushBatch(going.slice(half));
        return;
      }
      const [record] = going;
      if (!record) return;
      await keep((draft) =>
        draft.reject({ table: record.table, id: record.id, code: 'request', rev: record.rev }),
      );
      return;
    }
    const head = reply.body as Pushed;
    await heed(head, reply);
    const changed = await keep((draft) => {
      for (const { table, row } of head.rows) {
        const incoming = fromServer(row);
        clock.see(incoming.stamps);
        const sent = going.find((r) => r.table === table && r.id === incoming.id);
        const local = contents.records.get(keyOf(table, incoming.id));
        if (!sent || !local) continue;
        draft.accept(table, incoming.id);
        if (overruledBy(local, incoming)) overruled.add(incoming.id);
        // Changed again while it was on its way, or not yet known to an older
        // server: what the reply lacks stays unsent.
        const merged = merge(table, incoming, local.row);
        const dirty = merged !== incoming;
        draft.put({ table, row: merged, dirty, unsent: dirty ? local.unsent : [] }, false);
      }
      for (const { index, code } of head.rejected) {
        const sent = going[index]!;
        draft.reject({ table: sent.table, id: sent.id, code, rev: sent.rev });
      }
      erase(draft);
    });
    arrived(changed);
  }

  async function push(records: RowRecord[]): Promise<void> {
    let batch: RowRecord[] = [];
    let size = 0;
    for (const record of records) {
      const bytes = new TextEncoder().encode(JSON.stringify(record.row)).length;
      if (batch.length > 0 && (batch.length === MAX_ROWS || size + bytes > MAX_BYTES)) {
        await pushBatch(batch);
        batch = [];
        size = 0;
      }
      batch.push(record);
      size += bytes;
    }
    if (batch.length > 0) await pushBatch(batch);
  }

  // A round -----------------------------------------------------------------------

  async function readNotices(): Promise<void> {
    const me = await call('/api/me');
    if (me.status === 200) notices = (me.body as { notices: SyncState['notices'] }).notices;
  }

  async function round(): Promise<void> {
    const head = await pull();
    await settleTime(head.server_now!);
    let person = head.person_id ?? null;
    const chosen = meta().identity?.personId ?? null;
    // A copy from before "I am …" was chosen: the choice is made again.
    if (person === null && chosen !== null) {
      await push(toSend(null).filter((r) => r.table === 'people'));
      const reply = await call('/api/claim', () => ({ personId: chosen }));
      if ((reply.body as { claimed?: boolean }).claimed) person = chosen;
    }
    const held = meta().identity?.personId ?? null;
    wrongPerson = held !== null && person !== held;
    await push(toSend(person));
  }

  async function oneSync(): Promise<void> {
    if (leaving || store.outdated) return;
    // As the store has it now: a tab that was not told may be ours again.
    if (await store.look()) refresh();
    if (!ours() || meta().account !== 'in') return;
    const before = server;
    server = 'syncing';
    refresh(new Set());
    let restored = false;
    try {
      for (let restarts = 0; ; restarts++) {
        try {
          await round();
          break;
        } catch (error) {
          if (!(error instanceof Again) || restarts >= 3) throw error;
          restored = true;
        }
      }
      await readNotices();
      await keep((draft) => draft.meta({ lastSync: isoTime(now() + meta().correction) }));
      server = restored ? 'restored' : 'ok';
    } catch (error) {
      if (error instanceof Stop) {
        server = error.server ?? 'ok';
        // A full server still says why.
        if (server === 'full') await readNotices().catch(() => {});
      } else {
        server = noRoom(error) ? 'storageFull' : error instanceof Again ? 'unreachable' : before;
        throw error;
      }
    } finally {
      refresh(new Set());
    }
  }

  /** Waits for other tabs, where the browser can tell of them. */
  function alone<T>(fn: () => Promise<T>): Promise<T> {
    const locks = (globalThis.navigator as { locks?: LockManager } | undefined)?.locks;
    return locks ? (locks.request('cave_shopping:sync', fn) as Promise<T>) : fn();
  }

  // One round at a time, also across tabs; a call meanwhile asks for one more.
  let running: Promise<void> | null = null;
  let again = false;
  /** The round of this tab that is under way, not one that waits for another tab's. */
  let working: Promise<void> = Promise.resolve();
  let leaving = false;
  function sync(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    const rounds = async () => {
      do {
        again = false;
        working = oneSync().catch((error: unknown) => {
          // Where a newer app took the store over, the state says it.
          if (!store.outdated) throw error;
        });
        await working;
      } while (again);
    };
    running = alone(rounds).finally(() => {
      running = null;
    });
    return running;
  }

  /**
   * Signed out, no round asks the server anything: so whether it is there is asked on its
   * own, and the sign-in page can say so before anyone has typed a password. Until it is,
   * the question is asked again: the server may come back without the phone hearing of it.
   */
  function reach(knock: Knock): Promise<void> {
    if (!seen() || store.outdated || meta().account !== 'out') return Promise.resolve();
    // One at a time: what asks for it meanwhile is answered by the one under way.
    return (knocking ??= ask(knock).finally(() => (knocking = null)));
  }
  let knocking: Promise<void> | null = null;
  let knockAgain: ReturnType<typeof setTimeout> | null = null;
  let knockAfter = RETRY_FIRST;
  function unknock() {
    if (knockAgain !== null) clearTimeout(knockAgain);
    knockAgain = null;
  }
  async function ask(knock: Knock): Promise<void> {
    let found: SyncState['server'];
    try {
      const { status, body } = await waited(knock);
      // Only our own server's word for "I do not know who asks": a page of somebody
      // else's, as in a hotel's network, says nothing about it.
      const ours = status === 401 && (body as { error?: unknown } | null)?.error === 'signed_out';
      found = ours ? 'ok' : 'unreachable';
    } catch (error) {
      // No state: somebody signs in or out meanwhile, and says more than this.
      const { server: why } = error as Stop;
      if (why === null) return;
      found = why;
    }
    reached = found;
    refresh(new Set());
    unknock();
    if (found === 'ok') knockAfter = RETRY_FIRST;
    else if (stop) {
      knockAgain = setTimeout(() => void reach(knock).catch(() => {}), knockAfter);
      knockAfter = Math.min(knockAfter * 2, RETRY_MOST);
    }
  }

  /**
   * "Try again": asks once more for what has had no answer, or starts a round. Settles when
   * that request, or that round, has ended, however it ended.
   */
  async function askAnew(): Promise<void> {
    if (asks.size > 0) await askOnceMore();
    else await sync().catch(() => {});
  }

  // When to sync ------------------------------------------------------------------

  let timer: ReturnType<typeof setTimeout> | null = null;
  let due = 0;
  let retry = RETRY_FIRST;

  /** A sync that is due sooner stays. */
  function later(delay: number) {
    const at = performance.now() + delay;
    if (!stop || (timer !== null && due <= at)) return;
    if (timer !== null) clearTimeout(timer);
    due = at;
    timer = setTimeout(() => {
      timer = null;
      void sync()
        .catch(() => {})
        .then(() => {
          const failed = server === 'offline' || server === 'unreachable';
          // In the background nothing is asked until the app is seen again.
          if (seen()) later(failed ? retry : RETRY_MOST);
          retry = failed ? Math.min(retry * 2, RETRY_MOST) : RETRY_FIRST;
        });
    }, delay);
  }

  /**
   * Syncs now, after edits, on a live signal, when the app is seen again or back
   * online, and every minute while it is seen.
   */
  function start(page: Pick<Window, 'addEventListener' | 'removeEventListener'> = window) {
    stop?.();
    // Also as the app is left: what was just entered is sent.
    const soon = () => {
      if (seen()) live?.retry();
      else live?.check();
      later(0);
    };
    // The connection is back, or the phone woke: what was asked before may never be answered.
    const back = () => {
      if (seen()) void askOnceMore();
      soon();
    };
    page.addEventListener('online', back);
    page.addEventListener('visibilitychange', back);
    stop = () => {
      page.removeEventListener('online', back);
      page.removeEventListener('visibilitychange', back);
      if (timer !== null) clearTimeout(timer);
      timer = null;
      stop = null;
      live?.check();
    };
    soon();
  }

  /** A sign-out that the store had no room to note: it is sent all the same. */
  let owed = false;

  /** Not what someone else has signed in meanwhile. */
  const mayErase = () => meta().identity === null || ours();

  async function eraseAll(): Promise<void> {
    // With the erasing, or not at all: the server has not heard of this yet.
    const erased = (draft: Draft) => {
      if (!mayErase()) return;
      draft.clear();
      draft.meta({ unended: true });
    };
    try {
      await write(erased, true);
    } catch {
      if (!mayErase()) return;
      // Not even that can be stored, as on a full phone: the whole database goes.
      try {
        await store.destroy();
      } catch (also) {
        throw new NotErased(also);
      }
      // The delete made room, where the phone was full.
      await store
        .change((draft) => draft.meta({ unended: true }))
        .catch(() => {
          owed = true;
        });
      store.announce();
    }
  }

  /**
   * Runs `fn` while no round is under way or starts, and begins anew from there.
   * Neither the network nor another tab is waited for: every change of theirs
   * asks first who is signed in.
   */
  async function halted(fn: () => Promise<void>): Promise<void> {
    leaving = true;
    for (const fail of waits) fail(new Stop(null));
    try {
      await working.catch(() => {});
      await fn();
    } finally {
      leaving = false;
    }
    server = 'ok';
    notices = [];
    wrongPerson = false;
    overruled.clear();
    refresh();
  }

  return {
    state: () => state,
    onState: (cb: (state: SyncState) => void) => listen(stateListeners, cb),
    snapshot: () => data,
    refused: (): Refused =>
      showing()
        ? [...contents.rejected.values()].flatMap(({ table, id }) => {
            const record = contents.records.get(keyOf(table, id));
            return record ? [{ table: table as TableName, row: record.row }] : [];
          })
        : [],
    subscribe: (cb: () => void) => listen(dataListeners, cb),
    onSynced: (cb: (tables: ReadonlySet<TableName>) => void) => listen(syncListeners, cb),
    sync,
    retry: askAnew,
    reach,
    start,

    async edit(opId: Id, fn: (tx: Tx) => void, o?: { silent?: true }): Promise<void> {
      const stored = await write((draft) => {
        const changes = runEdit(reader, clock, fn);
        for (const change of changes) {
          const old = contents.records.get(keyOf(change.table, change.id));
          const unsent = [...new Set([...(old?.unsent ?? []), ...change.groups])];
          draft.put({ table: change.table, row: change.after, dirty: true, unsent }, true);
          draft.accept(change.table, change.id);
          overruled.delete(change.id);
        }
        if (!o?.silent && changes.length > 0) draft.addUndo(opId, changes, UNDO_STEPS);
      });
      if (!stored) throw new Error('Not signed in');
      later(500);
    },

    async undo(opId: Id, then?: (tx: Tx) => void): Promise<UndoReply> {
      let reply: UndoReply = { ok: false, reason: 'unknown' };
      await write((draft) => {
        const step = contents.undo.findLast((s) => s.opId === opId);
        if (!step) return;
        const changes = undoChanges(step.changes, reader, clock, then);
        if (!changes) {
          reply = { ok: false, reason: 'changedSince' };
          return;
        }
        for (const change of changes) {
          const old = contents.records.get(keyOf(change.table, change.id));
          const unsent = [...new Set([...(old?.unsent ?? []), ...change.groups])];
          draft.put({ table: change.table, row: change.after, dirty: true, unsent }, true);
          draft.accept(change.table, change.id);
        }
        draft.dropUndo(step.n);
        reply = { ok: true };
      });
      later(500);
      return reply;
    },

    /** After a sign-in. False: the phone holds another account's entries. */
    async signedIn(name: string): Promise<boolean> {
      let taken = false;
      const take = async () => {
        await write((draft) => {
          const identity = meta().identity;
          taken = identity !== null && identity.name !== name;
          if (taken) return;
          mine = name;
          // The server ends the session that the cookie named before.
          owed = false;
          const known = identity ?? { name, householdId: null, personId: null };
          draft.meta({ account: 'in', unended: false, identity: known });
        }, true);
        refresh();
      };
      // This tab was for someone else, whose round must neither send nor store
      // from here on. Another tab has signed that one out.
      if (mine !== null && mine !== name) await halted(take);
      else await take();
      return !taken;
    },

    /** After signing out: nothing of the account stays. Fails if it could not be erased. */
    forget: (): Promise<void> => halted(eraseAll),

    /** After "Delete all data": nothing stays but who is signed in, and this phone's switch. */
    wiped: (): Promise<void> =>
      halted(async () => {
        try {
          await write((draft) => {
            // The clock and the time of the last sync tell nothing of the data.
            const { identity, keepsWeight, correction, lastSync } = meta();
            draft.clear();
            draft.meta({ account: 'in', keepsWeight, correction, lastSync });
            draft.meta({ identity: identity && { ...identity, personId: null } });
          });
        } catch {
          await eraseAll();
        }
      }),

    /** Reads what another tab stored meanwhile. */
    async look(): Promise<void> {
      if (await store.look()) refresh();
    },
    /** Whose entries the phone holds; null: nobody's. */
    holds: () => meta().identity?.name ?? null,
    who,
    /** The wipes the server has told of. */
    wipes: () => meta().wipes,
    /** What this tab may show of the store, as the exports take it. */
    shown: () => ({ tables: view(), me: context().me }),
    /** A newer app has the store. */
    outdated: () => store.outdated,

    /** The server took "I am …". */
    async claimed(personId: Id): Promise<void> {
      await write((draft) => draft.meta({ identity: { ...meta().identity!, personId } }));
    },

    /** Whether the phone is signed out and the server may not know it. */
    unended: () => meta().account === 'out' && (meta().unended === true || owed),
    async ended(): Promise<void> {
      owed = false;
      await write((draft) => draft.meta({ unended: false }), true);
    },

    /** The server no longer knows the session. */
    async lapsed(): Promise<void> {
      await write((draft) => draft.meta({ account: 'signInAgain' }));
    },

    async keepWeightHere(on: boolean): Promise<void> {
      await write((draft) => {
        draft.meta({ keepsWeight: on, ...(on ? { cursor: 0 } : {}) });
        erase(draft);
      });
      refresh();
      later(0);
    },

    close(): void {
      stop?.();
      unknock();
      store.close();
    },
  };
}

export type Engine = Awaited<ReturnType<typeof createEngine>>;

// The phone's copy in IndexedDB, with the same rows in memory. Every change is one
// transaction: an edit and the note that it is unsent are stored together or not
// at all. Whoever changes the layout raises STORE_VERSION; upgrades keep `rows`.
import { deleteDB, openDB, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { StoredRow } from './merge.ts';
import { STORE_VERSION } from './store-version.ts';
import type { Change } from './tx.ts';

export const STORE_NAME = 'cave_shopping:local';

export interface RowRecord {
  table: string;
  row: StoredRow;
  id: string;
  /** Goes up with every change made on this phone. */
  rev: number;
  /** Not yet on the server. */
  dirty: boolean;
  /** The merge groups changed here since the server last had the row. */
  unsent: string[];
}

export interface Rejected {
  table: string;
  id: string;
  code: string;
  /** The row's `rev` when it was refused. */
  rev: number;
}

export interface UndoStep {
  n: number;
  opId: string;
  changes: Change[];
}

export interface Meta {
  account: 'in' | 'out' | 'signInAgain';
  identity: { name: string; householdId: string | null; personId: string | null } | null;
  cursor: number;
  epoch: string | null;
  /** The wipes the server has told of. */
  wipes: string[];
  /** Server time minus this phone's. */
  correction: number;
  device: string;
  keepsWeight: boolean;
  lastSync: string | null;
  /** The release that last looked at the refused rows. */
  release: string | null;
  /** Signed out, and the server may not have ended the session yet. */
  unended: boolean;
}

export const keyOf = (table: string, id: string): string => `${table}/${id}`;

/** What one change may do. Each call takes effect at once, in memory and in the store. */
export interface Draft {
  /** `local`: made on this phone, not copied from the server. */
  put(record: Omit<RowRecord, 'id' | 'rev'>, local: boolean): void;
  remove(table: string, id: string): void;
  reject(entry: Rejected): void;
  accept(table: string, id: string): void;
  addUndo(opId: string, changes: Change[], keep: number): void;
  setUndo(step: UndoStep): void;
  dropUndo(n: number): void;
  meta(patch: Partial<Meta>): void;
  /** Everything but the device's own letters. */
  clear(): void;
}

export interface Contents {
  records: Map<string, RowRecord>;
  /** The rows alone, by table. */
  tables: Map<string, Map<string, StoredRow>>;
  rejected: Map<string, Rejected>;
  undo: UndoStep[];
  meta: Meta;
}

export interface Store {
  /** As of the last change; another tab's changes come with the next one. */
  readonly contents: Contents;
  change<T>(fn: (draft: Draft) => T): Promise<T>;
  /**
   * Deletes the whole database, where not even a change can be stored. Fails if
   * that fails too: then entries may still be in it.
   */
  destroy(): Promise<void>;
  /**
   * A newer app has used the database: this one must be loaded again. It touches
   * nothing of it any more, and every change fails with `VersionError`.
   */
  readonly outdated: boolean;
  onOutdated(cb: () => void): void;
  /** Reads what another tab stored meanwhile; true if it had stored anything. */
  look(): Promise<boolean>;
  /** Tells other tabs that who is signed in, or what may be kept, has changed. */
  announce(): void;
  onAnnounced(cb: () => void): void;
  close(): void;
}

const STORES = ['rows', 'rejected', 'undo', 'kv'] as const;
type Tx = IDBPTransaction<unknown, (typeof STORES)[number][], 'readwrite'>;
type Reading = IDBPTransaction<unknown, (typeof STORES)[number][], 'readonly'>;

/** What each version adds. `rows` is never cleared: it may hold the only copy. */
export function upgradeStore(db: IDBPDatabase, from: number): void {
  if (from < 1) {
    db.createObjectStore('rows', { keyPath: ['table', 'id'] });
    db.createObjectStore('rejected', { keyPath: ['table', 'id'] });
    db.createObjectStore('undo', { keyPath: 'n' });
    db.createObjectStore('kv');
  }
}

/** `gone`: another tab wants it closed, to delete it or, where `newer`, to upgrade it. */
export function openDatabase(
  name: string = STORE_NAME,
  gone?: (newer: boolean) => void,
): Promise<IDBPDatabase> {
  return openDB(name, STORE_VERSION, {
    upgrade: (db, from) => upgradeStore(db, from),
    // A newer app in another tab wants to upgrade, or one signs out: make way.
    blocking(_, wanted, event) {
      (event.target as IDBDatabase).close();
      gone?.(wanted !== null);
    },
  });
}

const fresh = (device: string): Meta => ({
  account: 'out',
  identity: null,
  cursor: 0,
  epoch: null,
  wipes: [],
  correction: 0,
  device,
  keepsWeight: true,
  lastSync: null,
  release: null,
  unended: false,
});

/** How long the database may take to open. */
export const OPEN_LIMIT = 10 * 1000;

/** Where a newer app has used the database, the store is `outdated` and holds nothing. */
export async function openStore(
  device: () => string,
  name: string = STORE_NAME,
  openLimit: number = OPEN_LIMIT,
): Promise<Store> {
  /** Null once closed for another tab: the next use opens it again. */
  let db: IDBPDatabase | null = null;
  /** The number of changes the memory has seen; -1: read it all again. */
  let version = -1;
  let outdated = false;
  const told = new Set<() => void>();
  function outdate() {
    if (outdated) return;
    outdated = true;
    for (const cb of told) cb();
  }
  function dropped(newer = false) {
    db = null;
    version = -1;
    if (newer) outdate();
  }
  let opening: Promise<IDBPDatabase> | null = null;
  /** A delete that another connection holds up: it goes through once that one closes. */
  let held = false;

  /** An opening that waits behind such a delete is given up, so that nothing hangs. */
  async function opened(): Promise<IDBPDatabase> {
    if (outdated) throw new DOMException('A newer app has used the store', 'VersionError');
    if (held) throw new Error('The database is still in use');
    opening ??= openDatabase(name, dropped)
      .then(
        (made) => (db = made),
        (error: unknown) => {
          if ((error as Error).name === 'VersionError') outdate();
          throw error;
        },
      )
      .finally(() => (opening = null));
    let late: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        opening,
        new Promise<never>((_, fail) => {
          late = setTimeout(() => fail(new Error('The database does not open')), openLimit);
        }),
      ]);
    } finally {
      clearTimeout(late);
    }
  }
  await opened().catch((error: unknown) => {
    if (!outdated) throw error;
  });
  const contents: Contents = {
    records: new Map(),
    tables: new Map(),
    rejected: new Map(),
    undo: [],
    meta: fresh(device()),
  };

  function hold(record: RowRecord) {
    contents.records.set(keyOf(record.table, record.id), record);
    let table = contents.tables.get(record.table);
    if (!table) contents.tables.set(record.table, (table = new Map()));
    table.set(record.id, record.row);
  }

  async function load(tx: Tx | Reading, found: number) {
    const [records, rejected, undo, meta] = await Promise.all([
      tx.objectStore('rows').getAll() as Promise<RowRecord[]>,
      tx.objectStore('rejected').getAll() as Promise<Rejected[]>,
      tx.objectStore('undo').getAll() as Promise<UndoStep[]>,
      tx.objectStore('kv').get('meta') as Promise<Meta | undefined>,
    ]);
    contents.records.clear();
    contents.tables.clear();
    records.forEach(hold);
    contents.rejected = new Map(rejected.map((r) => [keyOf(r.table, r.id), r]));
    contents.undo = undo;
    // None where the database was deleted and made anew.
    contents.meta = meta ?? fresh(contents.meta.device);
    version = found;
  }

  /** As on a phone that was never signed in; the device keeps its letters. */
  function empty() {
    contents.records.clear();
    contents.tables.clear();
    contents.rejected.clear();
    contents.undo = [];
    contents.meta = fresh(contents.meta.device);
  }

  function draftOf(tx: Tx, waiting: Promise<unknown>[]): Draft {
    const rows = tx.objectStore('rows');
    const rejected = tx.objectStore('rejected');
    const undo = tx.objectStore('undo');
    const draft: Draft = {
      put(record, local) {
        const old = contents.records.get(keyOf(record.table, record.row.id));
        const made = { ...record, id: record.row.id, rev: (old?.rev ?? 0) + (local ? 1 : 0) };
        hold(made);
        waiting.push(rows.put(made));
      },
      remove(table, id) {
        contents.records.delete(keyOf(table, id));
        contents.tables.get(table)?.delete(id);
        waiting.push(rows.delete([table, id]));
        draft.accept(table, id);
      },
      reject(entry) {
        contents.rejected.set(keyOf(entry.table, entry.id), entry);
        waiting.push(rejected.put(entry));
      },
      accept(table, id) {
        if (!contents.rejected.delete(keyOf(table, id))) return;
        waiting.push(rejected.delete([table, id]));
      },
      addUndo(opId, changes, keep) {
        const step = { n: (contents.undo.at(-1)?.n ?? 0) + 1, opId, changes };
        contents.undo.push(step);
        waiting.push(undo.put(step));
        while (contents.undo.length > keep) draft.dropUndo(contents.undo[0]!.n);
      },
      setUndo(step) {
        contents.undo = contents.undo.map((s) => (s.n === step.n ? step : s));
        waiting.push(undo.put(step));
      },
      dropUndo(n) {
        contents.undo = contents.undo.filter((s) => s.n !== n);
        waiting.push(undo.delete(n));
      },
      meta(patch) {
        contents.meta = { ...contents.meta, ...patch };
      },
      clear() {
        empty();
        waiting.push(rows.clear(), rejected.clear(), undo.clear());
      },
    };
    return draft;
  }

  async function run<T>(fn: (draft: Draft) => T): Promise<T> {
    const tx = (db ?? (await opened())).transaction([...STORES], 'readwrite');
    const done = tx.done;
    // Also if the transaction fails before anyone waits for it.
    done.catch(() => {});
    const waiting: Promise<unknown>[] = [done];
    try {
      const kv = tx.objectStore('kv');
      const found = ((await kv.get('version')) as number | undefined) ?? 0;
      if (found !== version) await load(tx, found);
      const result = fn(draftOf(tx, waiting));
      waiting.push(kv.put(contents.meta, 'meta'), kv.put(found + 1, 'version'));
      version = found + 1;
      await Promise.all(waiting);
      return result;
    } catch (error) {
      version = -1;
      for (const request of waiting) request.catch(() => {});
      try {
        tx.abort();
      } catch {
        // Already over.
      }
      // What was changed in memory is read again.
      await done.catch(() => {});
      throw error;
    }
  }

  async function reload(): Promise<boolean> {
    const tx = (db ?? (await opened())).transaction([...STORES]);
    const done = tx.done;
    done.catch(() => {});
    const found = ((await tx.objectStore('kv').get('version')) as number | undefined) ?? 0;
    const stored = found !== version;
    if (stored) await load(tx, found);
    await done;
    return stored;
  }

  let last: Promise<unknown> = Promise.resolve();
  const change = <T>(fn: (draft: Draft) => T): Promise<T> => {
    const turn = last.then(async () => {
      try {
        return await run(fn);
      } catch (error) {
        // Read again, so that memory shows what is stored.
        if (db) await run(() => {}).catch(() => {});
        throw error;
      }
    });
    last = turn.catch(() => {});
    return turn;
  };

  const look = (): Promise<boolean> => {
    const turn = last.then(reload);
    last = turn.catch(() => {});
    return turn;
  };

  const destroy = (): Promise<void> => {
    const turn = last.then(async () => {
      // Asked for again, it would wait behind the first delete for good.
      if (held) throw new Error('The database is still in use');
      // What a newer app keeps in it is not this one's to delete.
      if (outdated) throw new Error('A newer app has used the store');
      db?.close();
      dropped();
      // A tab that stays open would keep it for good: that too is a failure.
      await new Promise<void>((done, failed) => {
        const blocked = () => {
          held = true;
          failed(new Error('The database is still in use'));
        };
        deleteDB(name, { blocked }).then(() => {
          held = false;
          empty();
          done();
        }, failed);
      });
    });
    last = turn.catch(() => {});
    return turn;
  };

  // A phone with no room still shows what it has.
  if (!outdated) {
    await change(() => {}).catch(async (error: unknown) => {
      if ((error as Error).name !== 'QuotaExceededError') throw error;
      await look();
    });
  }
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null;
  return {
    contents,
    change,
    destroy,
    get outdated() {
      return outdated;
    },
    onOutdated: (cb) => void told.add(cb),
    look,
    announce: () => channel?.postMessage(null),
    onAnnounced: (cb) => channel?.addEventListener('message', () => cb()),
    close: () => {
      channel?.close();
      db?.close();
    },
  };
}

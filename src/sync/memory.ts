// The interface of openSync without a server, for screens and tests. Nothing is
// kept and no password is checked.
import { todayBerlin } from '../app/today.ts';
import type { Id, LookupReply } from '../domain/types.ts';
import { buildExport } from './backup.ts';
import { idColumns, randomId, rowId } from './ids.ts';
import type { Sync, SyncState, Unsubscribe } from './index.ts';
import { planConflicts, toSyncData, type SyncData } from './map.ts';
import type { StoredRow } from './merge.ts';
import { createClock, makeStamp, newDevice } from './stamp.ts';
import { columnsOf, groupsOf, TABLE_NAMES, type TableName } from './tables.ts';
import { clean, runEdit, undoChanges, type Change } from './tx.ts';

/** A row to start with, or one that arrives from the other phone. */
export interface SampleRow {
  table: TableName;
  /** Left out: the derived id, or a random one. */
  id?: Id;
  patch: object;
}

export interface Sample {
  /** The person this phone belongs to. */
  me?: Id | null;
  signedIn?: boolean;
  /** Names that can sign in; absent: any name. */
  accounts?: { name: string; personId: Id | null }[];
  rows?: SampleRow[];
  /** Answers of lookupBarcode, by code. */
  products?: Record<string, LookupReply>;
  now?: () => number;
}

export interface MemorySync extends Sync {
  /** As if these had come from the server: calls onSynced. */
  receive(rows: SampleRow[]): void;
}

const UNDO_STEPS = 20;

/** What names a row that the server makes. Its id is the server's own. */
const SERVER_KEYS: Partial<Record<TableName, readonly string[]>> = {
  person_shares: ['personId', 'tableName'],
  offer_coverage: ['chain', 'validOn'],
  offer_sources: ['chain'],
  shop_prices: ['chain'],
};

export function openMemorySync(sample: Sample = {}): MemorySync {
  const now = sample.now ?? Date.now;
  const clock = createClock(newDevice(), now);
  const other = createClock(newDevice(), now);
  const accounts = sample.accounts?.map((a) => ({ ...a }));
  const tables = new Map<TableName, Map<Id, StoredRow>>(TABLE_NAMES.map((t) => [t, new Map()]));
  const none = new Map<TableName, Map<Id, StoredRow>>();
  let me = sample.me ?? null;
  let account: SyncState['account'] = (sample.signedIn ?? true) ? 'in' : 'out';
  let keepsWeight = true;
  let undo: { opId: Id; changes: Change[] }[] = [];

  const reader = {
    read: (table: TableName, id: Id) => tables.get(table)!.get(id),
    rows: (table: TableName) => tables.get(table)!.values(),
  };

  /** A row as the server holds it: written directly, whoever may write the table. */
  function place({ table, id, patch }: SampleRow, stamp: string): void {
    const values = clean(patch) as Record<string, unknown>;
    const named = SERVER_KEYS[table];
    const found = named && [...reader.rows(table)].find((r) => named.every((c) => r[c] === values[c]));
    const rowKey = id ?? found?.id ?? (idColumns(table, values) ? rowId(table, values) : randomId());
    const old = reader.read(table, rowKey);
    const row: StoredRow = old
      ? { ...old, stamps: { ...old.stamps } }
      : { id: rowKey, deleted: false, stamps: {} };
    for (const [group, columns] of Object.entries(groupsOf(table))) {
      if (old && !columns.some((column) => column in values)) continue;
      row.stamps[group] = stamp;
    }
    for (const column of columnsOf(table)) {
      row[column] = column in values ? (values[column] ?? null) : (row[column] ?? null);
    }
    row.deleted = values.deleted === true;
    tables.get(table)!.set(rowKey, row);
  }
  // Older than anything done on the phone.
  for (const row of sample.rows ?? []) place(row, makeStamp(1, 1, '00000000'));

  const view = () => (account === 'out' ? none : tables);
  const context = () => ({ me: account === 'out' ? null : me, keepsWeight });
  let data: SyncData = toSyncData(view(), context());
  const readState = (): SyncState => ({
    account,
    wrongPerson: false,
    unsent: 0,
    rejected: 0,
    lastSync: null,
    notices: [],
    planConflicts: planConflicts(view()),
    overruled: [],
    server: 'ok',
  });
  let state = readState();

  const dataListeners = new Set<() => void>();
  const stateListeners = new Set<(state: SyncState) => void>();
  const syncListeners = new Set<(tables: ReadonlySet<TableName>) => void>();
  const listen = <T>(set: Set<T>, cb: T): Unsubscribe => {
    set.add(cb);
    return () => set.delete(cb);
  };

  /** `changed` left out: everything may have. */
  function refresh(changed?: ReadonlySet<TableName>) {
    data = toSyncData(view(), context(), data, changed);
    const next = readState();
    const stateChanged = JSON.stringify(next) !== JSON.stringify(state);
    if (stateChanged) state = next;
    for (const cb of dataListeners) cb();
    if (stateChanged) for (const cb of stateListeners) cb(state);
  }

  function store(changes: Change[]) {
    if (changes.length === 0) return;
    for (const change of changes) tables.get(change.table)!.set(change.id, change.after);
    refresh(new Set(changes.map((c) => c.table)));
  }

  function forget() {
    for (const rows of tables.values()) rows.clear();
    undo = [];
  }

  return {
    state: () => state,
    onState: (cb) => listen(stateListeners, cb),
    snapshot: () => data,
    // No server refuses anything here.
    refused: () => [],
    subscribe: (cb) => listen(dataListeners, cb),
    onSynced: (cb) => listen(syncListeners, cb),

    async edit(opId, fn, o) {
      if (account === 'out') throw new Error('Not signed in');
      const changes = runEdit(reader, clock, fn);
      if (!o?.silent && changes.length > 0) undo = [...undo, { opId, changes }].slice(-UNDO_STEPS);
      store(changes);
    },
    async undo(opId, then) {
      const step = undo.findLast((s) => s.opId === opId);
      if (!step) return { ok: false, reason: 'unknown' };
      const changes = undoChanges(step.changes, reader, clock, then);
      if (!changes) return { ok: false, reason: 'changedSince' };
      undo = undo.filter((s) => s !== step);
      store(changes);
      return { ok: true };
    },

    async signIn(name, password) {
      const found = accounts?.find((a) => a.name === name);
      if (password === '' || (accounts && !found)) return 'wrong';
      if (found) me = found.personId;
      account = 'in';
      refresh();
      return 'ok';
    },
    async changePassword(current, next) {
      if (account !== 'out' && [...next.normalize('NFKC')].length < 12) return 'tooShort';
      return account === 'in' && current !== '' && next !== '' ? 'ok' : 'wrong';
    },
    async signOut() {
      account = 'out';
      undo = [];
      refresh();
      return 'ok';
    },
    async claimPerson(id) {
      const person = reader.read('people', id);
      if (account !== 'in' || me !== null || !person || person.deleted) return false;
      if (accounts?.some((a) => a.personId === id)) return false;
      me = id;
      const mine = accounts?.find((a) => a.personId === null);
      if (mine) mine.personId = id;
      refresh();
      return true;
    },
    async setShare(on) {
      if (account !== 'in' || me === null) return false;
      place(
        { table: 'person_shares', patch: { personId: me, tableName: 'weight_entries', shared: on } },
        makeStamp(1, clock.tick(), clock.device),
      );
      refresh(new Set(['person_shares']));
      return true;
    },
    async keepWeightHere(on) {
      keepsWeight = on;
      refresh();
    },
    async retry() {},

    async exportAll() {
      return buildExport(view(), 'household', me, todayBerlin(new Date(now())));
    },
    async exportOwn() {
      return buildExport(view(), 'weight', me, todayBerlin(new Date(now())));
    },
    async deleteAll(password) {
      if (account !== 'in' || password === '') return 'wrong';
      forget();
      me = null;
      for (const a of accounts ?? []) a.personId = null;
      refresh();
      return 'ok';
    },
    async settleWipe(password) {
      return password === '' ? 'wrong' : 'ok';
    },
    async lookupBarcode(code) {
      if (!data.settings.onlineLookup) return { status: 'off' };
      return sample.products?.[code] ?? { status: 'missing' };
    },

    receive(rows) {
      for (const row of rows) place(row, makeStamp(1, other.tick(), other.device));
      const changed = new Set(rows.map((row) => row.table));
      refresh(changed);
      for (const cb of syncListeners) cb(changed);
    },
  };
}

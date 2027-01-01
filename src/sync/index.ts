// What the rest of the app may use of src/sync.
import type { DateStr, Id, LookupReply } from '../domain/types.ts';
import type { SyncData } from './map.ts';
import type { TableName } from './tables.ts';
import type { Tx } from './tx.ts';

export { NoStorage, NotErased } from './errors.ts';
export { rowId } from './ids.ts';
export { notCooked, ownCooking } from './map.ts';
export { cookingOf } from './cooking.ts';
export type { SyncData } from './map.ts';
export { openMemorySync, type MemorySync, type Sample, type SampleRow } from './memory.ts';
export { openSync, type OpenSync, type SyncConfig } from './session.ts';
export type { Row, Rows, TableName } from './tables.ts';
export type { Tx } from './tx.ts';

export type Unsubscribe = () => void;

export type Refused = readonly { table: TableName; row: Readonly<Record<string, unknown>> & { id: Id } }[];

export interface SyncState {
  account: 'in' | 'out' | 'signInAgain';
  wrongPerson: boolean; // true: only the server's owner can correct "I am …"
  unsent: number;
  rejected: number;
  lastSync: string | null;
  notices: { code: string; since: string }[];
  planConflicts: { weekStart: DateStr; planIds: Id[] }[];
  overruled: Id[];
  server:
    | 'ok'
    | 'syncing'
    | 'offline'
    | 'unreachable'
    | 'full'
    /** This phone's own storage takes nothing more. */
    | 'storageFull'
    | 'upgrade'
    | 'reset'
    | 'restored'
    | 'wipeUnknown'
    | 'noHousehold';
}

export type SignInReply =
  'ok' | 'wrong' | 'confirmPhone' | 'otherPhone' | { waitSeconds: number } | 'offline';
/** `unsent`: signing out would lose entries. `tooShort`: a new password under 12 characters. */
export type Reply = 'ok' | 'wrong' | 'unsent' | 'tooShort' | { waitSeconds: number } | 'offline';
export type UndoReply = { ok: true } | { ok: false; reason: 'changedSince' | 'unknown' };

export interface Sync {
  state(): SyncState;
  onState(cb: (state: SyncState) => void): Unsubscribe;
  snapshot(): SyncData;
  /** Rows the server did not take; each waits until it is changed, and its refusal with it. */
  refused(): Refused;
  subscribe(cb: () => void): Unsubscribe;
  /** Tables that changed on the other phone or the server. */
  onSynced(cb: (tables: ReadonlySet<TableName>) => void): Unsubscribe;
  /** Stored on this phone, all or nothing, one undo step. */
  edit(opId: Id, fn: (tx: Tx) => void, o?: { silent?: true }): Promise<void>;
  /** `then`: in the same edit, after what is put back; not run where nothing is. */
  undo(opId: Id, then?: (tx: Tx) => void): Promise<UndoReply>;
  signIn(name: string, password: string, confirm?: true): Promise<SignInReply>;
  changePassword(current: string, next: string): Promise<Reply>;
  /** Rejects with `NotErased` where the entries could not be erased; it stays signed in. */
  signOut(o: { discardUnsent: boolean }): Promise<Reply>;
  /** False: taken. Rejects where the server is not reached, as `setShare` does. */
  claimPerson(id: Id): Promise<boolean>;
  setShare(on: boolean): Promise<boolean>;
  keepWeightHere(on: boolean): Promise<void>;
  /** Asks again now, also beside a request without an answer. Settles when that try has ended. */
  retry(): Promise<void>;
  exportAll(): Promise<File>;
  exportOwn(): Promise<File>;
  deleteAll(password: string): Promise<Reply>;
  /** Answers `wipeUnknown`. */
  settleWipe(password: string, keep: 'deleted' | 'old'): Promise<Reply>;
  /** Sends unsent changes first. */
  lookupBarcode(code: string): Promise<LookupReply | { status: 'offline' }>;
}

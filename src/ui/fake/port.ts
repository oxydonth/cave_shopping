// A port on WP5's `openMemorySync`: what the store refuses, this port refuses. The
// list is not derived again: that is `deriveList`, step 2d.
import type { DateStr, Id } from '../../domain/types.ts';
import { openMemorySync, type MemorySync, type TableName, type Tx } from '../../sync/index.ts';
import { applyChange } from '../changes.ts';
import { stockItems } from '../model/inventory.ts';
import { allocate } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { newId, type AppPort, type Change, type Snapshot, type SyncState } from '../port.ts';
import { ingredients, recipes } from './data.ts';
import { closestProblems, rowsOf, setupOf, type FakeReplies, type Scenario } from './scenarios.ts';
import { makeWeek } from './week.ts';

export interface FakePort extends AppPort {
  /** Every change dispatched on this phone, in order. */
  readonly changes: Change[];
  readonly replies: FakeReplies;
  /** The other phone: no undo step, and `onSynced` fires with the tables. */
  remote(change: Exclude<Change, { kind: 'undo' }>): Promise<void>;
  /** For states no change leads to. */
  set(patch: { sync?: Partial<SyncState>; problems?: Snapshot['problems'] }): void;
}

/** A Wednesday, so that there are days before and after. */
export const FAKE_TODAY: DateStr = '2027-01-06';

/** The tables a change wrote, as `onSynced` names them. */
function watch(sync: MemorySync, tables: Set<TableName>): MemorySync {
  const spy = (tx: Tx): Tx => ({
    put: (table, id, patch) => (tables.add(table), tx.put(table, id, patch)),
    remove: (table, id) => (tables.add(table), tx.remove(table, id)),
    auto: (fn) => tx.auto((inner) => fn(spy(inner))),
    saveWeek: (plan, chains) => {
      for (const t of ['week_plans', 'batches', 'meals', 'guest_meals'] as const) tables.add(t);
      tx.saveWeek(plan, chains);
    },
    choosePlan: (id) => (tables.add('week_plans'), tx.choosePlan(id)),
    finishShopping: (items, on, writes) => {
      tables.add('list_items');
      for (const w of writes) tables.add(w.table as TableName);
      tx.finishShopping(items, on, writes);
    },
    cookBatch: (id, logs, writes) => {
      tables.add('batches').add('cook_logs');
      for (const w of writes) tables.add(w.table as TableName);
      tx.cookBatch(id, logs, writes);
    },
    undoMoves: (writes) => tx.undoMoves(writes),
  });
  return { ...sync, edit: (opId, fn) => sync.edit(opId, (tx) => fn(spy(tx)), { silent: true }) };
}

export function createFakePort(
  scenario: Scenario = 'week',
  { today = FAKE_TODAY }: { today?: DateStr } = {},
): FakePort {
  const setup = setupOf(scenario, today);
  let ticks = 0;
  const sync = openMemorySync({
    me: setup.me,
    signedIn: setup.signedIn,
    rows: rowsOf(setup, today),
    now: () => Date.parse(`${today}T12:00:00Z`) + ticks++,
  });
  let override = setup.sync;
  let problems = setup.problems;
  let snapshot: Snapshot | null = null;
  const listeners = new Set<() => void>();
  const synced = new Set<(tables: ReadonlySet<string>) => void>();
  const changes: Change[] = [];
  const replies: FakeReplies = { signIn: 'ok', claimPerson: true, closest: false };

  const changed = () => {
    snapshot = null;
    for (const listener of listeners) listener();
  };
  sync.subscribe(changed);
  sync.onState(changed);

  const derive = (): Snapshot => {
    const data = sync.snapshot();
    const stock = stockItems(data.lots, data.moves, ingredients, today);
    const plan = planAt(data, today) ?? data.plans[0];
    return {
      ...data,
      planningPeople: data.people.map((p) => ({ ...p, planningOnly: true })),
      recipes,
      ingredients,
      problems,
      stock,
      allocation: plan
        ? allocate(plan, stock, recipes, ingredients, today)
        : { uses: [], free: stock, needs: [], later: [] },
      sync: { ...sync.state(), ...override },
    };
  };

  return {
    changes,
    replies,
    getSnapshot: () => (snapshot ??= derive()),
    subscribe: (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    onSynced: (cb) => {
      synced.add(cb);
      return () => void synced.delete(cb);
    },
    async dispatch(change) {
      changes.push(change);
      await applyChange(sync, change, today);
    },
    async remote(change) {
      const tables = new Set<TableName>();
      await applyChange(watch(sync, tables), change, today);
      for (const listener of synced) listener(tables);
    },
    set(patch) {
      override = { ...override, ...patch.sync };
      problems = patch.problems ?? problems;
      changed();
    },
    async build(input, signal) {
      signal.throwIfAborted();
      const plan = makeWeek(input.id || newId(), input.weekStart, input.shoppingDay, input);
      if (!replies.closest) return { plan };
      const found = closestProblems(input.weekStart);
      return { impossible: [found[0]!], proven: false, closest: plan, problems: found };
    },
    async signIn(name, password, confirm) {
      if (replies.signIn !== 'ok' && !(confirm && replies.signIn === 'confirmPhone')) return replies.signIn;
      const reply = await sync.signIn(name, password, confirm);
      if (reply === 'ok') override = { ...override, account: 'in' };
      changed();
      return reply;
    },
    async claimPerson(id: Id) {
      return replies.claimPerson && sync.claimPerson(id);
    },
    changePassword: (current, next) => sync.changePassword(current, next),
    async signOut(o) {
      const reply = await sync.signOut(o);
      delete override.account;
      changed();
      return reply;
    },
    setShare: (on) => sync.setShare(on),
    keepWeightHere: (on) => sync.keepWeightHere(on),
    exportAll: () => sync.exportAll(),
    exportOwn: () => sync.exportOwn(),
    deleteAll: (password) => sync.deleteAll(password),
    settleWipe: (password, keep) => sync.settleWipe(password, keep),
    lookupBarcode: (code) => sync.lookupBarcode(code),
  };
}

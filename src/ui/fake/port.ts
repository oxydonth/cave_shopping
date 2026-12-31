// The real port on WP5's `openMemorySync` with invented data: what the store refuses, this
// port refuses. Beside it stand the states of the scenarios and what the tests ask for.
import type { DateStr, Id } from '../../domain/types.ts';
import { type MemorySync, type TableName, type Tx } from '../../sync/index.ts';
import { applyChange } from '../changes.ts';
import { newId, type AppPort, type Change, type Snapshot, type SyncState } from '../port.ts';
import { createRealPort } from '../real/port.ts';
import * as invented from './data.ts';
import * as real from './real.ts';
import type { FakeSetup } from './scenarios.ts';
import {
  closestProblems,
  openStore,
  setupOf,
  withSwaps,
  type FakeReplies,
  type Scenario,
} from './scenarios.ts';
import { makeWeek } from './week.ts';

export interface FakePort extends AppPort {
  /** The store behind it, so that a test can play the server. */
  readonly store: MemorySync;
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
  const catalogue = scenario === 'real' ? real : invented;
  let ticks = 0;
  const sync = openStore(setup, today, () => Date.parse(`${today}T12:00:00Z`) + ticks++);
  let override = setup.sync;
  let problems = setup.problems;
  const changes: Change[] = [];
  const replies: FakeReplies = {
    signIn: 'ok',
    claimPerson: true,
    closest: false,
    changePassword: 'ok',
    signOut: 'ok',
    deleteAll: 'ok',
    settleWipe: 'ok',
  };
  // What the store has no columns for yet, one layer per change, so that undo takes it back.
  type Layer = { opId: Id; swaps?: FakeSetup['swaps']; lactoseFree?: FakeSetup['lactoseFree'] };
  let layers: Layer[] = [{ opId: '', swaps: setup.swaps, lactoseFree: setup.lactoseFree }];
  const remember = (change: Change) => {
    if (change.kind === 'undo') layers = layers.filter((l) => l.opId !== change.of);
    else if (change.kind === 'cookBatch' && change.swaps)
      layers.push({ opId: change.opId, swaps: change.swaps });
    else if (change.kind === 'savePerson' && change.patch.lactoseFree)
      layers.push({ opId: change.opId, lactoseFree: { [change.id]: change.patch.lactoseFree } });
    else return;
    port.invalidate();
  };

  /** The scenario's states laid over what the port calculates. */
  const finish = (snapshot: Snapshot): Snapshot => {
    const swaps = Object.assign({}, ...layers.map((l) => l.swaps)) as FakeSetup['swaps'];
    const free = Object.assign({}, ...layers.map((l) => l.lactoseFree)) as FakeSetup['lactoseFree'];
    const people = snapshot.people.map((p) => (free[p.id] ? { ...p, lactoseFree: free[p.id]! } : p));
    return {
      ...snapshot,
      people,
      planningPeople: people.map((p) => ({ ...p, planningOnly: true })),
      plans: snapshot.plans.map((p) => withSwaps(p, swaps)),
      householdItems: snapshot.householdItems.map((i) =>
        setup.madeOf[i.id] ? { ...i, madeOf: setup.madeOf[i.id]! } : i,
      ),
      ask: setup.ask.filter(
        (a) => !snapshot.plans.some((p) => p.batches.some((b) => b.id === a.batchId && b.cooked)),
      ),
      problems,
      sync: { ...snapshot.sync, ...override },
    };
  };

  const port = createRealPort(sync, {
    today: () => today,
    catalogue,
    stored: remember,
    finish,
    refuse: () => null,
    async build(input, signal) {
      signal.throwIfAborted();
      if (scenario === 'real') return real.build(input, signal);
      const plan = makeWeek(input.id || newId(), input.weekStart, input.shoppingDay, input);
      if (!replies.closest) return { plan };
      const found = closestProblems(input.weekStart);
      return { impossible: [found[0]!], proven: false, closest: plan, problems: found };
    },
  });
  // The memory store's state never changes by itself; `set` and signing in do.
  const changed = port.invalidate;

  return {
    ...port,
    store: sync,
    changes,
    replies,
    async dispatch(change) {
      changes.push(change);
      await port.dispatch(change);
    },
    async remote(change) {
      const tables = new Set<TableName>();
      await applyChange(watch(sync, tables), change, today);
      remember(change);
      await port.synced(tables);
    },
    set(patch) {
      override = { ...override, ...patch.sync };
      problems = patch.problems ?? problems;
      changed();
    },
    async signIn(name, password, confirm) {
      if (replies.signIn !== 'ok' && !(confirm && replies.signIn === 'confirmPhone')) return replies.signIn;
      const reply = await port.signIn(name, password, confirm);
      // The first full sync has come when `lastSync` is there.
      if (reply === 'ok') {
        const lastSync = override.lastSync ?? `${today}T12:00:00Z`;
        override = { ...override, account: 'in', lastSync };
      }
      changed();
      return reply;
    },
    async claimPerson(id: Id) {
      return replies.claimPerson && port.claimPerson(id);
    },
    async changePassword(current, next) {
      return replies.changePassword === 'ok' ? port.changePassword(current, next) : replies.changePassword;
    },
    async signOut(o) {
      const { unsent } = port.getSnapshot().sync;
      const answer = replies.signOut === 'ok' && unsent > 0 ? 'unsent' : replies.signOut;
      if (answer !== 'ok' && !(answer === 'unsent' && o.discardUnsent)) return answer;
      const reply = await port.signOut(o);
      delete override.account;
      changed();
      return reply;
    },
    async deleteAll(password) {
      return replies.deleteAll === 'ok' ? port.deleteAll(password) : replies.deleteAll;
    },
    async settleWipe(password, keep) {
      return replies.settleWipe === 'ok' ? port.settleWipe(password, keep) : replies.settleWipe;
    },
  };
}

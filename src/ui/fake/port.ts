// A port in memory. Changes are applied simply; nothing is synced or derived but
// `planningPeople` and `allocation`. The list is not derived again: that is
// `deriveList`, step 2d.
import type { DateStr, ListItem, Write } from '../../domain/types.ts';
import { allocate } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { newId, UndoRefused, type AppPort, type Change, type Snapshot, type SyncData } from '../port.ts';
import { ingredients, recipes } from './data.ts';
import { closestProblems, stateOf, type FakeReplies, type FakeState, type Scenario } from './scenarios.ts';
import { makeWeek } from './week.ts';

export interface FakePort extends AppPort {
  /** Every change dispatched on this phone, in order. */
  readonly changes: Change[];
  readonly replies: FakeReplies;
  /** The other phone: no undo step, `onSynced` fires with the changed fields. */
  remote(change: Change): void;
  /** For states no change leads to, such as the connection. */
  set(patch: (state: FakeState) => Partial<FakeState>): void;
}

/** A Wednesday, so that there are days before and after. */
export const FAKE_TODAY: DateStr = '2027-01-06';

/** Snapshot field of each table that `rows` may write. */
const FIELDS: Record<string, keyof SyncData> = {
  chains: 'shops',
  pots: 'pots',
  list_items: 'list',
  household_items: 'householdItems',
  offers: 'offers',
  manual_offers: 'offers',
  receipts: 'receipts',
  price_points: 'pricePoints',
  ratings: 'ratings',
  weight_entries: 'weight',
  trial_entries: 'trialEntries',
};

const upsert = <T>(
  rows: T[],
  key: (row: T) => unknown,
  id: unknown,
  patch: Partial<T>,
  blank: Partial<T>,
): T[] =>
  rows.some((r) => key(r) === id)
    ? rows.map((r) => (key(r) === id ? { ...r, ...patch } : r))
    : [...rows, { ...blank, ...patch } as T];

function putRow(data: SyncData, { table, id, patch }: Write): SyncData {
  const field = FIELDS[table];
  if (!field) throw new Error(`The fake port cannot write "${table}"; add it to FIELDS`);
  const rows = data[field] as { id?: string; chain?: string }[];
  const key = field === 'shops' ? 'chain' : 'id';
  const next = patch['deleted']
    ? rows.filter((r) => r[key] !== id)
    : upsert(rows, (r) => r[key], id, patch, { [key]: id });
  return { ...data, [field]: next };
}

function savePlan(s: FakeState, plan: SyncData['plans'][number], chains: string[], at: string): FakeState {
  const plans = upsert(s.data.plans, (p) => p.id, plan.id, plan, plan);
  const planInfo = new Map(s.data.planInfo).set(plan.id, { chains, chosen: true, chosenAt: at });
  return { ...s, data: { ...s.data, plans, planInfo } };
}

function mapList(s: FakeState, fn: (item: ListItem) => ListItem): FakeState {
  return { ...s, data: { ...s.data, list: s.data.list.map(fn) } };
}

function apply(s: FakeState, change: Change, today: DateStr): FakeState {
  const data = (patch: Partial<SyncData>): FakeState => ({ ...s, data: { ...s.data, ...patch } });
  const person = (id: string, fn: (p: SyncData['people'][number]) => SyncData['people'][number]) =>
    data({ people: s.data.people.map((p) => (p.id === id ? fn(p) : p)) });
  const now = `${today}T12:00:00Z`;

  switch (change.kind) {
    case 'savePerson':
      return data({ people: upsert(s.data.people, (p) => p.id, change.id, change.patch, { id: change.id }) });
    case 'saveProfile':
      return data({
        profiles: upsert(s.data.profiles, (p) => p.personId, change.id, change.patch, {
          personId: change.id,
        }),
      });
    case 'savePot':
      return data({ pots: upsert(s.data.pots, (p) => p.id, change.id, change.patch, { id: change.id }) });
    case 'saveSettings':
      return data({ settings: { ...s.data.settings, ...change.patch } });
    case 'deletePot':
      return data({ pots: s.data.pots.filter((p) => p.id !== change.id) });
    case 'savePlan': {
      const next = savePlan(s, change.plan, change.chains, now);
      return { ...next, data: (change.puts ?? []).reduce(putRow, next.data) };
    }
    case 'choosePlan': {
      const chosen = s.data.plans.find((p) => p.id === change.planId)!;
      const next = data({
        plans: s.data.plans.filter((p) => p.weekStart !== chosen.weekStart || p.id === chosen.id),
      });
      const planConflicts = s.sync.planConflicts.filter((c) => c.weekStart !== chosen.weekStart);
      return { ...next, sync: { ...s.sync, planConflicts } };
    }
    case 'setAvoid': {
      const gone = new Set(change.clear.map((what) => JSON.stringify(what)));
      return person(change.personId, (p) => ({
        ...p,
        avoids: [...p.avoids.filter((a) => !gone.has(JSON.stringify(a.what))), ...change.set],
        excludedLabels: change.label ? [...new Set([...p.excludedLabels, change.label])] : p.excludedLabels,
      }));
    }
    case 'setLabel':
      return person(change.personId, (p) => ({
        ...p,
        excludedLabels: change.on
          ? [...new Set([...p.excludedLabels, change.label])]
          : p.excludedLabels.filter((l) => l !== change.label),
      }));
    case 'checkItem':
      return mapList(s, (i) =>
        i.id === change.itemId ? { ...i, checked: change.packs !== null, checkedPacks: change.packs } : i,
      );
    case 'saveItems':
      return data({ list: [...s.data.list.filter((i) => !change.remove.includes(i.id)), ...change.add] });
    case 'finishShopping': {
      const chains = new Map(change.items.map((i) => [i.id, i.chain]));
      const trips = s.data.list.map((i) => i.finished?.trip ?? 0);
      const trip = Math.max(0, ...trips) + 1;
      const next = mapList(s, (i) =>
        chains.has(i.id) ? { ...i, chain: chains.get(i.id)!, finished: { trip, on: change.on } } : i,
      );
      const bought = change.actions.flatMap((a, n) =>
        a.do === 'enter'
          ? [
              {
                id: `lot-${a.ref ?? change.opId}-${n}`,
                ingredientId: a.ingredientId,
                grams: a.grams,
                opened: a.opened,
                useBy: a.useBy ?? null,
                place: a.place,
                level: 'exact' as const,
              },
            ]
          : [],
      );
      return { ...next, stock: [...s.stock, ...bought] };
    }
    case 'cookBatch': {
      // Once only, even from two phones.
      const done = new Set(
        s.data.plans
          .flatMap((p) => p.batches)
          .filter((b) => b.cooked)
          .map((b) => b.id),
      );
      const fresh = change.batches.filter((b) => !done.has(b.batchId));
      const used = new Map<string, number>();
      for (const use of fresh.flatMap((b) => b.uses)) {
        used.set(use.lotId, (used.get(use.lotId) ?? 0) + use.grams);
      }
      const ids = new Set(fresh.map((b) => b.batchId));
      const skip = new Set(change.skip);
      const next = data({
        plans: s.data.plans.map((p) => ({
          ...p,
          batches: p.batches.map((b) => (ids.has(b.id) ? { ...b, cooked: true } : b)),
          meals: p.meals.map((m) =>
            skip.has(`${m.personId}|${m.date}|${m.slot}`)
              ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'skipped' as const }
              : m,
          ),
        })),
        cookLogs: [...s.data.cookLogs, ...change.logs.filter((l) => ids.has(l.batchId))],
      });
      const stock = s.stock
        .map((lot) => ({ ...lot, grams: lot.grams - (used.get(lot.id) ?? 0) }))
        .filter((lot) => lot.grams > 0);
      return { ...next, stock };
    }
    case 'rows': {
      const next = change.plan
        ? savePlan(s, change.plan, s.data.planInfo.get(change.plan.id)?.chains ?? [], now)
        : s;
      return { ...next, data: change.puts.reduce(putRow, next.data) };
    }
    case 'undo':
      throw new Error('handled by dispatch');
  }
}

export function createFakePort(
  scenario: Scenario = 'week',
  { today = FAKE_TODAY }: { today?: DateStr } = {},
): FakePort {
  let state = stateOf(scenario, today);
  let snapshot: Snapshot | null = null;
  /** The last change of this phone that can still be taken back. */
  let last: { opId: string; before: FakeState } | null = null;
  const listeners = new Set<() => void>();
  const synced = new Set<(tables: ReadonlySet<string>) => void>();
  const changes: Change[] = [];
  const replies: FakeReplies = { signIn: 'ok', claimPerson: true, closest: false };

  const commit = (next: FakeState) => {
    state = next;
    snapshot = null;
    for (const listener of listeners) listener();
  };

  const derive = (): Snapshot => {
    const plan = planAt(state.data, today) ?? state.data.plans[0];
    const none = { uses: [], free: state.stock, needs: [], later: [] };
    return {
      ...state.data,
      planningPeople: state.data.people.map((p) => ({ ...p, planningOnly: true })),
      recipes,
      ingredients,
      problems: state.problems,
      stock: state.stock,
      allocation: plan ? allocate(plan, state.stock, recipes, ingredients, today) : none,
      sync: state.sync,
    };
  };

  const file = (name: string) => Promise.resolve(new File(['{}'], name, { type: 'application/json' }));
  const ok = () => Promise.resolve('ok' as const);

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
      if (change.kind === 'undo') {
        if (last?.opId !== change.of) throw new UndoRefused(last ? 'changedSince' : 'unknown');
        const { before } = last;
        last = null;
        commit({ ...before, sync: state.sync });
        return;
      }
      const before = state;
      const next = apply(state, change, today);
      // Silent rows have no undo and do not stand in the way of one.
      if (!(change.kind === 'rows' && change.silent)) last = { opId: change.opId, before };
      commit(next);
    },
    remote(change) {
      const before = state.data;
      last = null;
      commit(apply(state, change, today));
      const fields = Object.keys(state.data) as (keyof SyncData)[];
      const changed = new Set(fields.filter((f) => state.data[f] !== before[f]));
      for (const listener of synced) listener(changed);
    },
    set: (patch) => commit({ ...state, ...patch(state) }),
    async build(input, signal) {
      signal.throwIfAborted();
      const plan = makeWeek(input.id || newId(), input.weekStart, input.shoppingDay, input);
      if (!replies.closest) return { plan };
      const problems = closestProblems(input.weekStart);
      return { impossible: [problems[0]!], proven: false, closest: plan, problems };
    },
    signIn: () => Promise.resolve(replies.signIn),
    async claimPerson(id) {
      if (!replies.claimPerson) return false;
      commit({ ...state, data: { ...state.data, me: id } });
      return true;
    },
    changePassword: ok,
    signOut: async () => {
      commit({ ...state, sync: { ...state.sync, account: 'out' } });
      return 'ok';
    },
    setShare: () => Promise.resolve(true),
    async keepWeightHere(on) {
      commit({ ...state, data: { ...state.data, keepsWeight: on } });
    },
    exportAll: () => file('household.json'),
    exportOwn: () => file('own.json'),
    deleteAll: ok,
    settleWipe: ok,
    lookupBarcode: () => Promise.resolve({ status: 'offline' }),
  };
}

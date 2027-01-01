// The port of the app (WP-6, section 5): a snapshot of the local copy with the built-in foods
// and recipes, changes through `applyChange`, and after each change and sync what follows from
// it. It runs on any `Sync`; the fake port is this port over `openMemorySync`.
import { todayBerlin } from '../../app/today.ts';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import type { DateStr, WeekInput } from '../../domain/types.ts';
import type { Sync, TableName } from '../../sync/index.ts';
import { applyChange, storeSwaps, writeFollowing, type ShownPot } from '../changes.ts';
import type { BuildResult } from '../contract.ts';
import { currentPlans } from '../model/deriveList.ts';
import { stockItems } from '../model/inventory.ts';
import { allocate, deriveSwaps } from '../model/logic.ts';
import { planWeek } from '../planner/client.ts';
import type { AppPort, Change, PlanningPerson, Snapshot } from '../port.ts';
import { listInputs, portioned, potInputs, problemsOf, swapped, type Catalogue } from './afterChange.ts';

export interface PortOptions {
  today?: () => DateStr;
  /** WP12's `createCatalogue` joins the own foods and recipes to these. */
  catalogue?: Catalogue;
  build?: AppPort['build'];
  /** The last word on each new snapshot. */
  finish?: (snapshot: Snapshot) => Snapshot;
}

export interface Port extends AppPort {
  /** Something beside the store changed: the next snapshot is new. */
  invalidate(): void;
  /** The other phone's changes are in: derive what follows, then tell `onSynced`. */
  synced(tables: ReadonlySet<TableName>): Promise<void>;
  /** Derives the list again if the day has changed since it was last derived, or it never was. */
  renew(): Promise<void>;
}

/** In the app in the planner's worker; Node, where the component tests run, has none. */
export async function inWorker(input: WeekInput, signal: AbortSignal): Promise<BuildResult> {
  if (typeof Worker !== 'undefined') return planWeek(input, signal);
  return (await import('../../logic/build.ts')).buildWeek(input);
}

/** Calculates again only when one of the values it is made of is another one. */
function kept<A extends unknown[], R>(make: (...args: A) => R): (...args: A) => R {
  let last: A | null = null;
  let made: R;
  return (...args) => {
    if (!last || args.some((value, at) => value !== last![at])) {
      made = make(...args);
      last = args;
    }
    return made;
  };
}

export function createRealPort(sync: Sync, options: PortOptions = {}): Port {
  const { today = () => todayBerlin(), catalogue = { ingredients, recipes }, build = inWorker } = options;

  const planning = kept((people: Snapshot['people']) =>
    people.map((p): PlanningPerson => ({ ...p, planningOnly: true })),
  );
  const stockOf = kept((lots: Snapshot['lots'], moves: Snapshot['moves'], day: DateStr) =>
    stockItems(lots, moves, catalogue.ingredients, day),
  );
  const plansOf = kept(
    (
      plans: Snapshot['plans'],
      planInfo: Snapshot['planInfo'],
      settings: Snapshot['settings'],
      stock: Snapshot['stock'],
      people: PlanningPerson[],
      day: DateStr,
    ) => {
      const made = swapped({ plans, planInfo }, people, catalogue, day);
      const shown = portioned({ plans: made.plans, planInfo }, people, catalogue);
      const data = { plans: shown, planInfo, settings, stock };
      return { plans: shown, ask: made.ask, problems: problemsOf(data, people, catalogue, day) };
    },
  );
  /** For the newest week: that is what the next trip is for. */
  const allocationOf = kept(
    (plans: Snapshot['plans'], planInfo: Snapshot['planInfo'], stock: Snapshot['stock'], day: DateStr) => {
      const current = currentPlans({ plans, planInfo });
      const plan = current.at(-1);
      if (!plan) return { uses: [], free: stock, needs: [], later: [], unknown: [] };
      const open = current.slice(0, -1);
      return allocate(plan, stock, catalogue.recipes, catalogue.ingredients, day, { open });
    },
  );

  let snapshot: Snapshot | null = null;
  let madeFor: DateStr | null = null;
  let listOutOfDate = false;
  const listeners = new Set<() => void>();
  const afterSync = new Set<(tables: ReadonlySet<string>) => void>();

  const invalidate = () => {
    snapshot = null;
    for (const listener of listeners) listener();
  };

  const derive = (day: DateStr): Snapshot => {
    const data = sync.snapshot();
    const planningPeople = planning(data.people);
    const stock = stockOf(data.lots, data.moves, day);
    const { plans, ask, problems } = plansOf(
      data.plans,
      data.planInfo,
      data.settings,
      stock,
      planningPeople,
      day,
    );
    const made: Snapshot = {
      ...data,
      plans,
      ask,
      listOutOfDate,
      planningPeople,
      recipes: catalogue.recipes,
      ingredients: catalogue.ingredients,
      problems,
      stock,
      allocation: allocationOf(plans, data.planInfo, stock, day),
      sync: sync.state(),
    };
    return options.finish ? options.finish(made) : made;
  };

  const getSnapshot = () => {
    const day = today();
    if (!snapshot || madeFor !== day) snapshot = derive((madeFor = day));
    return snapshot;
  };

  /** What the swaps of the pots were last stored for. */
  let storedFor: string | null = null;
  /** What the list was last derived from, and on which day. */
  let derivedFrom: string | null = null;
  let derivedOn: DateStr | null = null;
  async function follow(fromSync: boolean): Promise<void> {
    const day = today();
    // First the pots: what is listed for them is stored with them.
    const pots = potInputs(sync.snapshot());
    const stored = pots === storedFor || (await storeSwaps(sync, getSnapshot));
    // Signed out nothing is written, so there is nothing that it was stored for.
    storedFor = stored && sync.state().account !== 'out' ? pots : null;
    const inputs = listInputs(getSnapshot(), day);
    if (fromSync && !listOutOfDate && stored && inputs === derivedFrom) return;
    const failed = !(await writeFollowing(sync, getSnapshot, day)) || !stored;
    derivedFrom = failed ? null : inputs;
    derivedOn = failed ? null : day;
    if (failed === listOutOfDate) return;
    listOutOfDate = failed;
    invalidate();
  }

  async function renew(): Promise<void> {
    if (today() === derivedOn) return;
    invalidate();
    await follow(false);
  }

  async function synced(tables: ReadonlySet<TableName>): Promise<void> {
    await follow(true);
    for (const listener of afterSync) listener(tables);
  }

  sync.subscribe(invalidate);
  sync.onSynced((tables) => void synced(tables).catch((error: unknown) => console.error(error)));
  // A first sync that brought nothing new still makes the list one of today.
  const startedAt = sync.state().lastSync;
  let caughtUp = false;
  sync.onState((state) => {
    invalidate();
    if (caughtUp || state.lastSync === startedAt || state.server !== 'ok') return;
    caughtUp = true;
    void follow(true).catch((error: unknown) => console.error(error));
  });

  return {
    invalidate,
    synced,
    renew,
    getSnapshot,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    onSynced: (cb) => {
      afterSync.add(cb);
      return () => void afterSync.delete(cb);
    },
    async dispatch(change) {
      await applyChange(sync, withProducts(change), today(), shownInstead(change));
      await follow(false);
    },
    build: (input, signal) => build(input, signal),
    signIn: (name, password, confirm) => sync.signIn(name, password, confirm),
    claimPerson: (id) => sync.claimPerson(id),
    changePassword: (current, next) => sync.changePassword(current, next),
    signOut: (o) => sync.signOut(o),
    setShare: (on) => sync.setShare(on),
    keepWeightHere: (on) => sync.keepWeightHere(on),
    exportAll: () => sync.exportAll(),
    exportOwn: () => sync.exportOwn(),
    deleteAll: (password) => sync.deleteAll(password),
    settleWipe: (password, keep) => sync.settleWipe(password, keep),
    lookupBarcode: (code) => sync.lookupBarcode(code),
  };

  /**
   * A week is saved with the products its later pots need, in the same step: one Undo takes
   * both back, and nothing of the week is written again afterwards.
   */
  function withProducts(change: Change): Change {
    if ((change.kind !== 'savePlan' && change.kind !== 'rows') || !change.plan) return change;
    const { planningPeople, recipes, ingredients } = getSnapshot();
    const { plan } = deriveSwaps(change.plan, planningPeople, recipes, ingredients, today());
    return { ...change, plan };
  }

  /**
   * The pots cooked now that are shown in other amounts than stored: what was cooked is what was
   * shown, so it is stored in the same step.
   */
  function shownInstead(change: Change): ShownPot[] {
    if (change.kind !== 'cookBatch') return [];
    const cooked = new Set(change.batches.map((b) => b.batchId));
    const stored = new Set(sync.snapshot().plans.flatMap((plan) => plan.batches));
    return getSnapshot().plans.flatMap(({ id: planId, batches, meals }) =>
      batches
        .filter((batch) => cooked.has(batch.id) && !stored.has(batch))
        .map((batch) => ({ planId, batch, meals: meals.filter((m) => m.batchId === batch.id) })),
    );
  }
}

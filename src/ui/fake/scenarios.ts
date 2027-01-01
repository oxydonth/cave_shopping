// One state per scenario; `?scenario=<name>` picks one in the e2e build.
import type {
  Batch,
  DateStr,
  HouseholdItem,
  Id,
  ListItem,
  Person,
  Problem,
  StockItem,
  WeekPlan,
} from '../../domain/types.ts';
import { openMemorySync, rowId, type MemorySync, type SampleRow } from '../../sync/index.ts';
import type { Reply, Swaps, SyncState } from '../contract.ts';
import { addDays, eatersOf, swapsPrint, weekStartOf } from '../model/logic.ts';
import { recipes } from './data.ts';
import { householdRows, listRows, lotRows, peopleRows, planRows } from './rows.ts';
import { cookBefore, makeList, makeStock, makeWeek } from './week.ts';

export interface FakeSetup {
  me: Id | null;
  signedIn: boolean;
  people: 'none' | 'named' | 'set';
  household: boolean;
  plans: WeekPlan[];
  chains: string[]; // shops of the list rows
  stock: StockItem[];
  /** What the connection adds to the state of the memory store. */
  sync: Partial<SyncState>;
  problems: Record<Id, Problem[]>;
  /** Who takes lactose-free, and what went into kept portions (docs/plans/lactose-free.md). */
  lactoseFree: Record<Id, NonNullable<Person['lactoseFree']>>;
  madeOf: Record<Id, NonNullable<HouseholdItem['madeOf']>>;
}

export const NOTICE_CODES = [
  'backupCloudOld',
  'backupStickOld',
  'restoreTestOld',
  'dataShrunk',
  'spaceLow',
  'updateOld',
  'certificateOld',
  'statusOld',
] as const;

/** An ordinary day: a plan for this week, past days cooked, a list and some stock. */
function week(today: DateStr): FakeSetup {
  const weekStart = weekStartOf(today, 6);
  return {
    me: 'person-a',
    signedIn: true,
    people: 'set',
    household: true,
    plans: [cookBefore(makeWeek('plan-1', weekStart, addDays(weekStart, -1)), today)],
    chains: [],
    stock: makeStock(today),
    sync: { lastSync: `${today}T12:10:00Z` },
    problems: {},
    lactoseFree: {},
    madeOf: {},
  };
}

type Change = (setup: FakeSetup, today: DateStr) => void;

const server =
  (value: SyncState['server'], unsent = 3): Change =>
  (s) => {
    Object.assign(s.sync, { server: value, unsent });
  };

const sync =
  (patch: (today: DateStr, s: FakeSetup) => Partial<SyncState>): Change =>
  (s, today) => {
    Object.assign(s.sync, patch(today, s));
  };

const noPlan: Change = (s) => {
  s.plans = [];
};

const SCENARIOS = {
  week: () => {},
  noPlan,
  /** Signed out; after signing in only the two names are there. */
  firstStart: (s) => {
    Object.assign(s, { me: null, signedIn: false, people: 'named', household: false, plans: [], stock: [] });
    s.sync.lastSync = null;
  },
  /** The same before anybody has typed the two names. */
  newHousehold: (s) => {
    Object.assign(s, { me: null, signedIn: false, people: 'none', household: false, plans: [], stock: [] });
    s.sync.lastSync = null;
  },
  /** Signed in, and the first load is under way: who this is has come, the weeks have not. */
  arriving: (s) => {
    s.plans = [];
    Object.assign(s.sync, { server: 'syncing', lastSync: null });
  },
  arrivingFull: (s) => {
    s.plans = [];
    Object.assign(s.sync, { server: 'storageFull', lastSync: null });
  },
  /** Signed in, people there, "I am…" still open. */
  secondPhone: (s) => {
    s.me = null;
  },
  /** Past dishes of the week are not marked. */
  yesterday: (s) => {
    s.plans = s.plans.map((p) => ({ ...p, batches: p.batches.map((b) => ({ ...b, cooked: false })) }));
  },
  shoppingDay: (s, today) => {
    s.plans = s.plans.map((p) => ({ ...p, shoppingDay: today }));
  },
  twoShops: (s) => {
    s.chains = ['aldi', 'kaufland'];
  },
  twoPlans: (s) => {
    const first = s.plans[0]!;
    s.plans.push(makeWeek('plan-2', first.weekStart, first.shoppingDay, { seed: 1 }));
  },
  /** Two meals point to a dish that is gone. */
  brokenPlan: (s, today) => {
    const plan = s.plans[0]!;
    const gone = plan.meals.find((m) => m.date === today && m.slot === 'dinner')!.batchId;
    s.plans = [{ ...plan, batches: plan.batches.filter((b) => b.id !== gone) }];
    s.problems = { [plan.id]: [{ code: 'missingMeal', severity: 'error', date: today, slot: 'dinner' }] };
  },
  offline: server('offline'),
  unreachable: server('unreachable'),
  syncing: server('syncing', 0),
  restored: server('restored'),
  full: server('full'),
  storageFull: server('storageFull', 0),
  upgrade: server('upgrade'),
  /** A newer app has used the store: this one shows nothing of it, as if signed out. */
  upgradeSignedOut: (s) => {
    Object.assign(s, { me: null, signedIn: false, people: 'none', household: false, plans: [], stock: [] });
    Object.assign(s.sync, { server: 'upgrade', lastSync: null });
  },
  reset: server('reset'),
  wipeUnknown: server('wipeUnknown'),
  noHousehold: server('noHousehold'),
  signInAgain: sync(() => ({ account: 'signInAgain' })),
  wrongPerson: sync(() => ({ wrongPerson: true })),
  rejected: sync(() => ({ rejected: 1 })),
  overruled: sync((_, s) => ({ overruled: [s.plans[0]!.batches[0]!.id] })),
  /** Several states at once: the label names one, the page explains all. */
  manyStates: (s, today) => {
    SCENARIOS.twoPlans(s);
    SCENARIOS.overruled(s, today);
    Object.assign(s.sync, { server: 'unreachable', unsent: 3, rejected: 2, wrongPerson: true });
    s.sync.notices = [{ code: 'backupStickOld', since: `${addDays(today, -4)}T03:00:00Z` }];
  },
  /** The next dinner is a dish this phone does not know. */
  unknownDish: (s, today) => {
    const plan = s.plans[0]!;
    const next = plan.batches.find((b) => b.cookDate > today && b.id.endsWith('dinner'))!;
    const batches = plan.batches.map((b) => (b === next ? { ...b, recipeId: 'from-a-newer-app' } : b));
    s.plans = [{ ...plan, batches }];
  },
  /** The built-in recipes: "Build a week" gives a real one (`real.ts`). */
  real: (s) => {
    s.plans = [];
    s.stock = [];
  },
  /** The week after is planned too: `takenOverGrams`, `later`, `refill` and `freeze`. */
  nextWeek: (s) => {
    const first = s.plans[0]!;
    const weekStart = addDays(first.weekStart, 7);
    const shoppingDay = addDays(weekStart, -1);
    s.plans.push(makeWeek('plan-next', weekStart, shoppingDay, { seed: 2 }));
  },
  /** One person takes lactose-free: swapped pots, one to ask about, a kept portion. */
  lactoseFree: (s, today) => {
    const swaps: Swaps = { yoghurt: 'yoghurt-lactose-free' };
    const plan = s.plans[0]!;
    const uses = (batch: Batch) =>
      recipes.get(batch.recipeId)!.items.some((i) => i.ingredientId === 'yoghurt');
    const withYoghurt = plan.batches.filter(uses);
    s.lactoseFree = { 'person-b': { fine: ['ripened'] } };
    // The later pots are stored as the app shows them; one due by today keeps what it had, and the app asks.
    for (const batch of withYoghurt) if (batch.cookDate > today) batch.swaps = swaps;
    s.madeOf = { 'kept-1': { recipeId: withYoghurt[0]!.recipeId, swaps } };
  },
  /** The same, with nothing ticked: the cheese is one to check the pack of. */
  checkPack: (s, today) => {
    SCENARIOS.lactoseFree(s, today);
    s.lactoseFree = { 'person-b': { fine: [] } };
  },
  notices: sync((today) => ({
    notices: NOTICE_CODES.map((code) => ({ code, since: `${addDays(today, -4)}T03:00:00Z` })),
  })),
} satisfies Record<string, Change>;

export type Scenario = keyof typeof SCENARIOS;
export const SCENARIO_NAMES = Object.keys(SCENARIOS) as Scenario[];
export const isScenario = (name: string): name is Scenario => Object.hasOwn(SCENARIOS, name);

export function setupOf(scenario: Scenario, today: DateStr): FakeSetup {
  const setup = week(today);
  SCENARIOS[scenario](setup, today);
  return setup;
}

/** The list the app has calculated for these plans. */
export function plannedList(s: FakeSetup, today: DateStr): ListItem[] {
  const [first] = s.plans;
  if (!first) return [];
  const items = [
    ...makeList(first, s.stock, today, s.chains),
    // A later week has its own rows; a second plan of the same week has none.
    ...s.plans
      .filter((p) => p.weekStart !== first.weekStart)
      .flatMap((p) => makeList(p, s.stock, today, s.chains, [first])),
  ];
  // The id the app gives a calculated row, so that each plan has its own.
  return items.map((item) => {
    const { weekPlanId: planId, list, ingredientId, part } = item;
    return { ...item, id: rowId('list_items', { planId, source: 'plan', list, ingredientId, part }) };
  });
}

/**
 * The store of a scenario. The planned rows are written by the app itself, as
 * `writeList` does: a row seeded as a person's would never follow the plan.
 */
export function openStore(s: FakeSetup, today: DateStr, now?: () => number): MemorySync {
  const sync = openMemorySync({
    me: s.me,
    signedIn: s.signedIn,
    rows: rowsOf(s, today),
    ...(now && { now }),
  });
  // Weeks that the app saved: each pot says what its products were worked out from.
  const { plans, people } = sync.snapshot();
  const pots = plans.flatMap((plan) => plan.batches.map((batch) => ({ plan, batch })));
  if (pots.length) {
    void sync.edit(
      'seed-pots',
      (tx) =>
        pots.forEach(({ plan, batch }) => {
          const swapsFor = swapsPrint(batch.recipeId, eatersOf(batch, plan.meals, people));
          tx.follow('batches', batch.id, { swapsFor });
        }),
      { silent: true },
    );
  }
  const rows = listRows(plannedList(s, today));
  // The memory store writes before the promise is returned.
  if (rows.length) {
    void sync.edit(
      'seed',
      (tx) => tx.auto((auto) => rows.forEach((r) => auto.put('list_items', r.id!, r.patch))),
      {
        silent: true,
      },
    );
  }
  return sync;
}

export function rowsOf(s: FakeSetup, today: DateStr): SampleRow[] {
  return [
    ...(s.people === 'none' ? [] : peopleRows(s.people === 'set', s.lactoseFree)),
    ...(s.household ? householdRows() : []),
    ...s.plans.flatMap((plan) => planRows(plan)),
    ...Object.entries(s.madeOf).map(([id, madeOf]): SampleRow => ({
      table: 'household_items',
      id,
      patch: { text: 'Kept portion', place: 'fridge', level: 'exact', grams: 350, madeOf },
    })),
    ...lotRows(s.stock, today),
  ];
}

/** The preview of a week with no perfect answer. */
export const closestProblems = (weekStart: DateStr): Problem[] => [
  { code: 'missingMeal', severity: 'error', date: addDays(weekStart, 4), slot: 'lunch' },
  { code: 'buyOnDay', severity: 'warning', date: addDays(weekStart, 4), ingredientId: 'parsley' },
  {
    code: 'overTime',
    severity: 'warning',
    date: addDays(weekStart, 5),
    recipeId: 'ash',
    actual: 90,
    limit: 30,
  },
];

export type FakeReplies = {
  signIn: 'ok' | 'wrong' | 'confirmPhone' | 'otherPhone' | { waitSeconds: number } | 'offline';
  claimPerson: boolean;
  /** Other than 'ok': that answer, and nothing happens. */
  changePassword: Reply;
  /** 'unsent' is overruled by `discardUnsent`. */
  signOut: Reply;
  deleteAll: Reply;
  settleWipe: Reply;
  /** `build` answers with the closest week and its problems. */
  closest: boolean;
};

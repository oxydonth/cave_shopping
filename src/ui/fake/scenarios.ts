// One state per scenario; `?scenario=<name>` picks one in the e2e build.
import type { DateStr, Id, Problem, StockItem, WeekPlan } from '../../domain/types.ts';
import type { SampleRow } from '../../sync/index.ts';
import type { SyncState } from '../contract.ts';
import { addDays, weekStartOf } from '../model/logic.ts';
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
  upgrade: server('upgrade'),
  reset: server('reset'),
  wipeUnknown: server('wipeUnknown'),
  noHousehold: server('noHousehold'),
  signInAgain: sync(() => ({ account: 'signInAgain' })),
  wrongPerson: sync(() => ({ wrongPerson: true })),
  rejected: sync(() => ({ rejected: 1 })),
  overruled: sync((_, s) => ({ overruled: [s.plans[0]!.batches[0]!.id] })),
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

export function rowsOf(s: FakeSetup, today: DateStr): SampleRow[] {
  const [first] = s.plans;
  return [
    ...(s.people === 'none' ? [] : peopleRows(s.people === 'set')),
    ...(s.household ? householdRows() : []),
    ...s.plans.flatMap((plan) => planRows(plan)),
    ...(first ? listRows(makeList(first, s.stock, today, s.chains)) : []),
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
  /** `build` answers with the closest week and its problems. */
  closest: boolean;
};

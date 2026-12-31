// One state per scenario; `?scenario=<name>` picks one in the e2e build.
import type { DateStr, Id, Problem, StockItem } from '../../domain/types.ts';
import { AISLES } from '../../data/ingredients/index.ts';
import type { SignInReply, SyncData, SyncState } from '../contract.ts';
import { addDays, weekStartOf } from '../model/logic.ts';
import { people, pots, profiles, settings, shops } from './data.ts';
import { cookBefore, makeList, makeStock, makeWeek } from './week.ts';

export interface FakeState {
  data: SyncData;
  sync: SyncState;
  stock: StockItem[];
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

export const emptyData = (): SyncData => ({
  me: 'person-a',
  people: structuredClone(people),
  profiles: structuredClone(profiles),
  settings: { ...settings, aisleOrder: AISLES.map((a) => a.id) },
  lookupAsked: false,
  shops: structuredClone(shops),
  pots: structuredClone(pots),
  plans: [],
  planInfo: new Map(),
  cookLogs: [],
  list: [],
  lots: [],
  moves: [],
  householdItems: [],
  offers: [],
  coverage: [],
  sources: [],
  typedCoverage: [],
  receipts: [],
  pricePoints: [],
  decisions: new Map(),
  notSold: [],
  acceptedWeeks: new Map(),
  predictions: [],
  trialEntries: [],
  own: { recipes: new Map(), versions: new Map(), marks: [], ingredients: new Map() },
  barcodes: new Map(),
  ratings: [],
  weight: [],
  shares: [],
  weightPrefs: null,
  weightGoals: [],
  targetNotes: [],
  keepsWeight: false,
});

/** An ordinary day: a plan for this week, past days cooked, a list and some stock. */
function week(today: DateStr): FakeState {
  const weekStart = weekStartOf(today, 6);
  const plan = cookBefore(makeWeek('plan-1', weekStart, addDays(weekStart, -1)), today);
  const stock = makeStock(today);
  return {
    data: {
      ...emptyData(),
      plans: [plan],
      planInfo: new Map([[plan.id, { chains: [], chosen: true, chosenAt: `${weekStart}T08:00:00Z` }]]),
      list: makeList(plan, stock, today),
    },
    sync: {
      account: 'in',
      wrongPerson: false,
      unsent: 0,
      rejected: 0,
      lastSync: `${today}T12:10:00Z`,
      notices: [],
      planConflicts: [],
      overruled: [],
      server: 'ok',
    },
    stock,
    problems: {},
  };
}

type Change = (state: FakeState, today: DateStr) => void;

const server =
  (value: SyncState['server'], unsent = 3): Change =>
  (s) => {
    s.sync.server = value;
    s.sync.unsent = unsent;
  };

const noPlan: Change = (s) => {
  s.data = { ...s.data, plans: [], planInfo: new Map(), list: [] };
};

const SCENARIOS = {
  week: () => {},
  noPlan,
  /** Signed out, nothing known yet. */
  firstStart: (s) => {
    s.data = { ...emptyData(), me: null, people: [], profiles: [], shops: [], pots: [] };
    s.sync.account = 'out';
    s.sync.lastSync = null;
    s.stock = [];
  },
  /** Signed in, people there, "I am…" still open. */
  secondPhone: (s) => {
    s.data = { ...s.data, me: null };
  },
  /** Past dishes of the week are not marked. */
  yesterday: (s) => {
    s.data.plans = s.data.plans.map((p) => ({
      ...p,
      batches: p.batches.map((b) => ({ ...b, cooked: false })),
    }));
  },
  shoppingDay: (s, today) => {
    s.data.plans = s.data.plans.map((p) => ({ ...p, shoppingDay: today }));
  },
  twoShops: (s, today) => {
    s.data.list = makeList(s.data.plans[0]!, s.stock, today, ['aldi', 'kaufland']);
  },
  twoPlans: (s) => {
    const first = s.data.plans[0]!;
    const second = makeWeek('plan-2', first.weekStart, first.shoppingDay, { seed: 1 });
    s.data.plans = [first, second];
    s.sync.planConflicts = [{ weekStart: first.weekStart, planIds: [first.id, second.id] }];
  },
  /** Two meals point to a dish that is gone. */
  brokenPlan: (s, today) => {
    const plan = s.data.plans[0]!;
    const gone = plan.meals.find((m) => m.date === today && m.slot === 'dinner')!.batchId;
    s.data.plans = [{ ...plan, batches: plan.batches.filter((b) => b.id !== gone) }];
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
  signInAgain: (s) => {
    s.sync.account = 'signInAgain';
  },
  wrongPerson: (s) => {
    s.sync.wrongPerson = true;
  },
  rejected: (s) => {
    s.sync.rejected = 1;
  },
  overruled: (s) => {
    s.sync.overruled = [s.data.plans[0]!.batches[0]!.id];
  },
  notices: (s, today) => {
    s.sync.notices = NOTICE_CODES.map((code) => ({ code, since: `${addDays(today, -4)}T03:00:00Z` }));
  },
} satisfies Record<string, Change>;

export type Scenario = keyof typeof SCENARIOS;
export const SCENARIO_NAMES = Object.keys(SCENARIOS) as Scenario[];
export const isScenario = (name: string): name is Scenario => Object.hasOwn(SCENARIOS, name);

export function stateOf(scenario: Scenario, today: DateStr): FakeState {
  const state = week(today);
  SCENARIOS[scenario](state, today);
  return state;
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
  signIn: SignInReply;
  claimPerson: boolean;
  /** `build` answers with the closest week and its problems. */
  closest: boolean;
};

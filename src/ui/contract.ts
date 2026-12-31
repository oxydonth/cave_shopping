// Types of packages that are not merged yet, written from their contracts. Screens
// and the fake port import them from here only. When a package is merged, replace
// its block by a re-export: WP5 (src/sync), WP4 (src/logic), WP11 (cookUses).
import type {
  CookLog,
  DateStr,
  Decision,
  HouseholdItem,
  Id,
  ListItem,
  Lot,
  Move,
  Need,
  Offer,
  OfferCoverage,
  OfferSource,
  Person,
  PersonProfile,
  Pot,
  PricePoint,
  Problem,
  Rating,
  Receipt,
  Settings,
  Shop,
  StockItem,
  TripPrediction,
  WeekPlan,
  WeightEntry,
} from '../domain/types.ts';

// ---------------------------------------------------------------- WP5

/** Rows of tables that other packages own; their screens know the columns. */
export type OtherRow = Record<string, unknown>;

export interface SyncData {
  me: Id | null;
  people: Person[];
  profiles: PersonProfile[];
  settings: Settings;
  lookupAsked: boolean;
  shops: Shop[];
  pots: Pot[];
  plans: WeekPlan[];
  /** By plan; the higher chosenAt is the newer plan. */
  planInfo: ReadonlyMap<Id, { chains: string[]; chosen: boolean; chosenAt: string | null }>;
  cookLogs: CookLog[];
  list: ListItem[];
  lots: Lot[];
  moves: Move[];
  householdItems: HouseholdItem[];
  offers: Offer[];
  coverage: OfferCoverage[];
  sources: OfferSource[];
  typedCoverage: {
    chain: string;
    validOn: DateStr;
    status: OfferCoverage['status'];
    confirmed: boolean;
    checkedAt: string;
  }[];
  receipts: Receipt[];
  pricePoints: PricePoint[];
  decisions: ReadonlyMap<string, Decision>;
  notSold: { chain: string; ingredientId: Id; setOn: DateStr }[];
  acceptedWeeks: ReadonlyMap<Id, OtherRow>;
  predictions: TripPrediction[];
  trialEntries: OtherRow[];
  own: {
    recipes: ReadonlyMap<Id, OtherRow>;
    versions: ReadonlyMap<Id, OtherRow>;
    marks: OtherRow[];
    ingredients: ReadonlyMap<Id, OtherRow>;
  };
  barcodes: ReadonlyMap<string, OtherRow>;
  ratings: (Rating & { ratedOn: DateStr })[];
  weight: WeightEntry[];
  shares: { personId: Id; shared: boolean }[];
  weightPrefs: OtherRow | null;
  weightGoals: OtherRow[];
  targetNotes: OtherRow[];
  keepsWeight: boolean;
}

export interface SyncState {
  account: 'in' | 'out' | 'signInAgain';
  wrongPerson: boolean;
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
    | 'upgrade'
    | 'reset'
    | 'restored'
    | 'wipeUnknown'
    | 'noHousehold';
}

export type SignInReply =
  'ok' | 'wrong' | 'confirmPhone' | 'otherPhone' | { waitSeconds: number } | 'offline';
export type Reply = 'ok' | 'wrong' | 'unsent' | { waitSeconds: number } | 'offline';

// ---------------------------------------------------------------- WP4

export interface Allocation {
  uses: { stockId: Id; ingredientId: Id; batchId: Id; date: DateStr; grams: number; freeze?: true }[];
  free: StockItem[];
  needs: Need[];
  later: Need[];
}

export type BuildResult =
  { plan: WeekPlan } | { impossible: Problem[]; proven: boolean; closest: WeekPlan; problems: Problem[] };

// ---------------------------------------------------------------- WP11

export type CookUses = { batchId: Id; uses: { lotId: Id; grams: number; opens: boolean }[] }[];

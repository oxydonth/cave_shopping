// The only way screens see data. Real port: src/ui/real (later); fake: src/ui/fake.
import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { todayBerlin } from '../app/today.ts';
import type { Tx } from '../sync/index.ts';
import type {
  Avoid,
  CookLog,
  DateStr,
  Id,
  Ingredient,
  Label,
  ListItem,
  LookupReply,
  Person,
  PersonProfile,
  Pot,
  Problem,
  Recipe,
  Settings,
  StockAction,
  StockItem,
  WeekInput,
  WeekPlan,
  Write,
} from '../domain/types.ts';
import type {
  Ask,
  Swaps,
  Allocation,
  BuildResult,
  CookUses,
  Reply,
  SignInReply,
  SyncData,
  SyncState,
} from './contract.ts';

export type * from './contract.ts';

export type PlanningPerson = Person & { readonly planningOnly: true };

export interface Snapshot extends SyncData {
  /** docs/plans/lactose-free.md: pots due today or earlier whose version is not known. */
  ask?: Ask[];
  /** The list writer failed: the list does not follow the last change. */
  listOutOfDate?: boolean;
  planningPeople: PlanningPerson[];
  recipes: ReadonlyMap<Id, Recipe>;
  ingredients: ReadonlyMap<Id, Ingredient>;
  problems: Record<Id, Problem[]>; // by plan
  stock: StockItem[];
  allocation: Allocation;
  sync: SyncState;
}

export type Change = { opId: Id } & (
  | { kind: 'savePerson'; id: Id; patch: Partial<Person> & { planningOnly?: never } }
  | { kind: 'saveProfile'; id: Id; patch: Partial<PersonProfile> }
  | { kind: 'savePot'; id: Id; patch: Partial<Pot> }
  | { kind: 'saveSettings'; patch: Partial<Settings> }
  | { kind: 'deletePot'; id: Id }
  | { kind: 'savePlan'; plan: WeekPlan; chains: string[]; puts?: Write[] }
  | { kind: 'choosePlan'; planId: Id }
  | { kind: 'setAvoid'; personId: Id; set: Avoid[]; clear: Avoid['what'][]; label?: Label }
  | { kind: 'setLabel'; personId: Id; label: Label; on: boolean }
  | { kind: 'checkItem'; itemId: Id; packs: ListItem['packs'] | null } // null = untick
  | { kind: 'saveItems'; add: ListItem[]; remove: Id[] } // manual rows only
  // "Add to this trip" and "Buy saffron": `list` of a row cannot change, so this adds a manual row
  // for this week's list with the ingredient and packs of the stock-up row `itemId`. The list does
  // not show a stock-up row whose ingredient has such a row in the same plan. Removed by `saveItems`.
  | { kind: 'addToTrip'; itemId: Id }
  | {
      kind: 'finishShopping';
      items: { id: Id; chain: string | null }[];
      on: DateStr;
      actions: StockAction[];
    }
  // skip = meals by plan and meal key; swaps = by batch, what the pot really used, stored with "cooked".
  | {
      kind: 'cookBatch';
      batches: CookUses;
      logs: CookLog[];
      skip?: { planId: Id; meal: string }[];
      swaps?: Record<Id, Swaps>;
    }
  // Not cooked after all: every cooking of the pot that this phone sees is taken back.
  | { kind: 'uncook'; batchId: Id }
  // `listed`: calculated rows of the list, written before `puts` as the app writes them itself.
  | { kind: 'rows'; puts: Write[]; plan?: WeekPlan; silent?: true; listed?: Write[] }
  | { kind: 'undo'; of: Id }
);

/** `dispatch` of an undo rejects with this if something changed since. */
export class UndoRefused extends Error {
  readonly reason: 'changedSince' | 'unknown';
  constructor(reason: 'changedSince' | 'unknown') {
    super(reason);
    this.reason = reason;
  }
}

export interface AppPort {
  getSnapshot(): Snapshot;
  subscribe(cb: () => void): () => void;
  dispatch(change: Change): Promise<void>;
  build(input: WeekInput, signal: AbortSignal): Promise<BuildResult>;
  /** Tables that changed on the other phone or the server. */
  onSynced(cb: (tables: ReadonlySet<string>) => void): () => void;
  /** Asks the server again now, also beside an unanswered request. Settles when that try has ended. */
  retry(): Promise<void>;
  signIn(name: string, password: string, confirm?: true): Promise<SignInReply>;
  claimPerson(id: Id): Promise<boolean>;
  changePassword(current: string, next: string): Promise<Reply>;
  signOut(o: { discardUnsent: boolean }): Promise<Reply>;
  setShare(on: boolean): Promise<boolean>;
  keepWeightHere(on: boolean): Promise<void>;
  exportAll(): Promise<File>;
  exportOwn(): Promise<File>;
  deleteAll(password: string): Promise<Reply>;
  settleWipe(password: string, keep: 'deleted' | 'old'): Promise<Reply>;
  lookupBarcode(code: string): Promise<LookupReply | { status: 'offline' }>;
}

export type ShopChoice = (
  planId: Id,
  ingredientId: Id,
  grams: number,
) => { chain: string; packs: ListItem['packs'] } | null;

let shopChoice: ShopChoice | null = null;
let builder: ((input: WeekInput) => void) | null = null;
/** Set by WP10. */
export const setShopChoice = (fn: ShopChoice | null): void => void (shopChoice = fn);
export const getShopChoice = (): ShopChoice | null => shopChoice;
/** Writes what follows from the stored data, through `tx`. Step 2d: `writeList(tx, deriveAll(…))`. */
export type ListWriter = (tx: Tx, s: Snapshot, today: DateStr) => void;
let listWriter: ListWriter | null = null;
/** Step 2d calls this when its module loads (`list/routes.tsx`). */
export const setListWriter = (fn: ListWriter | null): void => void (listWriter = fn);
export const getListWriter = (): ListWriter | null => listWriter;
/** Set by WP10: "Build" then opens its comparison for this input. */
export const setBuilder = (fn: ((input: WeekInput) => void) | null): void => void (builder = fn);
export const getBuilder = () => builder;

/** An id for an operation, a plan, a row. */
export const newId = (): Id => crypto.randomUUID();

interface PortValue {
  port: AppPort;
  today?: DateStr;
  /** What the screens below show instead of the newest data: the week holds back the other phone's changes. */
  view?: (() => Snapshot) | undefined;
}
const PortContext = createContext<PortValue | null>(null);

export function PortProvider({ port, today, view, children }: PortValue & { children: ReactNode }) {
  return createElement(PortContext, { value: { port, today, view } }, children);
}

/** `false` in a build without a port: the release, until the real port exists. */
export const useHasPort = (): boolean => useContext(PortContext) !== null;

export function usePort(): AppPort {
  const value = useContext(PortContext);
  if (!value) throw new Error('No PortProvider around this component');
  return value.port;
}

/** Today in Europe/Berlin; the fake port may fix another day. */
export function useToday(): DateStr {
  return useContext(PortContext)?.today ?? todayBerlin();
}

const none = () => null;
const never = () => () => {};

/** `null` without a port: a panel is also asked about outside the app's own screens. */
export function useSnapshotIfAny<T>(selector: (snapshot: Snapshot) => T): T | null {
  const value = useContext(PortContext);
  const view = value?.view ?? value?.port.getSnapshot ?? none;
  const snapshot = useSyncExternalStore(value?.port.subscribe ?? never, view);
  return snapshot && selector(snapshot);
}

/** The snapshot keeps its identity until something changes, so the selector may build new values. */
export function useSnapshot<T>(selector: (snapshot: Snapshot) => T): T {
  const port = usePort();
  const view = useContext(PortContext)?.view ?? port.getSnapshot;
  return selector(useSyncExternalStore(port.subscribe, view));
}

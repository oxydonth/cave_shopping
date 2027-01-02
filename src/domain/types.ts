// Every type that one package exports and another reads. The first part is the
// "Types" block of docs/ARCHITECTURE.md, unchanged; the rest is copied from the
// plan that describes it. A change needs a contract change request.
import type { Aisle } from '../data/ingredients/index.ts';
import type { MilkAnswer } from './milk.ts';

export type { Aisle };

// ---------------------------------------------------------------- shared contracts

export type Id = string; // slug for public data, UUID for private data
export type DateStr = string; // YYYY-MM-DD
export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type Label = 'pork' | 'alcohol' | 'meat' | 'fish' | 'nuts' | 'gluten' | 'lactose' | 'egg'; // lactose = made from milk; gluten includes oats;
// alcohol = drinks and foods made with them; vinegar of any kind does not count, and the screen where a
// person excludes alcohol says so and offers to avoid vinegar as well

// Little lactose, see docs/plans/lactose-free.md: a person can tick each group as fine
export type LactoseGroup = 'butter' | 'ripened' | 'hidden';
/** Recipe's food -> food used instead, for a whole pot. */
export type Swaps = Record<Id, Id>;

export interface Ingredient {
  id: Id;
  name: { de: string; en: string; fa?: string };
  source: { kind: 'bls' | 'label' | 'other'; ref: string };
  per100g: { kcal: number; protein: number; fat: number; carbs: number; fibre: number; alcohol: number };
  // edible part, in the state it is bought (dry rice, raw meat)
  // carbs = available carbohydrate; kcal also counts organic acids, so it can differ from the sum
  edibleShare: number; // 0..1, bought weight to edible weight
  gramsPerPiece?: number; // bought weight, with peel, shell or bone; times edibleShare = edible
  pieceStep?: number; // smallest sensible step in pieces: 1 for eggs, 0.5 for rolls; absent = any amount
  gramsPerMl?: number;
  cookedFactor?: number; // edible bought weight times this = cooked weight; missing = 1
  packs: { grams: number; label: string }[]; // net weight; drained weight for goods sold drained
  keepsDays: { closed: number; opened: number; frozen?: number }; // at most 730
  aisle: Aisle; // fixed list exported by WP2 in walking order, with labels
  stockUp: boolean; // speciality item on the separate stock-up list
  labels: Label[];
  retired?: true; // resolves in existing plans, never chosen for new batches
  rawAnimal?: true; // raw meat, poultry, mince or fish: strict dates and wording, never refrozen after thawing
  family?: string; // varieties a person sees as one food, e.g. all kinds of onion
  versionOf?: Id; // a product of its own that replaces this food, such as lactose-free milk; one level only. Values, labels and family
  // are inherited unless known. Built-in recipes never name one
  lactose?: LactoseGroup | 'free'; // only with the label `lactose`. free = lactose-free product; the others =
  // little lactose. Absent with the label = full lactose, the careful side
}

export interface Recipe {
  id: Id;
  title: { en: string; de: string; fa?: string; faLatin?: string };
  cuisine: 'german' | 'persian' | 'other';
  slots: Slot[];
  items: {
    ingredientId: Id;
    grams: number;
    group?: string; // group = part weighed separately, e.g. rice and stew
    raw?: true; // eaten uncooked in this dish; never set for bread, preserved food or pantry goods
    plate?: true;
  }[]; // added on the plate, so one person's portion can go without it; has no `group`, is never
  // in a weighed pot, and its grams are shown directly
  // edible grams as bought, for scale 1 = 2 servings
  steps: string[]; // may hold {ingredientId} or {ingredientId:0.5} for all or part of that amount
  prepAhead?: { hours: number; text: string }; // soaking; not in minutes
  minutes: { active: number; total: number };
  leftovers: { days: number; freezable: boolean }; // days after cookDate; 0 = eat at once
  cookEarly: boolean; // fresh fish, mince, raw poultry
  retired?: true; // as for ingredients; `keep` may still hold it
  rootId?: Id; // own recipes: every saved change of items is a new, unchangeable version with its own id;
  // rootId is the first one. Batches point to a version, ratings and exclusions to the root.
  // Same dish = same `rootId ?? id`: variety, recentRecipes, ratings, prefer, exclusions and swaps compare that
} // labels and kcal are calculated, never typed in

export interface Person {
  id: Id;
  dailyKcal: number;
  proteinMinG: number;
  bufferKcal: number; // kept free for untracked extras; planned meals aim at dailyKcal - bufferKcal
  slotShares: Record<Slot, number>;
  excludedLabels: Label[];
  excludedRecipes: Id[];
  avoids: Avoid[];
  usual: Partial<Record<'breakfast' | 'lunch' | 'snack', { recipeId: Id; servings: number }>>;
  // Dairy only lactose-free, except the groups in `fine`. "No milk at all" is the label `lactose` in excludedLabels.
  // Both come from the one stored field `people.milk`, through `milkRules` in milk.ts
  lactoseFree?: { fine: LactoseGroup[] };
} // `usual` is eaten every day in this slot until
// changed; weekInput.ts turns it into `keep`, amount fixed. recipeId is the root; the newest version is used
export interface Avoid {
  // the food selector: what one person does not want to eat
  what: { ingredientId: Id } | { family: string }; // family: every variety, also ones added later
  when: 'always' | 'raw' | 'cooked';
} // raw: does not want it raw, cooked is fine

export interface Batch {
  id: Id;
  recipeId: Id;
  scale: number;
  cookDate: DateStr;
  cooked?: boolean;
  // Same edible grams and marks as the recipe's food. A person may choose one (another meat); lactose-free
  // versions are worked out in the same edit. Fixed once cooked
  swaps?: Swaps;
  // What the swaps were worked out from, a fingerprint (lactose-free.md, "The rule")
  swapsFor?: string;
  // Foods of which a person took the ordinary product for this pot: no version is planned for them until
  // the dish is picked anew (lactose-free.md, "Sold out")
  ordinary?: Id[];
  // The meals (`mealKey`) whose share the record of the cooking gives. It is kept like `scale`
  marked?: readonly string[];
  // Of a marked pot: who gets clearly less of it than was planned, by `mealKey`, guests by `date|slot`
  short?: readonly string[];
  // Of a marked pot: the guests as entered, by `date|slot`, where `guests` shows less of it for them
  invited?: Readonly<Record<string, number>>;
} // recipeId, cooked and swaps merge together, cooked wins
/** Foods, by the recipe's ids, whose version would be new in a pot due today or earlier: "Which did you use?" */
export interface Ask {
  batchId: Id;
  foods: Id[];
}
export interface Meal {
  personId: Id;
  date: DateStr;
  slot: Slot; // these three are the key: at most one meal each
  kind: 'batch' | 'eatenOut' | 'skipped';
  batchId?: Id;
  share?: number; // part of the batch, 0..1; the shares of a batch add up to at most 1. On a meal out, 0 marks
  // one that the planner set while the shops were closed (`isByPlanner`): nobody's choice, planned anew next time
  without?: Id[]; // `plate` items this person goes without: not counted, not bought, not on this plate
  kcalAssumed?: number;
} // for eatenOut
export interface GuestMeal {
  date: DateStr;
  slot: Slot;
  batchId: Id;
  servings: number;
} // on top of the household's shares;
// a guest's share of the batch is servings / (2 * scale)
export interface WeekPlan {
  id: Id;
  weekStart: DateStr;
  shoppingDay: DateStr;
  batches: Batch[];
  meals: Meal[];
  guests: GuestMeal[];
}

export interface Keep {
  batches: Batch[];
  meals: Meal[];
} // `scale: 0` or a missing `share` = still to be chosen; the one name for pinned, cooked, eaten-out and skipped
export interface WeekInput {
  id: Id;
  weekStart: DateStr;
  shoppingDay: DateStr;
  people: Person[];
  recipes: ReadonlyMap<Id, Recipe>;
  ingredients: ReadonlyMap<Id, Ingredient>;
  today: DateStr;
  // Set while the shops are closed today: before this day nothing can be bought, so only food at home
  // is planned with, and what that gives no dish for is a meal out
  nextOpenDay?: DateStr;
  open: WeekPlan[]; // other plans with uncooked batches; their food is reserved, and this trip brings what they left for it
  stock: StockItem[]; // the whole stock, food for `open` included
  seed: number;
  freezerGrams: number;
  cookDays: number;
  keep: Keep;
  recentRecipes: Id[] /* cooked in the last 3 weeks */; // cookDays 3..7, default 5
  guests: GuestMeal[]; // `batchId` is ignored here and filled in by buildWeek
  timeLimits: Partial<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, number>>; // minutes.total for a batch cooked on that weekday
  ratings: Record<Id, number>; // recipe to -1..1, a preference and never a rule
  eaten?: string[]; // meal keys (person|date|slot) of today that are known to be eaten; what is missing counts as still to come,
  // cooked or not. Days before `today` are over
  prefer?: Record<Id, number>;
} // recipe to 0..1, how well it uses what is at home
export interface Problem {
  code: string;
  severity: 'error' | 'warning'; // codes are listed in WP-4; never finished sentences
  personId?: Id;
  date?: DateStr;
  slot?: Slot;
  batchId?: Id;
  recipeId?: Id;
  ingredientId?: Id;
  actual?: number;
  limit?: number;
}

// StockItem is calculated by WP11 from stored lots and movements. grams = bought weight; useBy = calculated date.
// `rawAnimal` food of unknown age is left out until a person states a date.
export interface StockItem {
  id: Id;
  ingredientId: Id;
  grams: number;
  opened: boolean;
  useBy: DateStr | null;
  place: 'fridge' | 'freezer' | 'cupboard';
  thawed?: true; // was frozen: use soon, never freeze again
  level: 'exact' | 'plenty' | 'some' | 'low';
} // not exact: grams is a cautious estimate
export interface HouseholdItem {
  id: Id;
  text: string;
  place: StockItem['place'];
  level: StockItem['level'];
  useBy: DateStr | null;
  grams?: number;
  thrownOn?: DateStr;
  madeOf?: { recipeId: Id; swaps: Swaps }; // a kept portion: what went into it, so notFor can tell who must not eat it
} // things no recipe uses; never planned with. grams: kept portions, cooked weight,
// count towards the freezer; thrownOn: thrown away, for the trial
export interface Need {
  ingredientId: Id;
  grams: number;
  firstUse: DateStr;
  refill?: true;
  usedGrams?: number;
  takenOverGrams?: number; // the part of usedGrams that an older plan in `open` lists under `later`: do not add it again
} // bought weight, stock subtracted
export interface ListItem {
  id: Id;
  ingredientId: Id | null;
  text: string;
  packs: { grams: number; count: number }[];
  chain: string | null;
  list: 'week' | 'stockUp';
  checked: boolean;
  checkedPacks: { grams: number; count: number; on?: DateStr }[] | null; // what was really taken, `on` the day it
  // was ticked: the day of purchase. Merges together with `checked`
  finished: { trip: number; on: DateStr } | null; // bought and put away; stays stored, screens hide it. "Done shopping" sets it and
  // the shop. trip = 1 + highest finished trip of this plan and chain, so two phones finishing offline
  // write the same number. A trip = plan, chain, trip: one prediction, any number of receipts
  part: number; // last digit = shop (1 or 2), plus 10 for each earlier row of this ingredient that is ticked or finished
  neededGrams: number | null;
  source: 'plan' | 'manual';
  weekPlanId: Id | null;
}

export interface Pot {
  id: Id;
  name: string;
  emptyGrams: number;
}
export interface CookLog {
  batchId: Id;
  group: string | null;
  cookedOn: DateStr;
  netGrams: number | null;
  potId: Id | null;
}
export interface Settings {
  shoppingWeekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  aisleOrder: Aisle[];
  holidayRegion: string | null; // private; decides public holidays
  timeLimits: WeekInput['timeLimits'];
  monthlyBudgetCents: number | null;
  secondShopCents: number; // default 800: least saving for an extra trip or shop
  spoilWeight: number; // default 2: how strongly food that would spoil at home is used first
  freezerWeek: { weekStart: DateStr; grams: number } | null; // limit for one week: "Freezer is full" stores 0, "Does not fit" what
  // is already frozen; replaces freezerGrams in WeekInput for that week only
  freezerGrams: number; // most a week may add to the freezer: frozen purchases, stock-up, meat frozen on shopping day and
  // frozen portions together. Setup asks: none 0, small 1500 (default), normal 3000; see also
  // freezerWeek. A hard limit in buildWeek, eatOut, allocate and WP9; meat then goes on early days
  usualChain: string | null; // private; WP9 prefers it when two shops are nearly equal, and the trial compares with it
  receiptPrices: 'predicted' | 'empty'; // default predicted; empty during the trial, so a prediction is never confirmed by itself
  onlineLookup: boolean;
} // default false, asked at the first scan; the server checks it too
export interface Shop {
  chain: string;
  name: string;
  isOn: boolean;
  hasCard: boolean;
  hasApp: boolean;
} // the household's shops, at most 5 on;
// edited in WP7's SourceSettings; `cards` in WP8 and WP9 come from here; WP7's activeShops() decides which 5 count
export interface Rating {
  personId: Id;
  recipeId: Id;
  value: -1 | 0 | 1;
  ratedOn: DateStr;
} // both can read it, only its owner writes it
export interface WeightEntry {
  personId: Id;
  date: DateStr;
  kg: number;
} // readable only by that person unless they share it
export interface PersonProfile {
  personId: Id;
  displayName: string;
  language: 'en' | 'de' | 'fa';
  rulesAnswered: boolean;
  milk?: MilkAnswer; // as stored, absent = not answered; milk.ts reads it
} // private table only; allergies and rules were asked, "none" is an answer too

export interface Offer {
  id: Id;
  chain: string;
  title: string;
  brand?: string;
  priceCents: number;
  usualCents: number | null; // crossed-out price of the same shop for all packCount packs, never a recommended retail price
  pack: { amount: number; unit: 'g' | 'ml' | 'piece'; loose: boolean } | null; // loose = sold by weight
  packCount: number; // packs that must be bought; priceCents is for all of them
  packText: string;
  articleNo?: string;
  hints: string[];
  fatPercent?: number; // fat content, also when only the description has it
  validFrom: DateStr;
  validTo: DateStr;
  validToAssumed: boolean;
  condition: 'none' | 'card' | 'app' | 'multiBuy';
  source: 'auto' | 'manual';
  fetchedAt: string;
}
/** A price a shop publishes for its own range, as it held outside offers on `seenOn`. */
export interface ShopPrice {
  id: Id;
  chain: string;
  articleNo: string;
  title: string;
  brand?: string;
  priceCents: number;
  pack: Offer['pack'];
  packCount: number;
  packText: string;
  hints: string[];
  fatPercent?: number;
  seenOn: DateStr;
}
/** What Open Prices holds of one food: the middle price over German shops, and of our shops the last. */
export interface OpenPrice {
  ingredientId: Id;
  centsPerKg: number;
  count: number;
  newest: DateStr;
  shops: Record<string, { priceCents: number; packGrams: number; loose: boolean; seenOn: DateStr }>;
}
export interface OfferCoverage {
  chain: string;
  validOn: DateStr;
  status: 'complete' | 'partial' | 'unchecked';
  checkedAt: string | null;
}
// src/sync joins offers: withdrawn ones never leave it; if a typed and an automatic offer of one shop describe the same product
// (same condition, overlapping days, same ingredient or equal cleaned title; in doubt both stay), the typed one wins. Coverage of a shop is the better of both, and typed offers alone are at most `partial`
// unless the person confirms "I entered everything we buy"; its `checkedAt` is the time of that entry
export interface OfferSource {
  chain: string;
  mode: 'auto' | 'manual';
  enabled: boolean;
  branchCode: string | null;
  state: 'ok' | 'failed' | 'refused' | 'never';
  reason: string | null;
  lastTry: string | null;
  lastGood: string | null;
  foodCount: number | null;
}

export interface PriceQuote {
  ingredientId: Id;
  chain: string;
  packGrams: number;
  packCount: number;
  loose: boolean;
  priceCents: number; // for all packCount packs
  basis: 'offer' | 'known' | 'estimate';
  asOf: DateStr;
  source?: PricePoint['source']; // of a price seen in a shop: where from; `asOf` says how old
  reports?: number; // of a reported price: how many reports of the food there are in all
  organic: boolean;
  offerId?: Id;
}

// ---------------------------------------------------------------- WP-2

export type RuleName = 'energy' | 'mass' | 'range' | 'shape';
export interface Finding {
  id: Id;
  rule: RuleName;
  level: 'error' | 'warning';
  values: Record<string, number | string>;
}

// ---------------------------------------------------------------- WP-11

export interface Lot {
  id: Id;
  ingredientId: Id;
  origin: 'entry' | 'bought' | 'split';
  ref: Id;
  fromLot: Id | null;
  gotOn: DateStr;
  packGrams: number;
  place: StockItem['place'];
  movedOn: DateStr | null;
  thawedOn: DateStr | null;
  openedOn: DateStr | null;
  useBy: DateStr | null;
  useByFor: 'closed' | 'opened' | 'frozen' | null;
} // state it was stated for
export interface Move {
  id: Id;
  lotId: Id;
  kind: 'add' | 'count' | 'use' | 'waste' | 'split';
  ref: Id;
  op: Id;
  toLot: Id | null;
  grams: number;
  rough: boolean;
  deleted: boolean;
  stamp: string;
  on: DateStr;
  device: string;
} // on, device: from the stamp, by WP5
export interface AddPrefill {
  ingredientId?: Id;
  text?: string;
  packGrams?: number;
  count?: number;
  place?: StockItem['place'];
  useBy?: DateStr;
}
export type StockAction =
  | {
      do: 'enter';
      ingredientId: Id;
      grams: number;
      packGrams: number;
      rough: boolean;
      opened: boolean;
      place: StockItem['place'];
      origin: Lot['origin'];
      ref?: Id;
      gotOn?: DateStr;
      useBy?: DateStr;
    }
  // ref: list item, or WP8's for a receipt line, default opId. gotOn: default today. Same ref and pack size are numbered in order
  | { do: 'count'; lotId: Id; grams: number; rough: boolean }
  | { do: 'use' | 'waste'; lotId: Id; grams: number }
  | { do: 'open'; lotId: Id }
  | { do: 'move'; lotId: Id; place: StockItem['place'] }
  // for: the dish or dishes the portion is for, so that two phones tell portions apart
  | { do: 'split'; lotId: Id; grams: number; place: StockItem['place']; for?: Id }
  | { do: 'date'; lotId: Id; useBy: DateStr | null }
  | { do: 'cook'; batchId: Id; uses: { lotId: Id; grams: number; opens: boolean }[] }
  | { do: 'relabel'; lotId: Id; ingredientId: Id }
  | { do: 'dropLot'; lotId: Id }
  | { do: 'saveNote'; item: HouseholdItem }
  | { do: 'dropNote'; id: Id };
// One row change. The table names are WP5's (src/sync/tables.ts).
export interface Write {
  table: string;
  id: Id;
  patch: Record<string, unknown>;
}

// ---------------------------------------------------------------- WP-15

export type Unit = 'g' | 'ml';
export type DraftWarning = 'perServing' | 'dataErrors' | 'shopCode' | 'obsolete' | 'multipack';
export interface IngredientDraft {
  name: string; // '' if unknown
  basis: Unit | null; // what per100 refers to; null = the person chooses
  per100: Partial<Ingredient['per100g']>; // only true per-100 values, alcohol in grams; absent = empty, never 0
  packAmount?: number;
  packUnit: Unit | null; // one single pack; packUnit null exactly when packAmount is absent
  labels: Label[]; // the data says contained
  traces: Label[]; // the data says "may contain": counts as contained; not in labels
  unconfirmed: Label[]; // all other labels: not known, contained until a person has looked at the pack
  warnings: DraftWarning[]; // 'perServing': values withheld, no true per-100 entry
  source: { kind: 'label' | 'other'; ref: string };
} // 'off:<code>' OFF data, 'code:<code>' code only, 'pack' weight code
export interface ScanPanel {
  ingredients: ReadonlyMap<Id, Ingredient>;
  onDraft(d: IngredientDraft): void;
  onStock?(p: AddPrefill, also: Write[]): Promise<void>; // `also` goes into the same undoable change
  onHousehold?(i: Omit<HouseholdItem, 'id'>, also: Write[]): Promise<void>;
}
export interface OffProduct {
  code: string;
  name?: string;
  brand?: string;
  quantityText?: string;
  quantity?: number;
  unit?: Unit;
  per: '100g' | 'serving' | null;
  per100: {
    kcal?: number;
    kj?: number;
    protein?: number;
    fat?: number;
    carbs?: number;
    fibre?: number;
    alcoholVol?: number;
  };
  allergens: string[];
  traces: string[];
  dataErrors: string[];
  obsolete: boolean;
  modified: DateStr | null;
}
export type LookupReply =
  | { status: 'found'; product: OffProduct }
  | { status: 'missing' | 'off' | 'error' }
  | { status: 'busy'; retryAfterS: number };

// ---------------------------------------------------------------- WP-8

export type ProductText = { title: string } & Partial<
  Pick<
    Offer,
    | 'chain'
    | 'articleNo'
    | 'brand'
    | 'packText'
    | 'pack'
    | 'packCount'
    | 'hints'
    | 'fatPercent'
    | 'priceCents'
    | 'source'
  >
>;
export interface MatchContext {
  decisions: ReadonlyMap<string, Decision>;
  brands: ReadonlySet<string>;
  typicalCentsPerKg(id: Id): number | null;
  ingredients: ReadonlyMap<Id, Ingredient>; // WP12's joined map
  shared: ReadonlyMap<string, Id[]>;
} // from WP2's sharedAliases; typicalCentsPerKg = starter value, null for own ingredients
export interface MatchResult {
  status: 'certain' | 'ask' | 'none';
  ingredientIds: Id[];
  organic: boolean;
  fatUnknown?: true;
  suggested: Id[]; // up to 3, best first, whatever the status; for questions and for WP15
  reason:
    | 'decision'
    | 'list' // our list of a shop's own products
    | 'rule'
    | 'neighbour'
    | 'complement'
    | 'assorted'
    | 'prefix'
    | 'state'
    | 'mixed'
    | 'species'
    | 'shared'
    | 'price'
    | 'own'
    | 'manual'
    | 'unknown';
}
export interface Decision {
  verdict: 'is' | 'never';
  ingredientIds: Id[];
  centsPerKg: number | null;
} // price level when a person last confirmed it
export interface LexiconEntry {
  id: Id;
  heads: string[];
  prefixes: string[];
  phrases?: string[];
  refuse?: string[];
  needs?: string[];
  complements?: string[];
  loose?: true;
  alsoWith?: { hint: string; ids: Id[] }[];
  state: 'fresh' | 'chilled' | 'frozen' | 'preserved' | 'dry';
  sold: ('g' | 'ml' | 'piece')[];
  pieceGrams?: Record<string, number>;
}
export interface PricePoint {
  ingredientId: Id;
  chain: string;
  packGrams: number;
  packCount: number;
  loose: boolean;
  organic: boolean; // loose: packGrams 1000
  priceCents: number; // for all packs
  seenOn: DateStr;
  source: 'receipt' | 'shelf' | 'leafletUsual' | 'leafletOffer' | 'shop' | 'reported'; // shop: published by it
  promo: boolean;
  titleKey: string | null;
  ref: Id;
} // ref: offer id, receipt line id, or a new id for a shelf entry; never a product identity
export interface StarterPrice {
  ingredientId: Id;
  centsPerKg: number;
  quality: 'median' | 'assumed';
  count: number;
  asOf: DateStr;
}
export interface PriceBookInput {
  offers: Offer[];
  shopPrices?: ShopPrice[];
  open?: OpenPrice[];
  points: PricePoint[];
  decisions: [string, Decision][];
  ingredients: Ingredient[];
  starter: StarterPrice[];
  brands: string[];
  shared: [string, Id[]][];
  notSold: { chain: string; ingredientId: Id; setOn: DateStr }[];
  today: DateStr;
} // plain data, so WP9's worker can build it
export interface Question {
  offerId: Id;
  titleKey: string;
  suggested: Id[];
  reason: MatchResult['reason'];
  savingCents: number | null;
}
export interface PriceBook {
  quotes(ingredientId: Id, chain: string, on: DateStr, cards: string[]): PriceQuote[];
  matches: ReadonlyMap<Id, MatchResult>;
  questions(ids: ReadonlySet<Id>): Question[];
  history(ingredientId: Id): PricePoint[];
  estimatedShare(lines: { quote: PriceQuote; count: number }[]): number;
  gaps(ids: Id[], chain: string): Id[];
  notSold: { chain: string; ingredientId: Id }[];
}
export interface Receipt {
  id: Id;
  chain: string;
  date: DateStr;
  totalCents: number;
  planId: Id | null;
  trip: number | null;
  state: 'draft' | 'done';
  slipKey: string | null; // chain, date, total; frozen at the first "Done"
  distinct: boolean; // a person said: really a second slip with the same total
  lines: ReceiptLine[];
} // no lines = only the total was entered
export interface ReceiptLine {
  id: Id;
  kind: 'item' | 'nonFood' | 'deposit' | 'discount';
  text: string;
  ingredientId: Id | null;
  listItemId: Id | null;
  forLineId: Id | null;
  packs: number;
  packGrams: number | null;
  loose: boolean; // loose: packs 1, packGrams = weight
  cents: number;
  priceFrom: 'predicted' | 'typed' | 'confirmed';
  titleKey: string | null; // returns, discounts: negative
  promo: boolean;
  usualCents: number | null;
  toStock: boolean;
} // usualCents: for all packs, or the whole weight, of the line

// ---------------------------------------------------------------- WP-9

export interface OptimiseInput extends WeekInput {
  tripDay: DateStr | null;
  current?: WeekPlan;
  chains: string[];
  onlyChain?: string;
  usualChain: string | null;
  useUsualPrices?: boolean;
  stockUpTrip?: Id[];
  carried?: Need[]; // speciality items agreed for this time; `later` food of the plan before
  quotes: PriceQuote[];
  offers: Offer[];
  coverage: OfferCoverage[];
  notSold: { chain: string; ingredientId: Id }[];
  thresholdCents: number;
  priceMargin: number;
  spoilWeight: number;
}
export interface PlannedLine {
  id: Id;
  ingredientId: Id;
  chain: string;
  packs: { grams: number; count: number }[];
  quote: PriceQuote; // the one with most cents; `buys` has all
  buys: { quote: PriceQuote; times: number }[];
  neededGrams: number;
  cents: number;
  estimatedCents: number;
  confirm: boolean;
}
export interface MealReason {
  batchId: Id;
  why: 'kept' | 'useBy' | 'offer' | 'stock' | 'price';
  usesUp: { stockId: Id; ingredientId: Id; grams: number; useBy: DateStr | null; rough: boolean }[];
  offers: { offerId: Id; ingredientId: Id; savingCents: number | null; estimated: boolean }[];
}
export interface ShopOption {
  chains: string[]; // [] = nothing to buy
  plan: WeekPlan;
  lines: PlannedLine[];
  foodCostCents: number;
  tillCents: number;
  estimatedCents: number;
  spoilingCents: number;
  scoreCents: number;
  freezerUsed: number; // sum of `freezerSpace`
  later: Need[];
  laterCents: number;
  stockUp: Need[];
  coverage: 'complete' | 'partial' | null;
  meals: MealReason[];
  unusedStock: { stockId: Id; grams: number; useBy: DateStr; cents: number }[];
  toCheck: Id[];
}
export interface OptimiseResult {
  best: ShopOption | null;
  runnerUp: ShopOption | null;
  ranked: ShopOption[];
  choice: 'price' | 'betterKnown' | 'usual';
  nearlySame: boolean;
  pair: { option: ShopOption; savingCents: number; errorCents: number } | null;
  trip: 'no' | 'ifConfirmed' | 'yes';
  basis: 'offers' | 'usual';
  finished: boolean;
  unchecked: string[];
  couldBeCheaper: string[];
  noWeek: { chain: string; problems: Problem[] }[];
  blockedByStockUp: { ingredientId: Id; recipes: number }[];
  problems: Problem[];
}

// ---------------------------------------------------------------- WP-10

export interface TripPrediction {
  // one row of trip_predictions
  id: Id;
  planId: Id;
  chain: string;
  trip: number;
  lines: {
    listItemId: Id;
    ingredientId: Id;
    loose: boolean;
    packs: { grams: number; count: number; cents: number }[]; // cents for one pack, whole; "3 for 2.00" becomes 2 x 67 and 1 x 66
    basis: PriceQuote['basis'];
  }[];
  frozenAt: string;
} // ISO time

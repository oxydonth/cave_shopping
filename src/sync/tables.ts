// Every synced table: its row type, its conflict rule and the field of SyncData it
// feeds. Column names are camelCase here and snake_case in the database. The
// migrations register the same groups; a test compares the two.
//
// A package that adds a table adds its row type to Rows, its entry to TABLES and
// its field to FIELDS. Tables of packages that are not merged yet are listed with
// the columns of their plans, so that their screens can start on openMemorySync.
import type {
  DateStr,
  Id,
  Label,
  LactoseGroup,
  Offer,
  OfferCoverage,
  OfferSource,
  PricePoint,
  ReceiptLine,
  Slot,
  StockItem,
  Swaps,
  TripPrediction,
} from '../domain/types.ts';
import type { MilkAnswer } from '../domain/milk.ts';
import type { Cooking } from './cooking.ts';
import type { SyncData } from './map.ts';

type PackCount = { grams: number; count: number }[];
type OfferColumns = {
  chain: string;
  title: string;
  brand: string | null;
  priceCents: number;
  usualCents: number | null;
  pack: Offer['pack'];
  packCount: number;
  packText: string;
  articleNo: string | null;
  hints: string[];
  fatPercent: number | null;
  validFrom: DateStr;
  validTo: DateStr;
  validToAssumed: boolean;
  condition: Offer['condition'];
  source: Offer['source'];
  fetchedAt: string;
};

export interface Rows {
  people: {
    position: number;
    displayName: string;
    language: 'en' | 'de' | 'fa';
    dailyKcal: number;
    proteinMinG: number;
    slotShares: Record<Slot, number>;
    bufferKcal: number;
    rulesAnswered: boolean;
    milk: MilkAnswer | null;
    milkFine: LactoseGroup[] | null;
  };
  person_shares: { personId: Id; tableName: string; shared: boolean };
  exclusions: { personId: Id; kind: 'label' | 'recipe'; ref: Label | Id };
  avoids: { personId: Id; kind: 'ingredient' | 'family'; ref: string; when: 'always' | 'raw' | 'cooked' };
  usual_meals: { personId: Id; slot: 'breakfast' | 'lunch' | 'snack'; recipeId: Id; servings: number };
  settings: { key: string; value: unknown };
  chains: {
    slug: string;
    name: string;
    enabled: boolean;
    branchCode: string | null;
    reader: 'auto' | 'manual' | null;
    hasCard: boolean;
    hasApp: boolean;
    resumedAt: string | null;
  };
  pots: { name: string; emptyG: number };
  week_plans: { weekStart: DateStr; shoppingDay: DateStr; chosen: boolean; chains: string[] };
  batches: {
    planId: Id;
    recipeId: Id;
    scale: number;
    cookedOn: DateStr | null;
    cookDate: DateStr;
    swaps: Swaps | null;
    swapsFor: string | null;
  };
  meals: {
    planId: Id;
    personId: Id;
    date: DateStr;
    slot: Slot;
    kind: 'batch' | 'eatenOut' | 'skipped';
    batchId: Id | null;
    share: number | null;
    without: Id[] | null;
    kcalAssumed: number | null;
  };
  guest_meals: { planId: Id; date: DateStr; slot: Slot; batchId: Id; servings: number };
  cook_logs: {
    batchId: Id;
    group: string | null;
    cookedOn: DateStr;
    netG: number | null;
    potId: Id | null;
    cooking: Cooking | null;
  };
  list_items: {
    planId: Id | null;
    source: 'plan' | 'manual';
    list: 'week' | 'stockUp';
    part: number;
    ingredientId: Id | null;
    text: string;
    packs: PackCount;
    neededG: number | null;
    dropped: boolean;
    chain: string | null;
    checked: boolean;
    checkedPacks: PackCount | null;
    finished: { trip: number; on: DateStr } | null;
  };
  stock_lots: {
    ingredientId: Id;
    origin: 'entry' | 'bought' | 'split';
    ref: Id;
    number: number;
    fromLot: Id | null;
    gotOn: DateStr;
    packGrams: number;
    place: StockItem['place'];
    movedOn: DateStr | null;
    thawedOn: DateStr | null;
    openedOn: DateStr | null;
    useBy: DateStr | null;
    useByFor: 'closed' | 'opened' | 'frozen' | null;
  };
  stock_moves: {
    lotId: Id;
    kind: 'add' | 'count' | 'use' | 'waste' | 'split';
    ref: Id;
    op: Id;
    toLot: Id | null;
    grams: number;
    rough: boolean;
  };
  household_items: {
    text: string;
    place: StockItem['place'];
    level: StockItem['level'];
    useBy: DateStr | null;
    grams: number | null;
    thrownOn: DateStr | null;
    madeOf: { recipeId: Id; swaps: Swaps } | null;
  };
  receipts: {
    chain: string;
    boughtOn: DateStr;
    totalCents: number;
    state: 'draft' | 'done';
    slipKey: string | null;
    distinct: boolean;
    planId: Id | null;
    trip: number | null;
  };
  receipt_lines: {
    receiptId: Id;
    kind: ReceiptLine['kind'];
    text: string;
    packs: number;
    packGrams: number | null;
    loose: boolean;
    cents: number;
    priceFrom: ReceiptLine['priceFrom'];
    promo: boolean;
    usualCents: number | null;
    forLineId: Id | null;
    ingredientId: Id | null;
    titleKey: string | null;
    listItemId: Id | null;
    toStock: boolean;
  };
  price_points: {
    chain: string;
    ingredientId: Id;
    seenOn: DateStr;
    source: PricePoint['source'];
    ref: Id;
    packGrams: number;
    packCount: number;
    loose: boolean;
    organic: boolean;
    priceCents: number;
    promo: boolean;
    titleKey: string | null;
  };
  match_decisions: {
    chain: string;
    titleKey: string;
    ingredientIds: Id[];
    verdict: 'is' | 'never';
    decidedBy: Id | null;
    centsPerKg: number | null;
  };
  manual_offers: OfferColumns;
  manual_coverage: {
    chain: string;
    validOn: DateStr;
    status: OfferCoverage['status'];
    confirmed: boolean;
    checkedAt: string;
  };
  offers: OfferColumns & { withdrawn: boolean };
  offer_coverage: {
    chain: string;
    validOn: DateStr;
    status: OfferCoverage['status'];
    checkedAt: string | null;
  };
  shop_prices: Pick<OfferColumns, 'chain' | 'title' | 'brand' | 'priceCents' | 'pack' | 'packCount'> &
    Pick<OfferColumns, 'packText' | 'hints' | 'fatPercent'> & { articleNo: string; seenOn: DateStr };
  offer_sources: {
    chain: string;
    state: OfferSource['state'];
    reason: string | null;
    lastTry: string | null;
    lastGood: string | null;
    foodCount: number | null;
    failures: number;
    robotsAt: string | null;
  };

  // WP12
  own_recipes: {
    copiedFrom: Id | null;
    title: unknown;
    steps: unknown;
    notes: string | null;
    prepAhead: unknown;
    slots: Slot[];
    cuisine: 'german' | 'persian' | 'other';
    minutes: unknown;
    leftovers: unknown;
    currentVersion: Id | null;
    draft: unknown;
    status: 'draft' | 'ready' | 'retired';
  };
  own_recipe_versions: {
    rootId: Id;
    parentId: Id | null;
    items: unknown;
    servingsTyped: number | null;
    cupMl: number | null;
  };
  own_recipe_marks: { rootId: Id; itemKey: string; raw: boolean | null; plate: boolean | null };
  own_ingredients: { content: unknown; status: string };
  // WP15
  barcodes: {
    code: string;
    target: 'ingredient' | 'note' | 'none';
    ingredientId: Id | null;
    noteText: string | null;
    packGrams: number | null;
    label: string | null;
    place: StockItem['place'] | null;
    labelsAbsent: Label[];
  };
  // WP8
  not_sold: { chain: string; ingredientId: Id; setOn: DateStr };
  // WP10
  accepted_weeks: { planId: Id; choices: unknown; totals: unknown; usual: unknown; acceptedAt: string };
  trip_predictions: {
    planId: Id;
    chain: string;
    trip: number;
    lines: TripPrediction['lines'];
    frozenAt: string;
  };
  trial_entries: { kind: string; date: DateStr; ref: string; data: unknown };
  // WP13
  weight_entries: { personId: Id; date: DateStr; kg: number | null };
  weight_prefs: {
    personId: Id;
    enabled: boolean | null;
    adviceOn: boolean | null;
    heightCm: number | null;
    restartOn: DateStr | null;
    declinedOn: DateStr | null;
    checkedKg: number | null;
    checkedOn: DateStr | null;
    hiddenTooFastUntil: DateStr | null;
    hiddenFallingUntil: DateStr | null;
    hiddenUnplannedUntil: DateStr | null;
    hiddenUnderweightUntil: DateStr | null;
  };
  weight_goals: { personId: Id; date: DateStr; goal: 'none' | 'lose' | 'hold' | 'gain' | null };
  target_notes: {
    personId: Id;
    date: DateStr;
    dailyKcal: number | null;
    bufferKcal: number | null;
    acceptedFrom: number | null;
    answer: 'accepted' | 'seen' | null;
  };
  ratings: { personId: Id; recipeId: Id; value: -1 | 0 | 1; ratedOn: DateStr };
}

export type TableName = keyof Rows;
export type Row<T extends TableName> = Rows[T] & { id: Id };

type Column<T extends TableName> = keyof Rows[T] & string;
type IdColumns<T extends TableName> =
  readonly Column<T>[] | null | ((row: Record<string, unknown>) => readonly Column<T>[] | null);

export interface TableDef<T extends TableName> {
  /** Parents have lower numbers than their children: a push goes in this order. */
  position: number;
  /** Never change after the row is created. */
  fixed: readonly Column<T>[];
  /** What merges together. Every table also has the group `life` (`deleted`). */
  groups: Record<string, readonly Column<T>[]>;
  /** Who reads it; 'owner' and 'shareable' rows belong to one person. */
  read: 'household' | 'shareable' | 'owner';
  /** Only the person in `personId` writes a row. */
  owner: boolean;
  writer: 'people' | 'server';
  /** The columns that name a row; null = a random id. */
  id: IdColumns<T>;
  /** Removing also empties the content. */
  erase?: true;
  /** A new row's fields get the lowest stamp, and creating it again changes nothing. */
  createdLowest?: true;
  /** Undoing the step that created a row leaves the row. */
  keepOnUndo?: true;
}

type Options<T extends TableName> = Partial<Omit<TableDef<T>, 'position' | 'fixed' | 'groups' | 'id'>>;

function table<T extends TableName>(
  position: number,
  fixed: readonly Column<T>[],
  groups: TableDef<T>['groups'],
  id: IdColumns<T>,
  options: Options<T> = {},
): TableDef<T> {
  return { position, fixed, groups, id, read: 'household', owner: false, writer: 'people', ...options };
}

const offerColumns = [
  'title',
  'brand',
  'priceCents',
  'usualCents',
  'pack',
  'packCount',
  'packText',
  'articleNo',
  'hints',
  'fatPercent',
  'validFrom',
  'validTo',
  'validToAssumed',
  'condition',
  'source',
  'fetchedAt',
] as const;

const server = { writer: 'server' } as const;
const own = { read: 'owner', owner: true, erase: true } as const;

export const TABLES: { [T in TableName]: TableDef<T> } = {
  people: table(
    10,
    ['position'],
    {
      name: ['displayName'],
      language: ['language'],
      target: ['dailyKcal', 'proteinMinG', 'slotShares'],
      buffer: ['bufferKcal'],
      rules: ['rulesAnswered'],
      milk: ['milk', 'milkFine'],
    },
    ['position'],
  ),
  // Rows the server makes carry ids of its own, so no derived id is given here.
  person_shares: table(11, ['personId', 'tableName'], { share: ['shared'] }, null, server),
  exclusions: table(20, ['personId', 'kind', 'ref'], {}, ['personId', 'kind', 'ref']),
  avoids: table(21, ['personId', 'kind', 'ref'], { when: ['when'] }, ['personId', 'kind', 'ref']),
  usual_meals: table(22, ['personId', 'slot'], { usual: ['recipeId', 'servings'] }, ['personId', 'slot']),
  settings: table(23, ['key'], { value: ['value'] }, ['key']),
  chains: table(
    24,
    ['slug'],
    {
      name: ['name'],
      enabled: ['enabled'],
      branch: ['branchCode', 'reader'],
      cards: ['hasCard', 'hasApp'],
      resumed: ['resumedAt'],
    },
    ['slug'],
  ),
  pots: table(25, [], { name: ['name'], weight: ['emptyG'] }, null),
  week_plans: table(
    30,
    ['weekStart'],
    { shoppingDay: ['shoppingDay'], chosen: ['chosen'], chains: ['chains'] },
    null,
  ),
  batches: table(
    31,
    ['planId'],
    { what: ['recipeId', 'scale', 'cookedOn', 'swaps', 'swapsFor'], when: ['cookDate'] },
    null,
  ),
  meals: table(
    32,
    ['planId', 'personId', 'date', 'slot'],
    { choice: ['kind', 'batchId', 'share', 'without', 'kcalAssumed'] },
    ['planId', 'personId', 'date', 'slot'],
  ),
  guest_meals: table(33, ['planId', 'date', 'slot', 'batchId'], { servings: ['servings'] }, [
    'planId',
    'date',
    'slot',
    'batchId',
  ]),
  cook_logs: table(34, ['batchId', 'group'], { log: ['cookedOn', 'netG', 'potId', 'cooking'] }, [
    'batchId',
    'group',
  ]),
  list_items: table(
    35,
    ['planId', 'source', 'list', 'part'],
    {
      what: ['ingredientId', 'text', 'packs', 'neededG', 'dropped'],
      chain: ['chain'],
      checked: ['checked', 'checkedPacks'],
      finished: ['finished'],
    },
    // Calculated rows: the same on both phones. Rows typed by hand are their own.
    (row) => (row.source === 'plan' ? ['planId', 'list', 'ingredientId', 'part'] : null),
  ),
  stock_lots: table(
    40,
    ['ingredientId', 'origin', 'ref', 'number', 'fromLot', 'gotOn', 'packGrams'],
    {
      place: ['place', 'movedOn'],
      thawed: ['thawedOn'],
      opened: ['openedOn'],
      useBy: ['useBy', 'useByFor'],
    },
    (row) =>
      row.origin === 'split' ? ['ref', 'ingredientId'] : ['ref', 'ingredientId', 'packGrams', 'number'],
    { createdLowest: true, keepOnUndo: true },
  ),
  stock_moves: table(41, ['lotId', 'kind', 'ref', 'op', 'toLot'], { amount: ['grams', 'rough'] }, [
    'lotId',
    'kind',
    'ref',
    'op',
  ]),
  household_items: table(
    42,
    [],
    {
      text: ['text'],
      place: ['place'],
      level: ['level'],
      useBy: ['useBy'],
      grams: ['grams'],
      thrown: ['thrownOn'],
      madeOf: ['madeOf'],
    },
    null,
  ),
  receipts: table(
    50,
    [],
    {
      slip: ['chain', 'boughtOn', 'totalCents'],
      state: ['state', 'slipKey'],
      distinct: ['distinct'],
      trip: ['planId', 'trip'],
    },
    null,
  ),
  receipt_lines: table(
    51,
    ['receiptId'],
    {
      line: [
        'kind',
        'text',
        'packs',
        'packGrams',
        'loose',
        'cents',
        'priceFrom',
        'promo',
        'usualCents',
        'forLineId',
      ],
      match: ['ingredientId', 'titleKey', 'listItemId'],
      stock: ['toStock'],
    },
    null,
  ),
  price_points: table(
    52,
    ['chain', 'ingredientId', 'seenOn', 'source', 'ref'],
    { price: ['packGrams', 'packCount', 'loose', 'organic', 'priceCents', 'promo', 'titleKey'] },
    ['source', 'ref', 'ingredientId'],
  ),
  match_decisions: table(
    53,
    ['chain', 'titleKey'],
    { decision: ['ingredientIds', 'verdict', 'decidedBy', 'centsPerKg'] },
    ['chain', 'titleKey'],
  ),
  manual_offers: table(54, [], { offer: ['chain', ...offerColumns] }, null),
  manual_coverage: table(55, ['chain', 'validOn'], { coverage: ['status', 'confirmed', 'checkedAt'] }, [
    'chain',
    'validOn',
  ]),
  offers: table(90, ['chain'], { offer: [...offerColumns, 'withdrawn'] }, null, server),
  offer_coverage: table(91, ['chain', 'validOn'], { coverage: ['status', 'checkedAt'] }, null, server),
  offer_sources: table(
    92,
    ['chain'],
    { source: ['state', 'reason', 'lastTry', 'lastGood', 'foodCount', 'failures', 'robotsAt'] },
    null,
    server,
  ),

  shop_prices: table(
    93,
    ['chain'],
    {
      price: [
        'articleNo',
        'title',
        'brand',
        'priceCents',
        'pack',
        'packCount',
        'packText',
        'hints',
        'fatPercent',
        'seenOn',
      ],
    },
    null,
    server,
  ),

  own_recipes: table(
    60,
    ['copiedFrom'],
    {
      title: ['title'],
      text: ['steps', 'notes', 'prepAhead'],
      facts: ['slots', 'cuisine', 'minutes', 'leftovers'],
      version: ['currentVersion'],
      draft: ['draft'],
      status: ['status'],
    },
    null,
  ),
  own_recipe_versions: table(61, ['rootId', 'parentId', 'items', 'servingsTyped', 'cupMl'], {}, null),
  own_recipe_marks: table(62, ['rootId', 'itemKey'], { marks: ['raw', 'plate'] }, ['rootId', 'itemKey']),
  own_ingredients: table(63, [], { content: ['content'], status: ['status'] }, null),
  barcodes: table(
    70,
    ['code'],
    {
      target: ['target', 'ingredientId', 'noteText'],
      pack: ['packGrams'],
      label: ['label'],
      place: ['place'],
      labelsAbsent: ['labelsAbsent'],
    },
    ['code'],
  ),
  not_sold: table(71, ['chain', 'ingredientId'], { setOn: ['setOn'] }, ['chain', 'ingredientId']),
  accepted_weeks: table(72, ['planId'], { accepted: ['choices', 'totals', 'usual', 'acceptedAt'] }, [
    'planId',
  ]),
  trip_predictions: table(73, ['planId', 'chain', 'trip', 'lines', 'frozenAt'], {}, [
    'planId',
    'chain',
    'trip',
  ]),
  trial_entries: table(74, ['kind', 'date', 'ref'], { data: ['data'] }, ['kind', 'date', 'ref'], {
    erase: true,
  }),
  weight_entries: table(80, ['personId', 'date'], { kg: ['kg'] }, ['personId', 'date'], {
    ...own,
    read: 'shareable',
  }),
  weight_prefs: table(
    81,
    ['personId'],
    {
      enabled: ['enabled'],
      adviceOn: ['adviceOn'],
      height: ['heightCm'],
      restart: ['restartOn'],
      declined: ['declinedOn'],
      checked: ['checkedKg', 'checkedOn'], // one weight and its day, never of two checks
      hiddenTooFast: ['hiddenTooFastUntil'],
      hiddenFalling: ['hiddenFallingUntil'],
      hiddenUnplanned: ['hiddenUnplannedUntil'],
      hiddenUnderweight: ['hiddenUnderweightUntil'],
    },
    ['personId'],
    own,
  ),
  weight_goals: table(82, ['personId', 'date'], { goal: ['goal'] }, ['personId', 'date'], own),
  target_notes: table(
    83,
    ['personId', 'date'],
    { numbers: ['dailyKcal', 'bufferKcal', 'acceptedFrom'], answer: ['answer'] },
    ['personId', 'date'],
    own,
  ),
  ratings: table(84, ['personId', 'recipeId'], { rating: ['value', 'ratedOn'] }, ['personId', 'recipeId'], {
    owner: true,
  }),
};

/** The field of SyncData each table feeds. A table without one does not compile. */
export const FIELDS = {
  people: 'people',
  person_shares: 'shares',
  exclusions: 'people',
  avoids: 'people',
  usual_meals: 'people',
  settings: 'settings',
  chains: 'shops',
  pots: 'pots',
  week_plans: 'plans',
  batches: 'plans',
  meals: 'plans',
  guest_meals: 'plans',
  cook_logs: 'cookLogs',
  list_items: 'list',
  stock_lots: 'lots',
  stock_moves: 'moves',
  household_items: 'householdItems',
  receipts: 'receipts',
  receipt_lines: 'receipts',
  price_points: 'pricePoints',
  match_decisions: 'decisions',
  manual_offers: 'offers',
  manual_coverage: 'typedCoverage',
  offers: 'offers',
  offer_coverage: 'coverage',
  offer_sources: 'sources',
  shop_prices: 'shopPrices',
  own_recipes: 'own',
  own_recipe_versions: 'own',
  own_recipe_marks: 'own',
  own_ingredients: 'own',
  barcodes: 'barcodes',
  not_sold: 'notSold',
  accepted_weeks: 'acceptedWeeks',
  trip_predictions: 'predictions',
  trial_entries: 'trialEntries',
  weight_entries: 'weight',
  weight_prefs: 'weightPrefs',
  weight_goals: 'weightGoals',
  target_notes: 'targetNotes',
  ratings: 'ratings',
} as const satisfies Record<TableName, keyof SyncData>;

/** A table's definition with its columns as plain names, for code that serves every table. */
export function defOf(table: TableName) {
  return TABLES[table] as Omit<TableDef<TableName>, 'fixed' | 'groups' | 'id'> & {
    fixed: readonly string[];
    groups: Record<string, readonly string[]>;
  };
}

/** The columns of a table: the fixed ones and those of the groups, without `id`. */
export function columnsOf(table: TableName): readonly string[] {
  const def = defOf(table);
  return [...def.fixed, ...Object.values(def.groups).flat()];
}

/** All tables, parents first. */
export const TABLE_NAMES = (Object.keys(TABLES) as TableName[]).sort(
  (a, b) => TABLES[a].position - TABLES[b].position,
);

export function isTableName(name: string): name is TableName {
  return Object.hasOwn(TABLES, name);
}

const groupCache = new Map<TableName, Record<string, readonly string[]>>();

/** The merge groups of a table, `life` included. */
export function groupsOf(table: TableName): Record<string, readonly string[]> {
  let groups = groupCache.get(table);
  if (!groups) {
    groups = { ...TABLES[table].groups, life: ['deleted'] };
    groupCache.set(table, groups);
  }
  return groups;
}

/** A column name as the database spells it. */
export function snake(column: string): string {
  return column.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

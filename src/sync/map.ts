// From stored rows to SyncData, everything the screens may read. A field is
// built again only when one of its tables changed, so it keeps its identity.
import { AISLES } from '../data/ingredients/index.ts';
import type {
  Batch,
  Avoid,
  CookLog,
  DateStr,
  Decision,
  HouseholdItem,
  Id,
  Label,
  ListItem,
  Lot,
  Meal,
  Move,
  Offer,
  OfferCoverage,
  OfferSource,
  Person,
  PersonProfile,
  Pot,
  PricePoint,
  Rating,
  Receipt,
  Settings,
  Shop,
  Slot,
  TripPrediction,
  WeekPlan,
  WeightEntry,
} from '../domain/types.ts';
import { milkRules } from '../domain/milk.ts';
import { mealKey } from '../logic/nutrition.ts';
import { asSkipped, withCooking, type Cooking } from './cooking.ts';
import type { StoredRow } from './merge.ts';
import { newer, parseStamp } from './stamp.ts';
import { columnsOf, type Row, type TableName } from './tables.ts';

export interface SyncData {
  me: Id | null;
  people: Person[];
  profiles: PersonProfile[]; // people, exclusions, avoids, usual_meals
  settings: Settings; // defaults filled in
  lookupAsked: boolean; // the row exists
  shops: Shop[];
  pots: Pot[];
  plans: WeekPlan[]; // week_plans, batches, meals, guest_meals
  /** By plan; the higher chosenAt is the newer plan. */
  planInfo: ReadonlyMap<Id, { chains: string[]; chosen: boolean; chosenAt: string | null }>;
  cookLogs: CookLog[];
  list: ListItem[];
  lots: Lot[];
  moves: Move[]; // deleted ones too, marked
  householdItems: HouseholdItem[];
  offers: Offer[]; // offers and manual_offers
  coverage: OfferCoverage[]; // offer_coverage and manual_coverage
  sources: OfferSource[]; // offer_sources and chains
  typedCoverage: {
    chain: string;
    validOn: DateStr;
    status: OfferCoverage['status'];
    confirmed: boolean;
    checkedAt: string;
  }[];
  receipts: Receipt[];
  pricePoints: PricePoint[];
  decisions: ReadonlyMap<string, Decision>; // key `<chain>|<titleKey>`
  notSold: { chain: string; ingredientId: Id; setOn: DateStr }[];
  acceptedWeeks: ReadonlyMap<Id, Row<'accepted_weeks'>>; // by plan
  predictions: TripPrediction[];
  trialEntries: Row<'trial_entries'>[];
  own: {
    recipes: ReadonlyMap<Id, Row<'own_recipes'>>;
    versions: ReadonlyMap<Id, Row<'own_recipe_versions'>>;
    marks: Row<'own_recipe_marks'>[];
    ingredients: ReadonlyMap<Id, Row<'own_ingredients'>>;
  };
  barcodes: ReadonlyMap<string, Row<'barcodes'>>; // by code
  ratings: (Rating & { ratedOn: DateStr })[];
  weight: WeightEntry[]; // own entries, the other person's only while shared
  shares: { personId: Id; shared: boolean }[];
  weightPrefs: Row<'weight_prefs'> | null; // own only, as are the next two
  weightGoals: Row<'weight_goals'>[];
  targetNotes: Row<'target_notes'>[];
  keepsWeight: boolean; // this phone's switch
}

export type StoredTables = ReadonlyMap<string, ReadonlyMap<Id, StoredRow>>;

export interface MapContext {
  me: Id | null;
  keepsWeight: boolean;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A UTC time as ISO text, from milliseconds. */
export function isoTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number, width = 2) => String(n).padStart(width, '0');
  return (
    `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}.${p(d.getUTCMilliseconds(), 3)}Z`
  );
}

const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function berlinDay(ms: number): DateStr {
  const parts = Object.fromEntries(berlin.formatToParts(ms).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** The columns of a row, plus its id: without stamps, household and server columns. */
function columns<T extends TableName>(table: T, row: StoredRow): Row<T> {
  const out: Record<string, unknown> = { id: row.id };
  for (const column of columnsOf(table)) out[column] = row[column] ?? null;
  return out as unknown as Row<T>;
}

/** The rows of a table that are not deleted, sorted by id. */
function live<T extends TableName>(tables: StoredTables, table: T): Row<T>[] {
  return [...(tables.get(table)?.values() ?? [])]
    .filter((row) => !row.deleted)
    .map((row) => columns(table, row))
    .sort(byId);
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const out = { ...value };
  delete out[key];
  return out;
}

/** Leaves out the fields that are null. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined)) as T;
}

type Build<K extends keyof SyncData> = (tables: StoredTables, context: MapContext) => SyncData[K];
type Field<K extends keyof SyncData> = { from: readonly TableName[]; build: Build<K> };

function people(tables: StoredTables): Person[] {
  const exclusions = live(tables, 'exclusions');
  const avoids = live(tables, 'avoids');
  const usual = live(tables, 'usual_meals');
  return live(tables, 'people').map((row) => {
    const milk = milkRules(row.milk, row.milkFine);
    const mine = <T extends { personId: Id }>(rows: T[]) => rows.filter((r) => r.personId === row.id);
    const slotShares: Record<Slot, number> = row.slotShares ?? {
      breakfast: 0,
      lunch: 0,
      dinner: 0,
      snack: 0,
    };
    return {
      id: row.id,
      dailyKcal: row.dailyKcal ?? 0,
      proteinMinG: row.proteinMinG ?? 0,
      bufferKcal: row.bufferKcal ?? 0,
      slotShares,
      excludedLabels: [
        // A phone may still hold such a row from before "no milk at all" was the answer.
        ...mine(exclusions)
          .filter((e) => e.kind === 'label' && e.ref !== 'lactose')
          .map((e) => e.ref as Label),
        // "No milk at all" is the answer about milk, not a row of its own.
        ...(milk.noMilk ? (['lactose'] as const) : []),
      ].sort(),
      excludedRecipes: mine(exclusions)
        .filter((e) => e.kind === 'recipe')
        .map((e) => e.ref)
        .sort(),
      avoids: mine(avoids).map((a): Avoid => ({
        what: a.kind === 'family' ? { family: a.ref } : { ingredientId: a.ref },
        when: a.when,
      })),
      usual: Object.fromEntries(
        mine(usual).map((u) => [u.slot, { recipeId: u.recipeId, servings: u.servings }]),
      ),
      ...(milk.lactoseFree && { lactoseFree: milk.lactoseFree }),
    };
  });
}

function settings(tables: StoredTables): Settings {
  const out: Settings = {
    shoppingWeekday: 6,
    aisleOrder: AISLES.map((a) => a.id),
    holidayRegion: null,
    timeLimits: {},
    monthlyBudgetCents: null,
    secondShopCents: 800,
    spoilWeight: 2,
    freezerWeek: null,
    freezerGrams: 1500,
    usualChain: null,
    receiptPrices: 'predicted',
    onlineLookup: false,
  };
  const values = out as unknown as Record<string, unknown>;
  for (const row of live(tables, 'settings')) {
    if (row.value === null) continue;
    const day = /^timeLimit:([1-7])$/.exec(row.key)?.[1];
    if (day) out.timeLimits[Number(day) as 1] = row.value as number;
    else if (row.key !== 'timeLimits' && Object.hasOwn(out, row.key)) values[row.key] = row.value;
  }
  return out;
}

/**
 * Each cooking writes rows of its own, never shared: its record. Two phones that cook one pot
 * offline leave two, and an Undo takes back only its own. The pot is cooked while one stands.
 */
export const ownCooking = (opId: Id, group: string | null): string => `by|${opId}|${group ?? ''}`;
const OWN_COOKING = /^by\|([^|]*)\|/;
/**
 * "Not quite": a row of its own for each meal of which somebody said that its pot was not cooked.
 * The meal stays as it is stored, and counts as skipped only while no cooking of the pot stands.
 */
export const notCooked = (opId: Id, meal: string): string => `no|${opId}|${meal}`;
const NOT_COOKED = /^no\|[^|]*\|/;

interface CookRecord {
  op: Id;
  rows: Row<'cook_logs'>[];
  cooking: Cooking | null;
  weighed: boolean;
  /** When it was written. */
  at: string;
}

interface Records {
  /** Every step that cooked the pot, taken back or not. */
  ops: Set<Id>;
  /** The one the pot is shown from: a weighed one before an unweighed one, then the latest. */
  standing?: CookRecord;
  /** When the oldest that stands was written. */
  since?: string;
  /** What the record of each cooking that stands says; `null` where it says nothing. */
  said: (Cooking | null)[];
}

/** By batch; a pot without an entry has no record and never had one. */
function recordsOf(tables: StoredTables): Map<Id, Records> {
  const found = new Map<Id, Records>();
  const standing = new Map<string, { batchId: Id; record: CookRecord }>();
  for (const stored of tables.get('cook_logs')?.values() ?? []) {
    const row = columns('cook_logs', stored);
    const op = OWN_COOKING.exec(row.group ?? '')?.[1];
    if (!op) continue;
    const of: Records = found.get(row.batchId) ?? { ops: new Set<Id>(), said: [] };
    found.set(row.batchId, of);
    of.ops.add(op);
    if (stored.deleted) continue;
    const key = `${row.batchId}|${op}`;
    const record = standing.get(key)?.record ?? { op, rows: [], cooking: null, weighed: false, at: '' };
    standing.set(key, { batchId: row.batchId, record });
    record.rows.push(row);
    record.cooking ??= row.cooking;
    record.weighed ||= row.netG !== null;
    if (newer(stored.stamps.log, record.at)) record.at = stored.stamps.log!;
  }
  const beats = (a: CookRecord, b: CookRecord) => (a.weighed === b.weighed ? newer(a.at, b.at) : a.weighed);
  for (const { batchId, record } of standing.values()) {
    const of = found.get(batchId)!;
    of.said.push(record.cooking);
    if (!of.standing || beats(record, of.standing)) of.standing = record;
    if (of.since === undefined || newer(of.since, record.at)) of.since = record.at;
  }
  return found;
}

/**
 * Pots with food used by a cooking that has no record, as an older app makes it: they stay cooked
 * where every record was taken back.
 */
function usedWithout(tables: StoredTables, records: Map<Id, Records>): Set<Id> {
  return new Set(
    live(tables, 'stock_moves').flatMap(({ kind, ref, op }) =>
      kind === 'use' && records.get(ref)?.ops.has(op) === false ? [ref] : [],
    ),
  );
}

/**
 * What the records say was in the pot, each different statement once and in one order: two phones that
 * hold the same records show the same, and a second record that says nothing new changes nothing.
 */
function saidBy(records: (Cooking | null)[]): NonNullable<Batch['records']>['said'] {
  const said = new Map(
    records.map((cooking) => {
      const swaps = cooking?.swaps;
      const one = {
        recipeId: cooking?.recipe,
        swaps: swaps ? Object.fromEntries(Object.entries(swaps).sort()) : undefined,
        ordinary: cooking?.ordinary ? [...cooking.ordinary].sort() : undefined,
      };
      return [JSON.stringify(one), one];
    }),
  );
  return [...said.keys()].sort().map((key) => said.get(key)!);
}

/**
 * The weights of the standing record, and over them what was weighed into the shared rows after
 * the oldest record that stands. A pot without any record has its shared rows only.
 */
function cookLogs(tables: StoredTables): CookLog[] {
  const records = recordsOf(tables);
  const older = usedWithout(tables, records);
  const shared = live(tables, 'cook_logs').filter(
    (l) => !OWN_COOKING.test(l.group ?? '') && !NOT_COOKED.test(l.group ?? ''),
  );
  const found = shared.filter(
    (l) => !records.has(l.batchId) || (!records.get(l.batchId)!.standing && older.has(l.batchId)),
  );
  for (const [batchId, { standing, since }] of records) {
    if (!standing) continue;
    const weights = new Map(
      standing.rows.map((row) => {
        const group = row.group!.replace(OWN_COOKING, '') || null;
        return [group, { ...row, group }];
      }),
    );
    for (const row of shared.filter((l) => l.batchId === batchId && l.netG !== null)) {
      if (newer(tables.get('cook_logs')!.get(row.id)!.stamps.log, since)) weights.set(row.group, row);
    }
    found.push(...weights.values());
  }
  return found.map(({ batchId, group, cookedOn, netG, potId }) => ({
    batchId,
    group,
    cookedOn,
    netGrams: netG,
    potId,
  }));
}

function plans(tables: StoredTables): WeekPlan[] {
  const batches = live(tables, 'batches');
  const meals = live(tables, 'meals');
  const guests = live(tables, 'guest_meals');
  const records = recordsOf(tables);
  const older = usedWithout(tables, records);
  // `cookedOn` alone says it of a pot that an older app cooked.
  const cooked = new Set(
    batches
      .filter((b) => (records.has(b.id) ? records.get(b.id)!.standing || older.has(b.id) : b.cookedOn))
      .map((b) => b.id),
  );
  const said = new Set(
    live(tables, 'cook_logs')
      .filter((l) => NOT_COOKED.test(l.group ?? ''))
      .map((l) => `${l.batchId}|${l.group!.replace(NOT_COOKED, '')}`),
  );
  // "Took the ordinary one" is the one thing that no record takes back: a phone that cooked may
  // not have heard of it, and the warning stays (lactose-free.md, "Sold out"). What else the records
  // say goes along, for the screens to judge with the food data (`asBought`).
  const entered = new Map(batches.map((b) => [b.id, b.ordinary ?? []]));
  const warned = (batch: Batch): Batch => {
    const of = records.get(batch.id);
    if (!of?.standing) return batch;
    const tapped = entered.get(batch.id) ?? [];
    const said = saidBy(of.said);
    const ordinary = [...new Set([...tapped, ...said.flatMap((one) => one.ordinary ?? [])])].sort();
    return { ...batch, ...(ordinary.length > 0 && { ordinary }), records: { tapped, said } };
  };
  // What was said of a pot holds only while it is not cooked: "cooked" wins, in either order.
  const left = (meal: Meal) =>
    meal.kind === 'batch' && !cooked.has(meal.batchId!) && said.has(`${meal.batchId}|${mealKey(meal)}`);
  return live(tables, 'week_plans')
    .map((plan) => ({
      id: plan.id,
      weekStart: plan.weekStart,
      shoppingDay: plan.shoppingDay ?? plan.weekStart,
      batches: batches
        .filter((b) => b.planId === plan.id)
        .map((b) => ({
          id: b.id,
          recipeId: b.recipeId,
          scale: b.scale,
          cookDate: b.cookDate,
          ...(cooked.has(b.id) ? { cooked: true } : {}),
          ...(b.swaps && Object.keys(b.swaps).length > 0 ? { swaps: b.swaps } : {}),
          ...(b.swapsFor ? { swapsFor: b.swapsFor } : {}),
          ...(b.ordinary && b.ordinary.length > 0 ? { ordinary: b.ordinary } : {}),
        })),
      meals: meals
        .filter((m) => m.planId === plan.id)
        .map((m) =>
          defined({
            personId: m.personId,
            date: m.date,
            slot: m.slot,
            kind: m.kind,
            batchId: m.batchId ?? undefined,
            share: m.share ?? undefined,
            without: m.without ?? undefined,
            kcalAssumed: m.kcalAssumed ?? undefined,
          }),
        ),
      guests: guests
        .filter((g) => g.planId === plan.id)
        .map((g) => ({ date: g.date, slot: g.slot, batchId: g.batchId, servings: g.servings })),
    }))
    .map((plan) => {
      const meals = plan.meals.map((m) => (left(m) ? asSkipped(m) : m));
      const cooked = plan.batches.reduce<WeekPlan>(
        (shown, { id }) => {
          const cooking = records.get(id)?.standing?.cooking;
          return cooking ? withCooking(shown, id, cooking) : shown;
        },
        { ...plan, meals },
      );
      return { ...cooked, batches: cooked.batches.map(warned) };
    })
    .sort((a, b) => (a.weekStart < b.weekStart ? -1 : a.weekStart > b.weekStart ? 1 : byId(a, b)));
}

function planInfo(tables: StoredTables): SyncData['planInfo'] {
  return new Map(
    live(tables, 'week_plans').map((plan) => {
      const chosen = plan.chosen === true;
      const stamp = parseStamp(tables.get('week_plans')?.get(plan.id)?.stamps.chosen);
      return [
        plan.id,
        { chains: plan.chains ?? [], chosen, chosenAt: chosen && stamp ? isoTime(stamp.ms) : null },
      ];
    }),
  );
}

function moves(tables: StoredTables): Move[] {
  const records = recordsOf(tables);
  // Of a pot only the food of the standing record counts, also where two phones cooked it. Where
  // none stands, a use of one that was taken back does not count either.
  const rows = [...(tables.get('stock_moves')?.values() ?? [])].filter((row) => {
    const { kind, ref, op } = columns('stock_moves', row);
    const of = kind === 'use' ? records.get(ref) : undefined;
    return !of || (of.standing ? of.standing.op === op : !of.ops.has(op));
  });
  return rows.sort(byId).map((row) => {
    const m = columns('stock_moves', row);
    const text = row.stamps.amount ?? row.stamps.life ?? '';
    const stamp = parseStamp(text);
    return {
      id: m.id,
      lotId: m.lotId,
      kind: m.kind,
      ref: m.ref,
      op: m.op,
      toLot: m.toLot,
      grams: m.grams ?? 0,
      rough: m.rough ?? false,
      deleted: row.deleted,
      stamp: text.slice(2), // no rank
      on: berlinDay(stamp?.ms ?? 0),
      device: stamp?.device ?? '',
    };
  });
}

function offers(tables: StoredTables): Offer[] {
  const offer = (row: Row<'manual_offers'>, source: Offer['source']): Offer => ({
    id: row.id,
    chain: row.chain,
    title: row.title,
    ...defined({ brand: row.brand ?? undefined }),
    priceCents: row.priceCents,
    usualCents: row.usualCents,
    pack: row.pack,
    packCount: row.packCount ?? 1,
    packText: row.packText ?? '',
    ...defined({ articleNo: row.articleNo ?? undefined }),
    hints: row.hints ?? [],
    ...defined({ fatPercent: row.fatPercent ?? undefined }),
    validFrom: row.validFrom,
    validTo: row.validTo,
    validToAssumed: row.validToAssumed ?? false,
    condition: row.condition ?? 'none',
    source,
    fetchedAt: row.fetchedAt,
  });
  return [
    ...live(tables, 'offers')
      .filter((row) => !row.withdrawn)
      .map((row) => offer(row, 'auto')),
    ...live(tables, 'manual_offers').map((row) => offer(row, 'manual')),
  ].sort(byId);
}

const RANK = { complete: 2, partial: 1, unchecked: 0 } as const;

/** The better of both. Typed offers alone are at most `partial` until confirmed. */
function coverage(tables: StoredTables): OfferCoverage[] {
  const best = new Map<string, OfferCoverage>();
  const add = (c: OfferCoverage) => {
    const key = `${c.chain}|${c.validOn}`;
    const old = best.get(key);
    if (!old || RANK[c.status] > RANK[old.status]) best.set(key, c);
  };
  for (const c of live(tables, 'offer_coverage')) {
    add({ chain: c.chain, validOn: c.validOn, status: c.status, checkedAt: c.checkedAt });
  }
  for (const c of live(tables, 'manual_coverage')) {
    const status = !c.confirmed && c.status === 'complete' ? 'partial' : c.status;
    add({ chain: c.chain, validOn: c.validOn, status, checkedAt: c.checkedAt });
  }
  return [...best.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, c]) => c);
}

function sources(tables: StoredTables): OfferSource[] {
  const states = live(tables, 'offer_sources');
  return live(tables, 'chains').map((chain) => {
    const state = states.find((s) => s.chain === chain.slug);
    // A refusal switches the shop off until a person turns it on again.
    const refused = state?.state === 'refused' && !((chain.resumedAt ?? '') > (state.lastTry ?? ''));
    return {
      chain: chain.slug,
      mode: chain.reader === 'auto' ? 'auto' : 'manual',
      enabled: (chain.enabled ?? false) && !refused,
      branchCode: chain.branchCode,
      state: state?.state ?? 'never',
      reason: state?.reason ?? null,
      lastTry: state?.lastTry ?? null,
      lastGood: state?.lastGood ?? null,
      foodCount: state?.foodCount ?? null,
    };
  });
}

function receipts(tables: StoredTables): Receipt[] {
  const lines = live(tables, 'receipt_lines');
  return live(tables, 'receipts').map((r) => ({
    id: r.id,
    chain: r.chain,
    date: r.boughtOn,
    totalCents: r.totalCents,
    planId: r.planId,
    trip: r.trip,
    state: r.state ?? 'draft',
    slipKey: r.slipKey,
    distinct: r.distinct ?? false,
    lines: lines
      .filter((line) => line.receiptId === r.id)
      .map((line) => without(line, 'receiptId'))
      .map((line) => ({ ...line, toStock: line.toStock ?? false })),
  }));
}

/** Weight is shown for this person and for whoever shares it. */
function weight(tables: StoredTables, context: MapContext): WeightEntry[] {
  if (!context.keepsWeight) return [];
  const shared = new Set(
    live(tables, 'person_shares')
      .filter((s) => s.shared && s.tableName === 'weight_entries')
      .map((s) => s.personId),
  );
  return live(tables, 'weight_entries')
    .filter((w) => w.personId === context.me || shared.has(w.personId))
    .flatMap((w) => (w.kg === null ? [] : [{ personId: w.personId, date: w.date, kg: w.kg }]));
}

const ownRows = <T extends 'weight_prefs' | 'weight_goals' | 'target_notes'>(
  tables: StoredTables,
  table: T,
  me: Id | null,
) => live(tables, table).filter((row) => row.personId === me);

const byKey = <T extends { id: Id }>(rows: T[], key: (row: T) => string = (row) => row.id) =>
  new Map(rows.map((row) => [key(row), row]));

export const SYNC_FIELDS: { [K in keyof SyncData]: Field<K> } = {
  me: { from: [], build: (_, context) => context.me },
  people: { from: ['people', 'exclusions', 'avoids', 'usual_meals'], build: people },
  profiles: {
    from: ['people'],
    build: (tables) =>
      live(tables, 'people').map((p) => ({
        personId: p.id,
        displayName: p.displayName ?? '',
        language: p.language ?? 'en',
        rulesAnswered: p.rulesAnswered ?? false,
        ...(p.milk && { milk: p.milk }),
      })),
  },
  settings: { from: ['settings'], build: settings },
  lookupAsked: {
    from: ['settings'],
    build: (tables) => live(tables, 'settings').some((row) => row.key === 'onlineLookup'),
  },
  shops: {
    from: ['chains'],
    build: (tables) =>
      live(tables, 'chains').map((c) => ({
        chain: c.slug,
        name: c.name ?? c.slug,
        isOn: c.enabled ?? false,
        hasCard: c.hasCard ?? false,
        hasApp: c.hasApp ?? false,
      })),
  },
  pots: {
    from: ['pots'],
    build: (tables) =>
      live(tables, 'pots').map((p) => ({ id: p.id, name: p.name ?? '', emptyGrams: p.emptyG ?? 0 })),
  },
  plans: {
    from: ['week_plans', 'batches', 'meals', 'guest_meals', 'cook_logs', 'stock_moves'],
    build: plans,
  },
  planInfo: { from: ['week_plans'], build: planInfo },
  cookLogs: { from: ['cook_logs', 'stock_moves'], build: cookLogs },
  list: {
    from: ['list_items'],
    build: (tables) =>
      live(tables, 'list_items')
        // A dropped row that was ticked stays: it was bought.
        .filter((i) => !i.dropped || i.checked)
        .map((i) => ({
          id: i.id,
          ingredientId: i.ingredientId,
          text: i.text ?? '',
          packs: i.packs ?? [],
          chain: i.chain,
          list: i.list,
          checked: i.checked ?? false,
          checkedPacks: i.checkedPacks,
          finished: i.finished,
          part: i.part,
          neededGrams: i.neededG,
          source: i.source,
          weekPlanId: i.planId,
        })),
  },
  lots: {
    from: ['stock_lots'],
    build: (tables) =>
      live(tables, 'stock_lots').map((l) => ({
        id: l.id,
        ingredientId: l.ingredientId,
        origin: l.origin,
        ref: l.ref,
        fromLot: l.fromLot,
        gotOn: l.gotOn,
        packGrams: l.packGrams,
        place: l.place,
        movedOn: l.movedOn,
        thawedOn: l.thawedOn,
        openedOn: l.openedOn,
        useBy: l.useBy,
        useByFor: l.useByFor,
      })),
  },
  moves: { from: ['stock_moves', 'cook_logs'], build: moves },
  householdItems: {
    from: ['household_items'],
    build: (tables) =>
      live(tables, 'household_items').map((i) => ({
        id: i.id,
        text: i.text ?? '',
        place: i.place ?? 'cupboard',
        level: i.level ?? 'exact',
        useBy: i.useBy,
        ...defined({
          grams: i.grams ?? undefined,
          thrownOn: i.thrownOn ?? undefined,
          madeOf: i.madeOf ?? undefined,
        }),
      })),
  },
  offers: { from: ['offers', 'manual_offers'], build: offers },
  coverage: { from: ['offer_coverage', 'manual_coverage'], build: coverage },
  sources: { from: ['offer_sources', 'chains'], build: sources },
  typedCoverage: {
    from: ['manual_coverage'],
    build: (tables) =>
      live(tables, 'manual_coverage').map((c) => ({
        chain: c.chain,
        validOn: c.validOn,
        status: c.status,
        confirmed: c.confirmed ?? false,
        checkedAt: c.checkedAt,
      })),
  },
  receipts: { from: ['receipts', 'receipt_lines'], build: receipts },
  pricePoints: {
    from: ['price_points'],
    build: (tables) => live(tables, 'price_points').map((point) => without(point, 'id')),
  },
  decisions: {
    from: ['match_decisions'],
    build: (tables) =>
      new Map(
        live(tables, 'match_decisions').map((d) => [
          `${d.chain}|${d.titleKey}`,
          { verdict: d.verdict, ingredientIds: d.ingredientIds ?? [], centsPerKg: d.centsPerKg },
        ]),
      ),
  },
  notSold: {
    from: ['not_sold'],
    build: (tables) =>
      live(tables, 'not_sold').map((n) => ({ chain: n.chain, ingredientId: n.ingredientId, setOn: n.setOn })),
  },
  acceptedWeeks: {
    from: ['accepted_weeks'],
    build: (tables) => byKey(live(tables, 'accepted_weeks'), (row) => row.planId),
  },
  predictions: { from: ['trip_predictions'], build: (tables) => live(tables, 'trip_predictions') },
  trialEntries: { from: ['trial_entries'], build: (tables) => live(tables, 'trial_entries') },
  own: {
    from: ['own_recipes', 'own_recipe_versions', 'own_recipe_marks', 'own_ingredients'],
    build: (tables) => ({
      recipes: byKey(live(tables, 'own_recipes')),
      versions: byKey(live(tables, 'own_recipe_versions')),
      marks: live(tables, 'own_recipe_marks'),
      ingredients: byKey(live(tables, 'own_ingredients')),
    }),
  },
  barcodes: { from: ['barcodes'], build: (tables) => byKey(live(tables, 'barcodes'), (row) => row.code) },
  ratings: {
    from: ['ratings'],
    build: (tables) =>
      live(tables, 'ratings').map((r) => ({
        personId: r.personId,
        recipeId: r.recipeId,
        value: r.value,
        ratedOn: r.ratedOn,
      })),
  },
  weight: { from: ['weight_entries', 'person_shares'], build: weight },
  shares: {
    from: ['person_shares'],
    build: (tables) =>
      live(tables, 'person_shares')
        .filter((s) => s.tableName === 'weight_entries')
        .map((s) => ({ personId: s.personId, shared: s.shared })),
  },
  weightPrefs: {
    from: ['weight_prefs'],
    build: (tables, context) => ownRows(tables, 'weight_prefs', context.me)[0] ?? null,
  },
  weightGoals: {
    from: ['weight_goals'],
    build: (tables, context) => ownRows(tables, 'weight_goals', context.me),
  },
  targetNotes: {
    from: ['target_notes'],
    build: (tables, context) => ownRows(tables, 'target_notes', context.me),
  },
  keepsWeight: { from: [], build: (_, context) => context.keepsWeight },
};

/**
 * The snapshot of these rows. With `previous` and the tables that changed since,
 * untouched fields are taken over; without them everything is built.
 */
export function toSyncData(
  tables: StoredTables,
  context: MapContext,
  previous?: SyncData,
  changed?: ReadonlySet<string>,
): SyncData {
  const stale =
    !previous || !changed || previous.me !== context.me || previous.keepsWeight !== context.keepsWeight;
  const out = {} as Record<string, unknown>;
  for (const [name, field] of Object.entries(SYNC_FIELDS) as [keyof SyncData, Field<keyof SyncData>][]) {
    out[name] =
      stale || field.from.some((table) => changed.has(table)) ? field.build(tables, context) : previous[name];
  }
  return out as unknown as SyncData;
}

/** What the products of the pots follow from, of rows as an edit has left them. */
export function potsView(
  rows: (table: TableName) => readonly StoredRow[],
): Pick<SyncData, 'plans' | 'planInfo' | 'people'> {
  const { plans, planInfo, people } = SYNC_FIELDS;
  const from = [...plans.from, ...planInfo.from, ...people.from];
  const tables = new Map(from.map((table) => [table, new Map(rows(table).map((row) => [row.id, row]))]));
  const context = { me: null, keepsWeight: false };
  return {
    plans: plans.build(tables, context),
    planInfo: planInfo.build(tables, context),
    people: people.build(tables, context),
  };
}

/** Two chosen plans for one week: both are kept until a person chooses. */
export function planConflicts(tables: StoredTables): { weekStart: DateStr; planIds: Id[] }[] {
  const weeks = new Map<DateStr, Id[]>();
  for (const plan of live(tables, 'week_plans')) {
    if (plan.chosen) weeks.set(plan.weekStart, [...(weeks.get(plan.weekStart) ?? []), plan.id]);
  }
  return [...weeks]
    .filter(([, planIds]) => planIds.length > 1)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([weekStart, planIds]) => ({ weekStart, planIds }));
}

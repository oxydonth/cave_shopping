// The shopping list out of the plan (docs/plans/WP-6.md, "List"). Pure: the port runs
// `deriveAll` after every change and stores the result with `writeList`, as the app's
// own writes, so they never beat what a person did.
//
// Amounts are bought weight, as `allocate` gives them: nothing is converted here.
import type {
  DateStr,
  Id,
  Ingredient,
  ListItem,
  Need,
  Recipe,
  StockItem,
  WeekPlan,
} from '../../domain/types.ts';
// Not from the index: that would put the whole sync engine into the release.
import { rowId } from '../../sync/ids.ts';
import type { Tx } from '../../sync/index.ts';
import type { SyncData } from '../contract.ts';
import type { ShopChoice } from '../port.ts';
import {
  allocate,
  isKnown,
  potOf,
  stockAfterShopping,
  toPacks,
  unknownDishes,
  type UnknownDish,
} from './logic.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;
type ListName = ListItem['list'];
/** WP4 says how much of a need an older plan left for this plan's trip. */
type Allocated = Need & { takenOverGrams?: number };

export interface ListChanges {
  put: ListItem[];
  remove: Id[];
  /**
   * Dishes still to be cooked that this phone does not know, if there are any: the list may lack their
   * food. Rows that another phone wrote for them stay.
   */
  unknown?: UnknownDish[];
}

/** Less than this is not missing: the rest of adding fractions of grams. */
const NEARLY = 0.5;

const gramsOf = (packs: ListItem['packs']) => packs.reduce((sum, p) => sum + p.grams * p.count, 0);
/** What was really taken, or what the row asks for. */
export const packsOf = (row: ListItem): ListItem['packs'] =>
  (row.checked ? row.checkedPacks : null) ?? row.packs;
/** Still to buy. */
const isOpen = (row: ListItem) => !row.checked && !row.finished;

/** Grams of one food in the trolley: ticked and not yet put away. */
function inTrolley(rows: ListItem[], planId: Id, list: ListName, ingredientId: Id): number {
  return rows
    .filter(
      (r) =>
        r.weekPlanId === planId &&
        r.list === list &&
        r.ingredientId === ingredientId &&
        r.source === 'plan' &&
        r.checked &&
        !r.finished,
    )
    .reduce((sum, r) => sum + gramsOf(packsOf(r)), 0);
}

/**
 * A speciality item taken along on this trip ("Add to this trip") is a row of its own
 * on the week's list: the column `list` of a row never changes.
 */
export const takenAlong = (rows: ListItem[], planId: Id | null, ingredientId: Id): ListItem[] =>
  rows.filter(
    (r) =>
      r.source === 'manual' &&
      r.list === 'week' &&
      r.weekPlanId === planId &&
      r.ingredientId === ingredientId &&
      !r.finished,
  );

function samePacks(a: ListItem['packs'], b: ListItem['packs']): boolean {
  const key = (packs: ListItem['packs']) =>
    packs
      .map((p) => `${p.count}x${Math.round(p.grams * 100)}`)
      .sort()
      .join(' ');
  return key(a) === key(b);
}

/**
 * The rows of one plan, on both lists. `open` holds the other plans that still have
 * uncooked dishes; `rows` is the whole list, so that ticked food is not asked for again.
 * Rows typed by hand and ticked or finished rows are never touched. Beside a dish that this
 * phone does not know no row goes or asks for less: it may be there for that dish.
 */
export function deriveList(
  plan: WeekPlan,
  open: WeekPlan[],
  rows: ListItem[],
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  choice: ShopChoice | null,
): ListChanges {
  const all = [...open.filter((p) => p.id !== plan.id), plan];
  const unknown = unknownDishes(all, recipes, ingredients, today);
  const needsOf = (of: WeekPlan): Allocated[] =>
    allocate(of, stock, recipes, ingredients, today, { open: all.filter((p) => p.id !== of.id) }).needs;

  const key = (list: ListName, ingredientId: Id) => `${list}|${ingredientId}`;
  const wanted = new Map<string, Allocated>(
    needsOf(plan).map((need) => [key(need.refill ? 'stockUp' : 'week', need.ingredientId), need]),
  );

  // From the next plan's shopping day on, what that trip brings for this plan is on the
  // next plan's list, and only there.
  const next = all
    .filter((p) => p.shoppingDay > plan.shoppingDay)
    .sort((a, b) => a.shoppingDay.localeCompare(b.shoppingDay))[0];
  if (next && next.shoppingDay <= today) {
    for (const { ingredientId, takenOverGrams = 0 } of needsOf(next)) {
      const own = wanted.get(key('week', ingredientId));
      if (!own || takenOverGrams <= 0) continue;
      if (takenOverGrams >= (own.usedGrams ?? own.grams) - NEARLY) wanted.delete(key('week', ingredientId));
      else wanted.set(key('week', ingredientId), { ...own, grams: own.grams - takenOverGrams });
    }
  }

  // The other way round: what was ticked for an older plan and never put away serves
  // the part this plan took over. Not if the older plan has cooked with that food
  // since: then the trolley may be empty, and buying too little is worse.
  const fromOlder = (need: Allocated): number => {
    if (!need.takenOverGrams || plan.shoppingDay > today) return 0;
    const older = all.filter(
      (p) =>
        p.shoppingDay < plan.shoppingDay &&
        !p.batches.some(
          (b) =>
            b.cooked &&
            (!isKnown({ recipes, ingredients }, b) ||
              potOf(recipes, b)!.items.some((i) => i.ingredientId === need.ingredientId)),
        ),
    );
    const spare = older.reduce((sum, p) => sum + inTrolley(rows, p.id, 'week', need.ingredientId), 0);
    return Math.min(need.takenOverGrams, spare);
  };

  const own = rows.filter((r) => r.weekPlanId === plan.id && r.source === 'plan' && r.ingredientId !== null);
  const keys = new Set([...wanted.keys(), ...own.map((r) => key(r.list, r.ingredientId!))]);
  const changes: ListChanges = { put: [], remove: [], ...(unknown.length > 0 && { unknown }) };

  // Bought as the ordinary one for a pot (`Batch.ordinary`): a lactose-free pack in the trolley that
  // no pot asks for any more serves for it too, and nothing is bought twice.
  const spareVersions = (list: ListName, food: Id): number => {
    if (!plan.batches.some((b) => b.ordinary?.includes(food))) return 0;
    const versions = new Set(rows.map((r) => r.ingredientId ?? ''));
    return [...versions]
      .filter((id) => ingredients.get(id)?.versionOf === food)
      .reduce((sum, id) => {
        const asked = wanted.get(key(list, id))?.grams ?? 0;
        return sum + Math.max(0, inTrolley(rows, plan.id, list, id) - asked);
      }, 0);
  };

  for (const at of keys) {
    const [list, ingredientId] = at.split('|') as [ListName, Id];
    const mine = own.filter((r) => r.list === list && r.ingredientId === ingredientId);
    const unticked = mine.filter(isOpen).sort((a, b) => a.part - b.part || a.id.localeCompare(b.id));
    const need = wanted.get(at);
    let rest = 0;
    if (need) {
      const covered =
        inTrolley(rows, plan.id, list, ingredientId) +
        spareVersions(list, ingredientId) +
        (list === 'week'
          ? fromOlder(need)
          : gramsOf(takenAlong(rows, plan.id, ingredientId).flatMap(packsOf)));
      rest = need.grams - covered;
    }
    if (unknown.length > 0 && unticked.length > 0) {
      const asked = unticked.reduce((sum, r) => sum + (r.neededGrams ?? gramsOf(r.packs)), 0);
      if (rest <= asked + NEARLY) continue;
    }
    if (!need || rest <= NEARLY) {
      changes.remove.push(...unticked.map((r) => r.id));
      continue;
    }
    // The first part that no ticked or finished row holds: 1, 11, 21, …
    let part = 1;
    while (mine.some((r) => r.part === part && !isOpen(r))) part += 10;
    const row = unticked.find((r) => r.part === part);
    const chosen = choice?.(plan.id, ingredientId, rest) ?? null;
    const packs =
      chosen?.packs ??
      toPacks([{ ...need, grams: rest }], () => null, { ingredients, shoppingDay: plan.shoppingDay })
        .items[0]!.packs;
    const chain = chosen?.chain ?? row?.chain ?? mine.find((r) => r.chain !== null)?.chain ?? null;
    changes.remove.push(...unticked.filter((r) => r !== row).map((r) => r.id));
    if (
      row &&
      samePacks(row.packs, packs) &&
      row.chain === chain &&
      row.neededGrams !== null &&
      Math.abs(row.neededGrams - rest) < NEARLY
    )
      continue;
    changes.put.push({
      // Both phones give the same new row the same id.
      id: row?.id ?? rowId('list_items', { source: 'plan', planId: plan.id, list, ingredientId, part }),
      ingredientId,
      text: '',
      packs,
      chain,
      list,
      checked: false,
      checkedPacks: null,
      finished: null,
      part,
      neededGrams: rest,
      source: 'plan',
      weekPlanId: plan.id,
    });
  }
  return changes;
}

type Plans = Pick<SyncData, 'plans' | 'planInfo'>;

/** The plan in use for each week: of two, the one chosen later. */
export function currentPlans({ plans, planInfo }: Plans): WeekPlan[] {
  const chosenAt = (plan: WeekPlan) => planInfo.get(plan.id)?.chosenAt ?? '';
  const byWeek = new Map<DateStr, WeekPlan>();
  for (const plan of plans) {
    if (planInfo.get(plan.id)?.chosen === false) continue;
    const other = byWeek.get(plan.weekStart);
    const order = other
      ? chosenAt(plan).localeCompare(chosenAt(other)) || plan.id.localeCompare(other.id)
      : 1;
    if (order > 0) byWeek.set(plan.weekStart, plan);
  }
  return [...byWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

/** Those with a dish still to cook. */
export const openPlans = (plans: Plans, today: DateStr): WeekPlan[] =>
  currentPlans(plans).filter((p) => p.batches.some((b) => !b.cooked && b.cookDate >= today));

/** The whole list: every plan with uncooked dishes, and no open rows of any other. */
export function deriveAll(
  data: Pick<SyncData, 'plans' | 'planInfo' | 'list'>,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  choice: ShopChoice | null,
): ListChanges {
  const open = openPlans(data, today);
  const current = new Map(currentPlans(data).map((p) => [p.id, p]));
  // A week planned again under a new id: what was ticked for the old plan is in the
  // trolley all the same, and counts for the plan that replaced it.
  const rows = data.list.map((row) => {
    if (!row.checked || row.finished || row.source !== 'plan' || current.has(row.weekPlanId ?? ''))
      return row;
    const old = data.plans.find((p) => p.id === row.weekPlanId);
    const successor = old ? open.find((p) => p.weekStart === old.weekStart) : open[0];
    return successor ? { ...row, weekPlanId: successor.id } : row;
  });

  const changes: ListChanges = { put: [], remove: [] };
  for (const plan of open) {
    const found = deriveList(plan, open, rows, stock, recipes, ingredients, today, choice);
    changes.put.push(...found.put);
    changes.remove.push(...found.remove);
  }
  const unknown = unknownDishes(open, recipes, ingredients, today);
  if (unknown.length > 0) changes.unknown = unknown;
  const openIds = new Set(open.map((p) => p.id));
  for (const row of data.list) {
    if (row.source === 'plan' && isOpen(row) && !openIds.has(row.weekPlanId ?? ''))
      changes.remove.push(row.id);
  }
  return changes;
}

/** Stores a derived list: as the app's own writes, inside the person's own undo step. */
export function writeList(tx: Tx, { put, remove }: ListChanges): void {
  tx.auto((auto) => {
    for (const { id, weekPlanId, neededGrams, source, list, part, ingredientId, text, packs, chain } of put) {
      const row = { planId: weekPlanId, source, list, part, ingredientId, text, packs, chain };
      auto.put('list_items', id, { ...row, neededG: neededGrams, dropped: false });
    }
    for (const id of remove) auto.remove('list_items', id);
  });
}

/**
 * The rows of which something has to go into the freezer on the shopping day, as WP4
 * says it: `allocate` on the stock after shopping marks those uses.
 */
export function toFreeze(
  data: Pick<SyncData, 'plans' | 'planInfo' | 'list'>,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
): ReadonlySet<Id> {
  const open = openPlans(data, today);
  const found = new Set<Id>();
  for (const plan of open) {
    const rows = data.list.filter((r) => r.weekPlanId === plan.id && !r.finished);
    if (rows.length === 0) continue;
    const after = stockAfterShopping(rows, stock, ingredients, today);
    const others = open.filter((p) => p.id !== plan.id);
    for (const use of allocate(plan, after, recipes, ingredients, today, { open: others }).uses) {
      if (!use.freeze) continue;
      const row = rows.find((r) => use.stockId.startsWith(`${r.id}:`));
      if (row) found.add(row.id);
    }
  }
  return found;
}

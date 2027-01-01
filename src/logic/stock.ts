// The stock against the plan: what is reserved, what is missing, and what is left after a step.
import { addDays } from '../domain/dates.ts';
import type {
  DateStr,
  Id,
  Ingredient,
  ListItem,
  Need,
  Recipe,
  StockItem,
  WeekPlan,
} from '../domain/types.ts';
import { decide, refillOf } from './allocation.ts';
import { unknownDishes, type UnknownDish } from './fixed.ts';
import { THAWED_DAYS } from './limits.ts';
import { getIngredient } from './nutrition.ts';
import { isLoose } from './packs.ts';
import { defaultPlace, isFrozenGoods } from './place.ts';

export { freezerSpace } from './place.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;
const EPSILON = 1e-6;

export interface AllocateOptions {
  /** Other plans with uncooked batches; all are served in date order. */
  open?: WeekPlan[];
  /** Only this batch, as if it were cooked today; all others keep what is reserved for them. */
  batchId?: Id;
  /** Room left in the freezer this week. Without it there is no limit. */
  freezerGrams?: number;
}
export interface StockUse {
  stockId: Id;
  ingredientId: Id;
  batchId: Id;
  date: DateStr;
  grams: number;
  /** Freeze it before it expires and thaw it for this use. */
  freeze?: true;
}
export interface Allocation {
  /** Of this plan only, although the plans in `open` are served as well. */
  uses: StockUse[];
  /** What no plan needs. */
  free: StockItem[];
  /**
   * One entry per ingredient, enough to cook everything. Includes what an older plan in `open` left
   * for this plan's trip (`takenOverGrams`). `refill` marks a mere top-up of a speciality item.
   */
  needs: Need[];
  /** One entry per use that must not be bought yet, with the day it is for. */
  later: Need[];
  /** Dishes of this plan and of `open` whose food is in none of the above, because nobody here knows them. */
  unknown: UnknownDish[];
}

/** Which stock serves which meal, and what is missing. */
export function allocate(
  plan: WeekPlan,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  opts: AllocateOptions = {},
): Allocation {
  const { open = [], batchId, freezerGrams } = opts;
  const { byIngredient, refills } = decide({
    plan,
    open,
    stock,
    recipes,
    ingredients,
    today,
    ...(batchId !== undefined && { batchId }),
    ...(freezerGrams !== undefined && { freezerGrams }),
  });
  const itemById = new Map(stock.map((item) => [item.id, item]));

  const uses: StockUse[] = [];
  const free: StockItem[] = [];
  const needs: Need[] = [];
  const later: Need[] = [];
  for (const one of byIngredient) {
    const ingredientId = one.ingredient.id;
    // Two groups of a dish may take from the same item.
    const merged = new Map<string, StockUse>();
    for (const { stockId, use, grams, freeze } of one.served.taken) {
      if (!use.own || (batchId !== undefined && use.batchId !== batchId)) continue;
      const key = `${stockId}|${use.batchId}|${freeze}`;
      const same = merged.get(key);
      if (same) same.grams += grams;
      else
        merged.set(key, {
          stockId,
          ingredientId,
          batchId: use.batchId,
          date: use.date,
          grams,
          ...(freeze && { freeze: true as const }),
        });
    }
    uses.push(...merged.values());
    one.packs.forEach((pack, at) => {
      const grams = one.served.left[at]!;
      if (grams <= EPSILON) return;
      const item: StockItem = { ...itemById.get(pack.id)!, grams };
      // The rest of a pack that is divided for the freezer is open from that day on.
      const ends = one.served.restUntil[at];
      if (ends !== undefined) {
        item.opened = true;
        item.useBy = addDays(today, ends);
      }
      free.push(item);
    });
    const takenOver = one.now.reduce((sum, use) => sum + (use.own ? 0 : use.grams), 0);
    if (one.bought)
      needs.push({
        ingredientId,
        grams: one.bought.grams,
        firstUse: one.now[0]!.date,
        usedGrams: one.now.reduce((sum, use) => sum + use.grams, 0),
        ...(takenOver > 0 && { takenOverGrams: takenOver }),
      });
    for (const use of one.later) later.push({ ingredientId, grams: use.grams, firstUse: use.date });
    if (batchId === undefined && refills(one)) {
      const refill = refillOf(one);
      if (refill) needs.push(refill);
    }
  }
  // The one cooked now counts whatever its date.
  const asked = batchId === undefined ? plan : cookedOn(plan, batchId, today);
  const unknown = unknownDishes([...open, asked], recipes, ingredients, today);
  return { uses, free, needs, later, unknown };
}

const cookedOn = (plan: WeekPlan, batchId: Id, date: DateStr): WeekPlan => ({
  ...plan,
  batches: plan.batches.map((batch) =>
    batch.id === batchId
      ? {
          id: batchId,
          recipeId: batch.recipeId,
          scale: batch.scale,
          cookDate: date,
          ...(batch.swaps && { swaps: batch.swaps }),
        }
      : batch,
  ),
});

export function needs(
  plan: WeekPlan,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  opts?: AllocateOptions,
): Need[] {
  return allocate(plan, stock, recipes, ingredients, today, opts).needs;
}

/**
 * Adds what was bought (`checkedPacks`, else `packs`) to the stock: an item per pack, loose goods as
 * one. Rows without an ingredient are skipped. Nothing is assumed to be frozen.
 */
export function stockAfterShopping(
  items: ListItem[],
  stock: StockItem[],
  ingredients: Ingredients,
  today: DateStr,
): StockItem[] {
  const result = stock.map((item) => ({ ...item }));
  for (const row of items) {
    if (row.ingredientId === null) continue;
    const ingredient = getIngredient(ingredients, row.ingredientId);
    const sizes = (row.checkedPacks ?? row.packs).flatMap(({ grams, count }) =>
      isLoose(ingredient) ? [grams * count] : Array.from({ length: count }, () => grams),
    );
    const packs = isLoose(ingredient) ? [sizes.reduce((sum, grams) => sum + grams, 0)] : sizes;
    packs.forEach((grams, n) => {
      if (grams <= EPSILON) return;
      result.push({
        id: `${row.id}:${today}:${n}`,
        ingredientId: ingredient.id,
        grams,
        opened: false,
        useBy: addDays(today, ingredient.keepsDays.closed),
        place: defaultPlace(ingredient, false),
        level: 'exact',
      });
    });
  }
  return result;
}

/** Takes out what a batch uses, never what is reserved for the other plans with uncooked batches (`open`). */
export function stockAfterCooking(
  plan: WeekPlan,
  batchId: Id,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
  opts: { open: WeekPlan[] },
): StockItem[] {
  const used = new Map<Id, number>();
  for (const use of allocate(plan, stock, recipes, ingredients, today, { ...opts, batchId }).uses)
    used.set(use.stockId, (used.get(use.stockId) ?? 0) + use.grams);

  const result: StockItem[] = [];
  for (const item of stock) {
    const taken = used.get(item.id);
    if (taken === undefined) {
      result.push({ ...item });
      continue;
    }
    const grams = item.grams - taken;
    if (grams <= EPSILON) continue;
    const ingredient = getIngredient(ingredients, item.ingredientId);
    const rest: StockItem = { ...item, grams };
    if (item.place === 'freezer' && !isFrozenGoods(ingredient)) {
      rest.opened = true;
      rest.thawed = true;
      rest.place = 'fridge';
      rest.useBy = addDays(today, Math.min(THAWED_DAYS, ingredient.keepsDays.closed));
    } else if (!isLoose(ingredient) && !item.opened) {
      rest.opened = true;
      const until = addDays(today, ingredient.keepsDays.opened);
      const endsSooner = item.useBy === null || until < item.useBy;
      if (endsSooner && !isFrozenGoods(ingredient)) rest.useBy = until;
      rest.place = item.place === 'freezer' ? item.place : defaultPlace(ingredient, true);
    }
    result.push(rest);
  }
  return result;
}

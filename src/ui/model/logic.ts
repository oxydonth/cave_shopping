// The one place screens import planning logic from. SIMPLE STAND-INS with the
// signatures of docs/ARCHITECTURE.md until WP4 (src/logic) and WP11 are merged;
// then this file becomes re-exports. No screen may rely on how they calculate:
// no whole pieces, no packs beyond counting, no holidays, no freezer.
import { addDays, weekday, weekStartOf } from '../../domain/dates.ts';
import type {
  DateStr,
  Id,
  Ingredient,
  Label,
  ListItem,
  Need,
  Person,
  Problem,
  Recipe,
  Settings,
  Slot,
  StockItem,
  WeekInput,
  WeekPlan,
} from '../../domain/types.ts';
import type { Allocation, CookUses } from '../contract.ts';

export { addDays, diffDays, weekday, weekStartOf } from '../../domain/dates.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;
export interface Nutrients {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fibre: number;
}
export interface CookItem {
  ingredientId: Id;
  grams: number;
  pieces?: number;
  group?: string;
  plate?: { mealKey: string; grams: number }[];
}

export const mealKey = (m: { personId: Id; date: DateStr; slot: Slot }) =>
  `${m.personId}|${m.date}|${m.slot}`;
export const dishId = (r: Pick<Recipe, 'id' | 'rootId'>): Id => r.rootId ?? r.id;

export function batchItems(recipe: Recipe, scale: number) {
  return recipe.items.map((row) => ({ ...row, grams: row.grams * scale }));
}

function sum(items: readonly { ingredientId: Id; grams: number }[], ingredients: Ingredients, factor = 1) {
  const total: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0 };
  for (const item of items) {
    const per100g = ingredients.get(item.ingredientId)!.per100g;
    for (const key of Object.keys(total) as (keyof Nutrients)[]) {
      total[key] += (per100g[key] * item.grams * factor) / 100;
    }
  }
  return total;
}

export const nutrition = (recipe: Recipe, scale: number, ingredients: Ingredients): Nutrients =>
  sum(batchItems(recipe, scale), ingredients);

export function mealNutrition(
  plan: WeekPlan,
  key: string,
  recipes: Recipes,
  ingredients: Ingredients,
): Nutrients {
  const meal = plan.meals.find((m) => mealKey(m) === key);
  const batch = plan.batches.find((b) => b.id === meal?.batchId);
  if (!meal || !batch) return sum([], ingredients);
  const items = batchItems(recipes.get(batch.recipeId)!, batch.scale).filter(
    (item) => !meal.without?.includes(item.ingredientId),
  );
  return sum(items, ingredients, meal.share ?? 0);
}

export function itemsForBatch(
  plan: WeekPlan,
  batchId: Id,
  recipes: Recipes,
  ingredients: Ingredients,
): CookItem[] {
  void ingredients; // the real one rounds to whole pieces
  const batch = plan.batches.find((b) => b.id === batchId);
  if (!batch) return [];
  const meals = plan.meals.filter((m) => m.batchId === batchId);
  return batchItems(recipes.get(batch.recipeId)!, batch.scale).map(({ plate, ...item }) => {
    if (!plate) return item;
    const perMeal = meals.map((m) => ({
      mealKey: mealKey(m),
      grams: m.without?.includes(item.ingredientId) ? 0 : item.grams * (m.share ?? 0),
    }));
    return { ...item, grams: perMeal.reduce((a, b) => a + b.grams, 0), plate: perMeal };
  });
}

export function recipeLabels(recipe: Recipe, ingredients: Ingredients): Label[] {
  return [...new Set(recipe.items.flatMap((i) => ingredients.get(i.ingredientId)!.labels))];
}

export function fitFor(recipe: Recipe, person: Person, ingredients: Ingredients) {
  const because: { ingredientId?: Id; label?: Label }[] = [];
  const without: Id[] = [];
  for (const label of recipeLabels(recipe, ingredients)) {
    if (person.excludedLabels.includes(label)) because.push({ label });
  }
  for (const item of recipe.items) {
    const family = ingredients.get(item.ingredientId)!.family;
    const avoided = person.avoids.some(
      (a) =>
        ('family' in a.what ? a.what.family === family : a.what.ingredientId === item.ingredientId) &&
        (a.when === 'always' || (a.when === 'raw') === Boolean(item.raw)),
    );
    if (!avoided) continue;
    if (item.plate) without.push(item.ingredientId);
    else because.push({ ingredientId: item.ingredientId });
  }
  const excluded = person.excludedRecipes.includes(dishId(recipe));
  return { fits: !excluded && because.length === 0, without, because };
}

export function plateGrams(netGrams: number, shares: { mealKey: string; share: number }[]) {
  const all = shares.reduce((a, b) => a + b.share, 0);
  return Object.fromEntries(shares.map((s) => [s.mealKey, (netGrams * s.share) / all]));
}

/** Sundays only. */
export function shopOpen(date: DateStr, region: string | null): boolean {
  void region;
  return weekday(date) !== 7;
}

export function shoppingDayFor(
  weekStart: DateStr,
  shoppingWeekday: Settings['shoppingWeekday'],
  region: string | null,
): DateStr {
  let date = addDays(weekStartOf(weekStart, shoppingWeekday), -1);
  while (!shopOpen(date, region)) date = addDays(date, -1);
  return date;
}

export function allocate(
  plan: WeekPlan,
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
): Allocation {
  const free = stock.map((s) => ({ ...s }));
  const uses: Allocation['uses'] = [];
  const needs = new Map<Id, Need>();
  const open = plan.batches.filter((b) => !b.cooked).sort((a, b) => a.cookDate.localeCompare(b.cookDate));
  for (const batch of open) {
    const date = batch.cookDate < today ? today : batch.cookDate;
    for (const item of itemsForBatch(plan, batch.id, recipes, ingredients)) {
      let rest = item.grams;
      for (const lot of free.filter((s) => s.ingredientId === item.ingredientId)) {
        const grams = Math.min(rest, lot.grams);
        if (grams <= 0) continue;
        lot.grams -= grams;
        rest -= grams;
        uses.push({ stockId: lot.id, ingredientId: lot.ingredientId, batchId: batch.id, date, grams });
      }
      if (rest <= 0) continue;
      const need = needs.get(item.ingredientId);
      if (need) need.grams += rest;
      else needs.set(item.ingredientId, { ingredientId: item.ingredientId, grams: rest, firstUse: date });
    }
  }
  return { uses, free: free.filter((s) => s.grams > 0), needs: [...needs.values()], later: [] };
}

/** One row per need, in the first pack size. */
export function toPacks(
  needs: Need[],
  packsFor: (ingredientId: Id) => readonly { grams: number }[] | null,
  { ingredients }: { ingredients: Ingredients; shoppingDay: DateStr },
): { items: ListItem[]; leftovers: StockItem[] } {
  const items = needs.map((need): ListItem => {
    const size = packsFor(need.ingredientId)?.[0]?.grams ?? need.grams;
    return {
      id: `need-${need.ingredientId}`,
      ingredientId: need.ingredientId,
      text: ingredients.get(need.ingredientId)!.name.de,
      packs: [{ grams: size, count: Math.ceil(need.grams / size) }],
      chain: null,
      list: ingredients.get(need.ingredientId)!.stockUp ? 'stockUp' : 'week',
      checked: false,
      checkedPacks: null,
      finished: null,
      part: 1,
      neededGrams: need.grams,
      source: 'plan',
      weekPlanId: null,
    };
  });
  return { items, leftovers: [] };
}

/** The ticked rows as stock. */
export function stockAfterShopping(
  items: ListItem[],
  stock: StockItem[],
  ingredients: Ingredients,
  today: DateStr,
): StockItem[] {
  void today;
  const bought = items
    .filter((i) => i.checked && !i.finished && i.ingredientId && ingredients.has(i.ingredientId))
    .map((i): StockItem => ({
      id: i.id,
      ingredientId: i.ingredientId!,
      grams: (i.checkedPacks ?? i.packs).reduce((a, p) => a + p.grams * p.count, 0),
      opened: false,
      useBy: null,
      place: 'fridge',
      level: 'exact',
    }));
  return [...stock, ...bought];
}

/** What `allocate` reserves for these batches, as WP11's lots. */
export function cookUses(
  plan: WeekPlan,
  batchIds: Id[],
  open: WeekPlan[],
  stock: StockItem[],
  recipes: Recipes,
  ingredients: Ingredients,
  today: DateStr,
): CookUses {
  void open;
  const { uses } = allocate(plan, stock, recipes, ingredients, today);
  return batchIds.map((batchId) => ({
    batchId,
    uses: uses
      .filter((u) => u.batchId === batchId)
      .map((u) => ({ lotId: u.stockId, grams: u.grams, opens: true })),
  }));
}

/** Changes no amounts; it only fills `without` for the meals that are not in `keep`. */
export function createPortioner(people: Person[], recipes: Recipes, ingredients: Ingredients) {
  return {
    solve(plan: WeekPlan, opts?: { keep?: { meals: WeekPlan['meals'] } }) {
      const kept = new Set(opts?.keep?.meals.map(mealKey));
      const meals = plan.meals.map((meal) => {
        const person = people.find((p) => p.id === meal.personId);
        const batch = plan.batches.find((b) => b.id === meal.batchId);
        if (!person || !batch || kept.has(mealKey(meal))) return meal;
        const { without } = fitFor(recipes.get(batch.recipeId)!, person, ingredients);
        return { ...meal, without };
      });
      return { plan: { ...plan, meals }, problems: [] as Problem[] };
    },
  };
}

export interface EatOutOption {
  plan: WeekPlan;
  move: 'later' | 'freeze' | 'drop' | 'smaller';
  problems: Problem[];
  freeze?: { stockId: Id; grams: number }[];
}

/** One option per `move`, the `drop` one with a problem. */
export function eatOut(
  plan: WeekPlan,
  who: Id[],
  date: DateStr,
  slots: Slot[],
  as: 'eatenOut' | 'skipped',
  kcalAssumed: Record<string, number>,
  ctx: WeekInput & { today: DateStr; bought: boolean; open?: WeekPlan[] },
): { options: EatOutOption[] } {
  const hit = (m: WeekPlan['meals'][number]) =>
    m.date === date && slots.includes(m.slot) && who.includes(m.personId);
  const moved = new Set(plan.meals.filter(hit).map((m) => m.batchId));
  const meals = plan.meals.map((m): WeekPlan['meals'][number] => {
    if (!hit(m)) return m;
    const out = { personId: m.personId, date: m.date, slot: m.slot, kind: as };
    return as === 'eatenOut' ? { ...out, kcalAssumed: kcalAssumed[mealKey(m)] } : out;
  });
  const used = new Set(meals.map((m) => m.batchId));
  const base = { ...plan, meals, batches: plan.batches.filter((b) => used.has(b.id) || b.cooked) };
  const later: WeekPlan = {
    ...base,
    batches: plan.batches.map((b) => (moved.has(b.id) ? { ...b, cookDate: addDays(b.cookDate, 1) } : b)),
  };
  const options: EatOutOption[] = [
    { plan: base, move: 'smaller', problems: [] },
    { plan: later, move: 'later', problems: [] },
    ...(ctx.bought && ctx.freezerGrams > 0 ? [{ plan: base, move: 'freeze' as const, problems: [] }] : []),
    { plan: base, move: 'drop', problems: [{ code: 'dayUnder', severity: 'warning', date }] },
  ];
  return { options };
}

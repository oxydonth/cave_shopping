// From recipes and plans to grams and calories. Nothing is rounded except whole pieces.
import type {
  Batch,
  DateStr,
  GuestMeal,
  Id,
  Ingredient,
  Meal,
  Person,
  Recipe,
  Slot,
  Swaps,
  WeekPlan,
} from '../domain/types.ts';
import { BOUNDS, SERVINGS_AT_SCALE_1, SLOTS, plannedKcal } from './limits.ts';
import { potRecipe, recipeFood, type PotRow } from './pot.ts';

type Recipes = ReadonlyMap<Id, Recipe>;
type Ingredients = ReadonlyMap<Id, Ingredient>;

export interface Nutrients {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fibre: number;
}
/** One item row of a cooked batch; `grams` is edible weight as bought. */
export interface BatchItem {
  ingredientId: Id;
  /** The recipe's food that `Batch.swaps` replaced. `Meal.without` and the steps go on naming that one. */
  insteadOf?: Id;
  grams: number;
  pieces?: number;
  group?: string;
  raw?: true;
  plate?: true;
}
/** What is really cooked and served: like `BatchItem`, less what people go without. */
export interface CookItem {
  ingredientId: Id;
  insteadOf?: Id;
  grams: number;
  pieces?: number;
  group?: string;
  raw?: true;
  /** Set for items added on the plate: the grams for each meal. */
  plate?: { mealKey: string; grams: number }[];
}

export const mealKey = (meal: { personId: Id; date: DateStr; slot: Slot }): string =>
  `${meal.personId}|${meal.date}|${meal.slot}`;
/** The key under which `itemsForBatch` lists what the guests of a meal get. */
export const guestKey = (meal: { date: DateStr; slot: Slot }): string => `guests|${meal.date}|${meal.slot}`;

/** Two versions of an own recipe are the same dish. */
export const dishId = (recipe: Pick<Recipe, 'id' | 'rootId'>): Id => recipe.rootId ?? recipe.id;

/** The part of a batch that a guest meal takes. */
export const guestShare = (guest: Pick<GuestMeal, 'servings'>, scale: number): number =>
  guest.servings / (SERVINGS_AT_SCALE_1 * scale);

// A missing food must never count as nothing: the plate and the list would both be short.
export function getIngredient(ingredients: Ingredients, id: Id): Ingredient {
  const found = ingredients.get(id);
  if (!found) throw new RangeError(`Unknown ingredient: ${id}`);
  return found;
}
export function getRecipe(recipes: Recipes, id: Id): Recipe {
  const found = recipes.get(id);
  if (!found) throw new RangeError(`Unknown recipe: ${id}`);
  return found;
}
function getBatch(plan: WeekPlan, id: Id | undefined): Batch {
  const found = plan.batches.find((batch) => batch.id === id);
  if (!found) throw new RangeError(`Unknown batch: ${id}`);
  return found;
}

/** Edible grams of one piece, or null for food in any amount. `gramsPerPiece` is bought weight. */
export function edibleGramsPerPiece(ingredient: Ingredient): number | null {
  if (!ingredient.pieceStep || !ingredient.gramsPerPiece) return null;
  return ingredient.gramsPerPiece * ingredient.edibleShare;
}

/** Rounds to the nearest whole step, and to one step at least. */
export function wholePieces(pieces: number, step: number): number {
  return Math.max(step, Math.floor(pieces / step + 0.5) * step);
}

function scaleRow(row: PotRow, scale: number, ingredients: Ingredients): BatchItem {
  const ingredient = getIngredient(ingredients, row.ingredientId);
  const item: BatchItem = { ingredientId: row.ingredientId, grams: row.grams * scale };
  const perPiece = edibleGramsPerPiece(ingredient);
  if (perPiece !== null) {
    item.pieces = wholePieces(item.grams / perPiece, ingredient.pieceStep!);
    item.grams = item.pieces * perPiece;
  }
  if (row.insteadOf !== undefined) item.insteadOf = row.insteadOf;
  if (row.group !== undefined) item.group = row.group;
  if (row.raw) item.raw = true;
  if (row.plate) item.plate = true;
  return item;
}

/** The items of a whole batch, one per row of the recipe; rows are never merged. */
export function batchItems(
  recipe: Recipe,
  scale: number,
  ingredients: Ingredients,
  swaps?: Swaps,
): BatchItem[] {
  return potRecipe(recipe, swaps).items.map((row) => scaleRow(row, scale, ingredients));
}

export function sumNutrients(
  items: readonly { ingredientId: Id; grams: number }[],
  ingredients: Ingredients,
): Nutrients {
  const sum: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0 };
  for (const { ingredientId, grams } of items) {
    const { per100g } = getIngredient(ingredients, ingredientId);
    sum.kcal += (per100g.kcal * grams) / 100;
    sum.protein += (per100g.protein * grams) / 100;
    sum.fat += (per100g.fat * grams) / 100;
    sum.carbs += (per100g.carbs * grams) / 100;
    sum.fibre += (per100g.fibre * grams) / 100;
  }
  return sum;
}

/** Of a whole batch. Not proportional to `scale`, because pieces stay whole. */
export function nutrition(recipe: Recipe, scale: number, ingredients: Ingredients): Nutrients {
  return sumNutrients(batchItems(recipe, scale, ingredients), ingredients);
}

/**
 * Whether going without a food, named as in the recipe, leaves this row out. Only the rows added on the plate can
 * be left out, unless the recipe no longer marks any: then every row, so past days stay as they were.
 */
export function rowIsLeftOut(
  items: readonly Pick<BatchItem, 'ingredientId' | 'insteadOf' | 'plate'>[],
  row: Pick<BatchItem, 'ingredientId' | 'insteadOf' | 'plate'>,
  without: readonly Id[] | undefined,
): boolean {
  const id = recipeFood(row);
  if (!without?.includes(id)) return false;
  return !!row.plate || !items.some((other) => other.plate && recipeFood(other) === id);
}

/** Whether a number of grams, calories, servings or minutes can be calculated with. */
export const isAmount = (value: number): boolean => value >= 0 && value <= BOUNDS.amount;
/** Whether a batch of this size can be calculated with; 0, still to be chosen, is no size. */
export const isScale = (value: number): boolean => value >= BOUNDS.scale.min && value <= BOUNDS.scale.max;

/** `share` of a meal out that the planner set because the shops were closed, see `week/closed.ts`. */
export const BY_PLANNER = 0;
/** A meal out that nobody chose: planned anew next time, and not carried to another week. */
export const isByPlanner = (meal: Pick<Meal, 'kind' | 'share'>): boolean =>
  meal.kind === 'eatenOut' && meal.share === BY_PLANNER;

/** Calories of a meal out. Without a usable estimate it counts as an ordinary meal of that slot. */
export function outKcal(
  meal: Pick<Meal, 'slot' | 'kcalAssumed'>,
  person: Pick<Person, 'dailyKcal' | 'bufferKcal' | 'slotShares'>,
): number {
  if (meal.kcalAssumed !== undefined && isAmount(meal.kcalAssumed)) return meal.kcalAssumed;
  const all = SLOTS.reduce((sum, slot) => sum + person.slotShares[slot], 0);
  return all > 0 ? (plannedKcal(person) * person.slotShares[meal.slot]) / all : 0;
}

/**
 * What one person eats at a meal; a skipped one counts nothing. A meal out counts as in `outKcal`, for
 * which `people` are needed: the solver and the validator use the same rule.
 */
export function mealNutrition(
  plan: WeekPlan,
  key: string,
  recipes: Recipes,
  ingredients: Ingredients,
  people: readonly Person[],
): Nutrients {
  const meal = plan.meals.find((candidate) => mealKey(candidate) === key);
  if (!meal) throw new RangeError(`Unknown meal: ${key}`);
  const none: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fibre: 0 };
  if (meal.kind === 'skipped') return none;
  if (meal.kind === 'eatenOut') {
    if (meal.kcalAssumed !== undefined && isAmount(meal.kcalAssumed))
      return { ...none, kcal: meal.kcalAssumed };
    const person = people.find((one) => one.id === meal.personId);
    if (!person) throw new RangeError(`Unknown person: ${meal.personId}`);
    return { ...none, kcal: outKcal(meal, person) };
  }
  const batch = getBatch(plan, meal.batchId);
  const items = batchItems(getRecipe(recipes, batch.recipeId), batch.scale, ingredients, batch.swaps);
  const eaten = items.filter((item) => !rowIsLeftOut(items, item, meal.without));
  const sum = sumNutrients(eaten, ingredients);
  const share = meal.share ?? 0;
  return {
    kcal: sum.kcal * share,
    protein: sum.protein * share,
    fat: sum.fat * share,
    carbs: sum.carbs * share,
    fibre: sum.fibre * share,
  };
}

/** What a batch needs. The cooking screen, the list and the stock all use this one. */
export function itemsForBatch(
  plan: WeekPlan,
  batchId: Id,
  recipes: Recipes,
  ingredients: Ingredients,
): CookItem[] {
  const batch = getBatch(plan, batchId);
  const meals = plan.meals.filter((meal) => meal.kind === 'batch' && meal.batchId === batchId);
  const guests = plan.guests.filter((guest) => guest.batchId === batchId);
  return itemsForMeals(batch, meals, guests, recipes, ingredients);
}

/** `itemsForBatch` for callers that have already sorted the meals by batch. */
export function itemsForMeals(
  batch: Batch,
  meals: readonly Meal[],
  guests: readonly GuestMeal[],
  recipes: Recipes,
  ingredients: Ingredients,
): CookItem[] {
  const rows = batchItems(getRecipe(recipes, batch.recipeId), batch.scale, ingredients, batch.swaps);
  const isPicky = meals.some((meal) => meal.without?.length);
  const result: CookItem[] = [];
  for (const row of rows) {
    const item: CookItem = { ingredientId: row.ingredientId, grams: row.grams };
    if (row.insteadOf !== undefined) item.insteadOf = row.insteadOf;
    if (row.pieces !== undefined) item.pieces = row.pieces;
    if (row.group !== undefined) item.group = row.group;
    if (row.raw) item.raw = true;
    const leavers = isPicky ? meals.filter((meal) => rowIsLeftOut(rows, row, meal.without)) : [];
    const takers = leavers.length > 0 ? meals.filter((meal) => !leavers.includes(meal)) : meals;
    if (leavers.length > 0) {
      // Nobody left to eat it: a rest that no one was given is not bought either.
      if (takers.length === 0 && guests.length === 0) continue;
      const left = 1 - leavers.reduce((sum, meal) => sum + (meal.share ?? 0), 0);
      item.grams = row.grams * Math.max(0, left);
      if (item.grams <= 1e-9) continue;
      if (row.pieces !== undefined) {
        const { pieceStep } = getIngredient(ingredients, row.ingredientId);
        const perPiece = row.grams / row.pieces;
        item.pieces = Math.ceil(item.grams / perPiece / pieceStep! - 1e-6) * pieceStep!;
        item.grams = item.pieces * perPiece;
      }
    }
    result.push(item);
    if (!row.plate) continue;
    item.plate = takers.map((meal) => ({ mealKey: mealKey(meal), grams: row.grams * (meal.share ?? 0) }));
    for (const guest of guests)
      item.plate.push({ mealKey: guestKey(guest), grams: row.grams * guestShare(guest, batch.scale) });
  }
  return result;
}

/**
 * Expected cooked weight of each part that is weighed on its own, in recipe order; `group` is null
 * for a dish in one pot. Items added on the plate are in no pot.
 */
export function cookedGrams(
  plan: WeekPlan,
  batchId: Id,
  recipes: Recipes,
  ingredients: Ingredients,
): { group: string | null; grams: number }[] {
  const groups = new Map<string | null, number>();
  for (const item of itemsForBatch(plan, batchId, recipes, ingredients)) {
    if (item.plate) continue;
    const factor = getIngredient(ingredients, item.ingredientId).cookedFactor ?? 1;
    const group = item.group ?? null;
    groups.set(group, (groups.get(group) ?? 0) + item.grams * factor);
  }
  return [...groups].map(([group, grams]) => ({ group, grams }));
}

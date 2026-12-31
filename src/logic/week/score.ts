// What makes one dish better than another at a place in the week. Lower is better. Only wishes are
// weighed here; whether a dish may be served at all is decided in kitchen.ts and by the validator.
import type { Id, Slot } from '../../domain/types.ts';
import { plannedKcal } from '../limits.ts';
import { choosePacks, packsTotal } from '../packs.ts';
import { freezerSpace } from '../place.ts';
import type { Dish, Kitchen } from './kitchen.ts';

const WEIGHT = {
  random: 0.6,
  /** Whether a dish is wanted this week at all, so that not every week ends with the same cheapest ones. */
  mood: 2,
  /** Each time the dish is in the week already. */
  used: 2,
  /** Breakfasts and snacks may come again: only for each day on which the same person has had it. */
  hadBefore: 0.3,
  /** Each dish with the same main food, eggs for example, beyond the first ones. */
  sameMain: 0.2,
  /** One more food on the shopping list; more if the rest of the pack would not last. */
  toBuy: 0.15,
  toBuyShortLived: 0.35,
  /** Calories out of reach, as a part of what the meal should bring. */
  kcalMissed: 4,
  proteinMissed: 1.5,
  recent: 1,
  speciality: 0.5,
  leftOut: 0.1,
  rating: 0.5,
  prefer: 0.6,
  cuisine: 0.5,
  /** Food that keeps a few days only belongs to the first days. */
  shortLived: 1,
  garnish: 0.6,
  /** After shopping: the part of the dish that is not at home. */
  notAtHome: 4,
  freezing: 1.2,
  freezingPerKg: 2,
  goods: 0.45,
  goodsPerKg: 1.5,
} as const;
/** Dishes with one main food before others are preferred. */
const DISHES_OF_ONE_MAIN = 2;
/** Dinners of one cuisine before another one is preferred. */
const DINNERS_OF_ONE_CUISINE = 4;
/** A dinner that is also eaten the next day needs more than one meal's food. */
const LEFTOVER_FACTOR = 1.7;

export interface Place {
  slot: Slot;
  day: number;
  eaters: readonly number[];
}
/** The rest of a pack that keeps fewer days once opened will hardly be used up. */
const SHORT_LIVED_REST = 14;

/** What the week holds so far. */
export interface SoFar {
  used: ReadonlyMap<Id, number>;
  dinnersOf: ReadonlyMap<string, number>;
  /** From 0 to 1 for each dish, drawn once per week. */
  moodOf: ReadonlyMap<Id, number>;
  /** Pots by their main food. */
  mains: ReadonlyMap<string, number>;
  /** Food that is bought anyway. */
  bought: ReadonlySet<Id>;
  /** Days on which a person eats a dish, by `eatenKey`. */
  daysOf: ReadonlyMap<string, ReadonlySet<number>>;
}
export const eatenKey = (person: number, dish: Dish): string => `${person}|${dish.id}`;

export function scoreDish(
  kitchen: Kitchen,
  dish: Dish,
  { slot, day, eaters }: Place,
  soFar: SoFar,
  random: () => number,
): number {
  const { people, recentRecipes, ratings, prefer } = kitchen.input;
  let score = WEIGHT.random * random() + WEIGHT.mood * (soFar.moodOf.get(dish.id) ?? 0);
  if (slot === 'breakfast' || slot === 'snack')
    for (const at of eaters)
      score += (WEIGHT.hadBefore * (soFar.daysOf.get(eatenKey(at, dish))?.size ?? 0)) / eaters.length;
  else score += WEIGHT.used * (soFar.used.get(dish.id) ?? 0);
  for (const main of dish.mains)
    score += WEIGHT.sameMain * Math.max(0, (soFar.mains.get(main) ?? 0) - DISHES_OF_ONE_MAIN + 1);
  if (recentRecipes.includes(dish.id)) score += WEIGHT.recent;
  if (dish.lacksSpeciality) score += WEIGHT.speciality;
  score -= WEIGHT.rating * (ratings[dish.id] ?? 0) + WEIGHT.prefer * (prefer?.[dish.id] ?? 0);
  if (slot === 'dinner' && (soFar.dinnersOf.get(dish.recipe.cuisine) ?? 0) >= DINNERS_OF_ONE_CUISINE)
    score += WEIGHT.cuisine;

  for (const at of eaters) {
    const serving = dish.servings[at]!;
    const target = kitchen.targetOf(at, day, slot);
    const missed = Math.max(0, target - serving.max[slot], serving.min[slot] - target);
    score += (WEIGHT.kcalMissed * missed) / target;
    const person = people[at]!;
    const needed = person.proteinMinG / plannedKcal(person);
    const density = serving.kcal > 0 ? serving.protein / serving.kcal : 0;
    if (density < needed) score += (WEIGHT.proteinMissed * (needed - density)) / needed;
    score += WEIGHT.leftOut * serving.leftOut;
  }

  const supply = kitchen.supplyOf(dish, day, slot);
  if (kitchen.homeFirst && supply.toBuy.length > 0) {
    const { items } = dish.recipe;
    const missing = new Set(supply.toBuy.map((food) => food.id));
    const all = items.reduce((sum, row) => sum + row.grams, 0);
    const lacks = items.reduce((sum, row) => sum + (missing.has(row.ingredientId) ? row.grams : 0), 0);
    score += (WEIGHT.notAtHome * lacks) / Math.max(1, all);
  }
  if (supply.isShortLived) score -= WEIGHT.shortLived;
  for (const { id, keepsDays } of supply.toBuy)
    if (!soFar.bought.has(id))
      score += keepsDays.opened < SHORT_LIVED_REST ? WEIGHT.toBuyShortLived : WEIGHT.toBuy;
  score += WEIGHT.garnish * supply.garnishes;
  if (supply.freeze > 0) score += WEIGHT.freezing + (WEIGHT.freezingPerKg * supply.freeze) / 1000;
  const goods = goodsRoom(dish, 1, kitchen, day, slot, soFar.bought);
  if (goods > 0) score += WEIGHT.goods + (WEIGHT.goodsPerKg * goods) / 1000;
  return score;
}

/** Room for the packs of frozen goods that have to be bought for it. */
function goodsRoom(
  dish: Dish,
  scale: number,
  kitchen: Kitchen,
  day: number,
  slot: Slot,
  bought: ReadonlySet<Id>,
): number {
  return kitchen
    .supplyOf(dish, day, slot)
    .goods.filter(({ ingredient }) => !bought.has(ingredient.id))
    .reduce(
      (sum, { ingredient, grams }) =>
        sum + freezerSpace(ingredient, packsTotal(choosePacks(Math.max(1, grams * scale), ingredient.packs))),
      0,
    );
}

/** About how much room in the freezer the dish takes for these people. */
export function roomFor(kitchen: Kitchen, dish: Dish, place: Place, bought: ReadonlySet<Id>): number {
  const { slot, day, eaters } = place;
  const { freeze, goods } = kitchen.supplyOf(dish, day, slot);
  if (freeze === 0 && goods.length === 0) return 0;
  const kcal = eaters.reduce((sum, at) => sum + kitchen.targetOf(at, day, slot), 0);
  const perScale = 2 * Math.max(1, ...eaters.map((at) => dish.servings[at]!.kcal));
  const isTwice = slot === 'dinner' && dish.recipe.leftovers.days > 0;
  const scale = (kcal / perScale) * (isTwice ? LEFTOVER_FACTOR : 1);
  return freeze * scale + goodsRoom(dish, scale, kitchen, day, slot, bought);
}

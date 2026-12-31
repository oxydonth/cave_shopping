// Finds the best dish for one place in the week and remembers what the week holds so far.
import type { Batch, Id, Meal, Slot, WeekPlan } from '../../domain/types.ts';
import { DAYS_PER_DISH } from '../limits.ts';
import type { Dish, Kitchen } from './kitchen.ts';
import { eatenKey, roomFor, scoreDish, type Place, type SoFar } from './score.ts';

/** For dinners: other days could use the dish as well, so keep it for them. Weaker in the first starts. */
const LATER = { first: 0.5, then: 0.8, from: 2 } as const;
/** Each so many grams beyond the freezer limit cost one point. */
const OVER_LIMIT_GRAMS = 250;
const PER_MINUTE_OVER = 0.02;

interface Wish extends Place {
  allowed?: (dish: Dish) => boolean;
  /** Dinner days still to come. */
  later?: readonly number[];
  /** Rather a slow dish than none. */
  orSlow?: boolean;
}
export type Chooser = ReturnType<typeof createChooser>;

export const drawMoods = (kitchen: Kitchen, random: () => number): SoFar['moodOf'] =>
  new Map(kitchen.dishes.map((dish) => [dish.id, random()]));

export function createChooser(kitchen: Kitchen, random: () => number, attempt: number) {
  const { freezerGrams } = kitchen.input;
  const used = new Map<Id, number>();
  const dinnersOf = new Map<string, number>();
  const bought = new Set<Id>();

  const daysOf = new Map<string, Set<number>>();
  const dinners = new Set<Id>();
  let room = 0;
  const mains = new Map<string, number>();
  const moodOf = drawMoods(kitchen, random);
  const soFar = { used, moodOf, mains, dinnersOf, bought, daysOf };

  /** Books a dish that is in the week, whoever chose it. */
  const take = (dish: Dish, place: Place): void => {
    room += roomFor(kitchen, dish, place, bought);
    for (const { id } of kitchen.supplyOf(dish, place.day, place.slot).toBuy) bought.add(id);
    used.set(dish.id, (used.get(dish.id) ?? 0) + 1);
    for (const main of dish.mains) mains.set(main, (mains.get(main) ?? 0) + 1);
    if (place.slot === 'dinner') {
      dinners.add(dish.id);
      dinnersOf.set(dish.recipe.cuisine, (dinnersOf.get(dish.recipe.cuisine) ?? 0) + 1);
    }
  };
  /** Books that somebody eats a dish on a day. */
  const eat = (dish: Dish, person: number, day: number): void => {
    const key = eatenKey(person, dish);
    const days = daysOf.get(key);
    if (days) days.add(day);
    else daysOf.set(key, new Set([day]));
  };

  const isRepeated = (dish: Dish, { slot, day, eaters }: Place): boolean => {
    if (slot === 'dinner' ? used.has(dish.id) : dinners.has(dish.id)) return true;
    return eaters.some((person) => {
      const days = daysOf.get(eatenKey(person, dish));
      return days !== undefined && (days.has(day) || days.size >= DAYS_PER_DISH);
    });
  };
  /** Part of the later cooking days on which the dish would do as well. */
  const suitsLater = (dish: Dish, later: readonly number[]): number =>
    later.filter(
      (day) =>
        dish.recipe.minutes.total <= kitchen.limitOn(day) && kitchen.supplyOf(dish, day, 'dinner').isFresh,
    ).length / later.length;

  const pick = (wish: Wish, relax: { time: boolean; freezer: boolean }): Dish | null => {
    const { slot, day, eaters, allowed, later = [] } = wish;
    let best: Dish | null = null;
    let least = Infinity;
    for (const dish of kitchen.choices(slot, eaters, day, relax.time)) {
      if (isRepeated(dish, wish) || (allowed && !allowed(dish))) continue;
      const needs = roomFor(kitchen, dish, wish, bought);
      if (needs > 0 && room + needs > freezerGrams && !relax.freezer) continue;
      let score = scoreDish(kitchen, dish, wish, soFar, random);
      if (later.length > 0)
        score += (attempt < LATER.from ? LATER.first : LATER.then) * suitsLater(dish, later);
      if (relax.freezer) score += needs / OVER_LIMIT_GRAMS;
      if (relax.time)
        score += PER_MINUTE_OVER * Math.max(0, dish.recipe.minutes.total - kitchen.limitOn(day));
      if (score < least) {
        least = score;
        best = dish;
      }
    }
    return best;
  };

  return {
    take,
    eat,
    reserve: (grams: number): void => void (room += grams),
    /** The best dish, or null. The freezer limit gives way before no dish at all; repair.ts sees to it. */
    choose: (wish: Wish): Dish | null =>
      pick(wish, { time: false, freezer: false }) ??
      pick(wish, { time: false, freezer: true }) ??
      (wish.orSlow ? pick(wish, { time: true, freezer: true }) : null),
  };
}

/** What a finished week holds apart from one batch, for choosing another dish in its place. */
export function soFarWithout(
  kitchen: Kitchen,
  plan: WeekPlan,
  without: Batch,
  moodOf: SoFar['moodOf'],
): SoFar {
  const used = new Map<Id, number>();
  const bought = new Set<Id>();
  const mains = new Map<string, number>();
  const daysOf = new Map<string, Set<number>>();
  const positions = new Map(kitchen.input.people.map((person, at) => [person.id, at]));
  for (const batch of plan.batches) {
    const dish = batch === without ? null : kitchen.dishOfBatch(batch);
    if (!dish) continue;
    used.set(dish.id, (used.get(dish.id) ?? 0) + 1);
    for (const main of dish.mains) mains.set(main, (mains.get(main) ?? 0) + 1);
    const day = Math.max(0, kitchen.dayOf(batch.cookDate));
    for (const { id } of kitchen.supplyOf(dish, day, 'lunch').toBuy) bought.add(id);
    for (const meal of plan.meals) {
      if (meal.batchId !== batch.id) continue;
      const key = eatenKey(positions.get(meal.personId) ?? -1, dish);
      daysOf.set(key, (daysOf.get(key) ?? new Set()).add(kitchen.dayOf(meal.date)));
    }
  }
  return { used, moodOf, mains, bought, daysOf, dinnersOf: new Map() };
}

/** Whether another dish may take the place of this batch without repeating itself. */
export function mayReplace(
  kitchen: Kitchen,
  batches: readonly Batch[],
  meals: readonly Meal[],
  batch: Batch,
  dish: Dish,
  own: readonly Meal[],
): boolean {
  const last = Math.max(...own.map((meal) => kitchen.dayOf(meal.date)));
  if (dish.recipe.leftovers.days < last - kitchen.dayOf(batch.cookDate)) return false;
  const twins = batches.filter((one) => one !== batch && kitchen.dishOfBatch(one)?.id === dish.id);
  if (twins.length === 0) return true;
  if (own.some((meal) => meal.slot === 'dinner')) return false;
  if (twins.some((twin) => twin.cookDate === batch.cookDate)) return false;
  const others = meals.filter((meal) => twins.some((twin) => twin.id === meal.batchId));
  if (others.some((meal) => meal.slot === 'dinner')) return false;
  return own.every(({ personId, date }) => {
    const days = new Set(others.filter((meal) => meal.personId === personId).map((meal) => meal.date));
    return !days.has(date) && days.size < DAYS_PER_DISH;
  });
}

/** The slot for which the dish of a batch is chosen; leftovers follow. */
export const mainSlot = (own: readonly Meal[], batch: Batch): Slot =>
  own.some((meal) => meal.slot === 'dinner')
    ? 'dinner'
    : (own.find((meal) => meal.date === batch.cookDate) ?? own[0]!).slot;

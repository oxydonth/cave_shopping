// Exact reasons why no week can exist, one person and day at a time. Whatever is not certain counts as
// possible: pieces are rounded in its favour, and food to freeze is taken for the smallest portion.
import type { Problem, Slot } from '../../domain/types.ts';
import { DAY_TOLERANCE, PORTION, SERVINGS_AT_SCALE_1, SLOTS, plannedKcal } from '../limits.ts';
import type { Dish, Kitchen } from './kitchen.ts';

/** The least that is ever cooked. */
const SMALLEST_SCALE = Math.min(...SLOTS.map((slot) => PORTION[slot].min)) / SERVINGS_AT_SCALE_1;
/** Prices tried for a calorie, in grams of protein. */
const PRICES = Array.from({ length: 21 }, (_, n) => n / 100);
const EPSILON = 1e-6;

/** What one dish can give at a meal. */
interface Range {
  min: number;
  max: number;
  /** Highest protein per kcal. */
  density: number;
}

export function proveImpossible(kitchen: Kitchen): Problem[] {
  const { input, dates } = kitchen;
  const problems: Problem[] = [];

  const possible = new Map<Dish, boolean[]>();
  const canCook = (dish: Dish, day: number, slot: Slot): boolean => {
    if (dish.recipe.minutes.total > kitchen.limitOn(day)) return false;
    const ways = kitchen.waysOf(dish);
    if (ways.some((way) => kitchen.supplyOf(way, day, slot).isFresh)) return true;
    let byDay = possible.get(dish);
    if (!byDay) possible.set(dish, (byDay = []));
    return (byDay[day] ??= ways.some((way) => kitchen.supplyAt(way, day, SMALLEST_SCALE).isFresh));
  };
  const canEat = (dish: Dish, person: number, day: number, slot: Slot): boolean => {
    if (!dish.servings[person]!.fits) return false;
    const { slots, leftovers } = dish.recipe;
    if (slots.includes(slot) && canCook(dish, day, slot)) return true;
    const isLeftover = slots.includes(slot) || (slot === 'lunch' && slots.includes('dinner'));
    for (let age = 1; isLeftover && age <= Math.min(day, leftovers.days); age++)
      if (canCook(dish, day - age, 'lunch')) return true;
    return false;
  };
  const rangeOf = (dish: Dish, person: number, slot: Slot): Range => {
    const { kcal, protein, min, max } = dish.servings[person]!;
    const { slack } = dish;
    return {
      min: Math.max(0, min[slot] - slack.kcal),
      max: max[slot] + slack.kcal,
      density: kcal > 0 ? (protein + slack.protein) / kcal : 0,
    };
  };

  input.people.forEach((person, at) => {
    const target = plannedKcal(person);
    dates.forEach((date, day) => {
      // What such a day lacks is eaten out, see closed.ts.
      if (kitchen.isClosed(day)) return;
      // A meal out or a fixed amount can excuse a day, so only days that are all free are certain.
      let isCertain = true;
      const meals: Range[][] = [];
      const kept = input.keep.batches.flatMap((batch) => {
        const dish = kitchen.dishOfBatch(batch);
        const age = day - kitchen.dayOf(batch.cookDate);
        return dish && age >= 0 && age <= dish.recipe.leftovers.days ? [{ dish, batch }] : [];
      });
      for (const slot of SLOTS) {
        const meal = kitchen.keptMealAt(at, day, slot);
        if (meal) {
          const own = kept.find(({ batch }) => batch.id === meal.batchId);
          if (meal.kind === 'batch' && meal.share === undefined && own && !(own.batch.scale > 0))
            meals.push([rangeOf(own.dish, at, slot)]);
          else isCertain = false;
          continue;
        }
        if (!kitchen.isOpen(at, day, slot)) continue;
        const usual = kitchen.usualAt(at, day, slot);
        if (usual) {
          meals.push([{ min: usual.kcal, max: usual.kcal, density: usual.protein / (usual.kcal || 1) }]);
          continue;
        }
        const ranges = kitchen.dishes
          .filter((dish) => canEat(dish, at, day, slot))
          .map((dish) => rangeOf(dish, at, slot));
        if (ranges.length === 0 && kept.length === 0) {
          const where = { severity: 'error' as const, personId: person.id, date, slot };
          problems.push(
            kitchen.lacksFreezer(at, day, slot)
              ? { code: 'freezerFull', ...where, limit: input.freezerGrams }
              : { code: 'noRecipeForSlot', ...where },
          );
          isCertain = false;
          continue;
        }
        for (const { dish, batch } of kept)
          if (batch.scale > 0) isCertain = false;
          else ranges.push(rangeOf(dish, at, slot));
        meals.push(ranges);
      }
      if (!isCertain || meals.length === 0) return;

      const about = { severity: 'error' as const, personId: person.id, date };
      const most = meals.reduce((sum, ranges) => sum + Math.max(...ranges.map(({ max }) => max)), 0);
      const least = meals.reduce((sum, ranges) => sum + Math.min(...ranges.map(({ min }) => min)), 0);
      const highest = target * (1 + DAY_TOLERANCE);
      const lowest = target * (1 - DAY_TOLERANCE);
      if (most < lowest - EPSILON)
        problems.push({ code: 'targetTooHigh', ...about, actual: target, limit: most });
      if (least > highest + EPSILON)
        problems.push({ code: 'targetTooLow', ...about, actual: target, limit: least });
      // For every price of a calorie: no day can hold more protein than this.
      const mostAt = (price: number) => {
        const best = ({ min, max, density }: Range) =>
          Math.max((density - price) * min, (density - price) * max);
        return meals.reduce((sum, ranges) => sum + Math.max(...ranges.map(best)), price * highest);
      };
      const protein = Math.min(...PRICES.map(mostAt));
      if (protein < person.proteinMinG * (1 - 1e-3))
        problems.push({ code: 'proteinTooHigh', ...about, actual: person.proteinMinG, limit: protein });
    });
  });
  return problems;
}

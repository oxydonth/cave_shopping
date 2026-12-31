// While the shops are closed only the food at home can be cooked. A meal that this gives nothing
// for is eaten out, or made of whatever is there: it counts as a meal out, so that the other meals
// keep their size and need no more than is at home. It is marked as nobody's choice.
import type { DateStr, Meal, WeekInput, WeekPlan } from '../../domain/types.ts';
import type { BuildResult } from '../build.ts';
import { SLOTS } from '../limits.ts';
import { BY_PLANNER, isByPlanner, mealKey, outKcal } from '../nutrition.ts';
import { createPortioner } from '../portions.ts';
import { validateWeek } from '../validate.ts';
import { nameBatches } from './ids.ts';
import { openKitchen, type Kitchen } from './kitchen.ts';
import { createJudge } from './repair.ts';

export function planWhileClosed(input: WeekInput, search: (input: WeekInput) => BuildResult): BuildResult {
  const { today, nextOpenDay = today } = input;
  if (nextOpenDay <= today) return search(input);
  const isClosed = (date: DateStr) => date >= today && date < nextOpenDay;

  let given = eatingOut(input, withoutDish(input));
  for (;;) {
    const result = search(given);
    if (!('closest' in result)) return { plan: withDishes(input, result.plan) };
    const { closest, problems } = result;
    // Meals that stayed open, and dishes that would take more than there is.
    const open = problems.flatMap(({ code, personId, date, slot }) =>
      code === 'missingMeal' && personId && date && slot ? [{ personId, date, slot }] : [],
    );
    const short = new Set(
      problems.filter((p) => p.code === 'shopsClosed' && p.severity === 'error').map((p) => p.batchId),
    );
    const known = new Set(given.keep.meals.map(mealKey));
    const unmet = [...open, ...closest.meals.filter((meal) => short.has(meal.batchId))].filter(
      (meal) => isClosed(meal.date) && !known.has(mealKey(meal)),
    );
    if (unmet.length === 0) return result;
    given = eatingOut(given, unmet);
  }
}

/** Dishes tried for one meal. */
const TRIED = 6;
const MAIN_FIRST = ['dinner', 'lunch', 'breakfast', 'snack'] as const;

/**
 * The search can give a meal up although a dish for it is at home. Such a meal gets one after all,
 * if everything else can stay as it is.
 */
function withDishes(input: WeekInput, plan: WeekPlan): WeekPlan {
  const { people, recipes, ingredients, open, seed } = input;
  const chosen = new Set(input.keep.meals.map(mealKey));
  const portioner = createPortioner(people, recipes, ingredients);
  const taken = open.flatMap((other) => other.batches.map((batch) => batch.id));
  let filled = plan;
  // Opened again only when a dish was added: it then has less food at home.
  let kitchen: Kitchen | null = null;
  const given = plan.meals.filter((meal) => isByPlanner(meal) && !chosen.has(mealKey(meal)));
  // One pot for all who go without at that meal, else one for each. Dinners come first.
  const groups = MAIN_FIRST.flatMap((slot) =>
    [...new Set(given.map((meal) => meal.date))].flatMap((date) => {
      const all = given.filter((meal) => meal.date === date && meal.slot === slot);
      return all.length > 1 ? [all, ...all.map((meal) => [meal])] : all.map((meal) => [meal]);
    }),
  );
  for (const group of groups) {
    const { date, slot } = group[0]!;
    const meant = new Set(group.map(mealKey));
    if (filled.meals.some((meal) => meant.has(mealKey(meal)) && !isByPlanner(meal))) continue;
    const rest = filled.meals.filter((meal) => !meant.has(mealKey(meal)));
    const keep = { batches: filled.batches, meals: rest };
    kitchen ??= openKitchen({ ...input, keep: { batches: filled.batches, meals: filled.meals } });
    const eaters = group.map(({ personId }) => people.findIndex((one) => one.id === personId));
    // The other meals of that day stay as they are, so the dish has to bring what was counted for it.
    const kcal = group.map((meal, at) => outKcal(meal, people[eaters[at]!]!));
    const dishes = kitchen.fromHome(slot, eaters, kitchen.dayOf(date), kcal);
    const { from } = kitchen;
    const errorsOf = (week: WeekPlan) =>
      validateWeek(week, people, recipes, ingredients, { ...input, from }).filter(
        (problem) => problem.severity === 'error',
      ).length;
    const before = dishes.length > 0 ? errorsOf(filled) : 0;
    for (const dish of dishes.slice(0, TRIED)) {
      const batch = { id: 'new-0', recipeId: dish.recipe.id, scale: 0, cookDate: date };
      const meals = group.map(({ personId }) => ({
        personId,
        date,
        slot,
        kind: 'batch' as const,
        batchId: batch.id,
      }));
      const draft = { ...filled, batches: [...filled.batches, batch], meals: [...rest, ...meals] };
      const next = createJudge(kitchen, portioner).judge(draft, keep).plan;
      if (errorsOf(next) > before) continue;
      const known = new Set(filled.batches.map((one) => one.id));
      filled = nameBatches(next, known, taken, seed);
      kitchen = null;
      break;
    }
  }
  return filled;
}

function eatingOut(input: WeekInput, meals: readonly Omit<Meal, 'kind'>[]): WeekInput {
  if (meals.length === 0) return input;
  const out = new Map(
    meals.map(({ personId, date, slot }): [string, Meal] => [
      mealKey({ personId, date, slot }),
      { personId, date, slot, kind: 'eatenOut', share: BY_PLANNER },
    ]),
  );
  return { ...input, keep: { ...input.keep, meals: [...input.keep.meals, ...out.values()] } };
}

/** The meals of closed days that no dish can be cooked for from the food at home. */
function withoutDish(input: WeekInput): Omit<Meal, 'kind'>[] {
  const kitchen = openKitchen(input);
  const none: Omit<Meal, 'kind'>[] = [];
  input.people.forEach(({ id: personId }, person) => {
    for (const slot of SLOTS) {
      // A pot cooked on an earlier day can still give this meal.
      let hasDish = false;
      kitchen.dates.forEach((date, day) => {
        if (!kitchen.isClosed(day)) return;
        hasDish ||=
          kitchen.choices(slot, [person], day, true).length > 0 ||
          (slot === 'lunch' && kitchen.choices('dinner', [person], day, true).length > 0);
        if (!hasDish && kitchen.isOpen(person, day, slot) && !kitchen.usualAt(person, day, slot))
          none.push({ personId, date, slot });
      });
    }
  });
  return none;
}

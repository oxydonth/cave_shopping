// While the shops are closed only the food at home can be cooked. A meal that this gives nothing
// for is eaten out, or made of whatever is there: it counts as a meal out, so that the other meals
// keep their size and need no more than is at home.
import type { DateStr, Meal, WeekInput } from '../../domain/types.ts';
import type { BuildResult } from '../build.ts';
import { SLOTS } from '../limits.ts';
import { mealKey } from '../nutrition.ts';
import { openKitchen } from './kitchen.ts';

export function planWhileClosed(input: WeekInput, search: (input: WeekInput) => BuildResult): BuildResult {
  const { today, nextOpenDay = today } = input;
  if (nextOpenDay <= today) return search(input);
  const isClosed = (date: DateStr) => date >= today && date < nextOpenDay;

  let given = eatingOut(input, withoutDish(input));
  for (;;) {
    const result = search(given);
    if (!('closest' in result)) return result;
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

function eatingOut(input: WeekInput, meals: readonly Omit<Meal, 'kind'>[]): WeekInput {
  if (meals.length === 0) return input;
  const out = new Map(
    meals.map(({ personId, date, slot }): [string, Meal] => [
      mealKey({ personId, date, slot }),
      { personId, date, slot, kind: 'eatenOut' },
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

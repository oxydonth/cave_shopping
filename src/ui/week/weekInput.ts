// Step 2b owns this: everything both ways of building a week need (WP-6, "Build a
// week"). WP13 later fills `ratings`. Stand-in: no `usual` dishes, no recent ones.
import type { DateStr, GuestMeal, Keep, Meal, Settings, WeekInput, WeekPlan } from '../../domain/types.ts';
import { addDays, mealKey, shopOpen, shoppingDayFor, SLOTS } from '../model/logic.ts';
import { newId, type Snapshot } from '../port.ts';

export interface WeekChoices {
  /** The plan that is built again; its past, cooked and eaten-out meals are kept. */
  plan?: WeekPlan | null;
  seed?: number;
  cookDays?: number;
  keep?: Keep;
  guests?: GuestMeal[];
}

/** The usual trip before the week, or in the middle of a week the next open day, today included. */
function firstTrip(weekStart: DateStr, today: DateStr, settings: Settings): DateStr {
  const region = settings.holidayRegion;
  let trip = shoppingDayFor(weekStart, settings.shoppingWeekday, region);
  if (trip >= today) return trip;
  trip = today;
  while (!shopOpen(trip, region)) trip = addDays(trip, 1);
  return trip;
}

/** The days before `first`: whatever is not in `meals` counts as skipped, or it would be planned. */
function skippedBefore(
  first: DateStr,
  weekStart: DateStr,
  people: Snapshot['people'],
  meals: Meal[],
): Meal[] {
  const there = new Set(meals.map(mealKey));
  const skipped: Meal[] = [];
  for (let n = 0; n < 7 && addDays(weekStart, n) < first; n++)
    for (const { id, slotShares } of people)
      for (const slot of SLOTS.filter((one) => slotShares[one] > 0)) {
        const meal: Meal = { personId: id, date: addDays(weekStart, n), slot, kind: 'skipped' };
        if (!there.has(mealKey(meal))) skipped.push(meal);
      }
  return skipped;
}

export function weekInput(
  s: Snapshot,
  today: DateStr,
  weekStart: DateStr,
  choices: WeekChoices = {},
): WeekInput {
  const { settings, recipes, ingredients } = s;
  const plan = choices.plan ?? null;
  const cooked = new Set(plan?.batches.filter((b) => b.cooked).map((b) => b.id));
  const meals =
    plan?.meals.filter((m) => m.date < today || m.kind !== 'batch' || cooked.has(m.batchId ?? '')) ?? [];
  // Also the batches of past meals that are not marked as cooked: a kept meal without
  // its batch points nowhere.
  const used = new Set(meals.map((m) => m.batchId));
  const batches = plan?.batches.filter((b) => b.cooked || used.has(b.id)) ?? [];
  const shoppingDay = plan?.shoppingDay ?? firstTrip(weekStart, today, settings);
  // A first week starts with its trip, unless that is after the week: before it there
  // is nothing to cook with. The usual trip is before the week and skips nothing.
  const waits = !plan && shoppingDay > today && shoppingDay <= addDays(weekStart, 6);
  const first = waits ? shoppingDay : today;
  const open = s.plans.filter((p) => p.id !== plan?.id && p.batches.some((b) => !b.cooked));
  const freezer = settings.freezerWeek;
  return {
    id: plan?.id ?? newId(),
    weekStart,
    shoppingDay,
    people: s.planningPeople,
    recipes,
    ingredients,
    // The whole stock: `buildWeek` reserves the food of `open` itself.
    today,
    open,
    stock: s.stock,
    seed: choices.seed ?? 1,
    freezerGrams: freezer?.weekStart === weekStart ? freezer.grams : settings.freezerGrams,
    cookDays: choices.cookDays ?? 5,
    keep: choices.keep ?? {
      batches,
      meals: [...meals, ...skippedBefore(first, weekStart, s.planningPeople, meals)],
    },
    recentRecipes: [],
    guests: choices.guests ?? plan?.guests ?? [],
    timeLimits: settings.timeLimits,
    ratings: {},
  };
}

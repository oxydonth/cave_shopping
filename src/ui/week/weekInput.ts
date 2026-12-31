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

/** The first day from today on which the shops are open. */
function nextOpen(today: DateStr, region: string | null): DateStr {
  let day = today;
  while (!shopOpen(day, region)) day = addDays(day, 1);
  return day;
}

/** The usual trip before the week, or in the middle of a week the next open day. */
function firstTrip(weekStart: DateStr, today: DateStr, settings: Settings): DateStr {
  const region = settings.holidayRegion;
  const usual = shoppingDayFor(weekStart, settings.shoppingWeekday, region);
  return usual >= today ? usual : nextOpen(today, region);
}

/** The days before today: whatever is not in `meals` counts as skipped, or it would be planned. */
export function skippedBefore(
  today: DateStr,
  weekStart: DateStr,
  people: Snapshot['people'],
  meals: Meal[],
): Meal[] {
  const there = new Set(meals.map(mealKey));
  const skipped: Meal[] = [];
  for (let n = 0; n < 7 && addDays(weekStart, n) < today; n++)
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
  // While the shops are closed only food at home is planned with, see `WeekInput`.
  const opens = nextOpen(today, settings.holidayRegion);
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
    ...(opens > today && { nextOpenDay: opens }),
    open,
    stock: s.stock,
    seed: choices.seed ?? 1,
    freezerGrams: freezer?.weekStart === weekStart ? freezer.grams : settings.freezerGrams,
    cookDays: choices.cookDays ?? 5,
    keep: choices.keep ?? {
      batches,
      meals: [...meals, ...skippedBefore(today, weekStart, s.planningPeople, meals)],
    },
    recentRecipes: [],
    // No `eaten`: nothing in the app says that a meal of today has been eaten. Cooked is not
    // eaten, and what is not known to be eaten counts as still to come (WP-4).
    guests: choices.guests ?? plan?.guests ?? [],
    timeLimits: settings.timeLimits,
    ratings: {},
  };
}

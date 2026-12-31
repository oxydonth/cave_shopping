// Step 2b owns this: everything both ways of building a week need (WP-6, "Build a
// week"). WP13 later fills `ratings`. Stand-in: no `usual` dishes, no recent ones.
import type { DateStr, GuestMeal, Keep, WeekInput, WeekPlan } from '../../domain/types.ts';
import { shoppingDayFor } from '../model/logic.ts';
import { newId, type Snapshot } from '../port.ts';

export interface WeekChoices {
  /** The plan that is built again; its past, cooked and eaten-out meals are kept. */
  plan?: WeekPlan | null;
  seed?: number;
  cookDays?: number;
  keep?: Keep;
  guests?: GuestMeal[];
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
  const open = s.plans.filter((p) => p.id !== plan?.id && p.batches.some((b) => !b.cooked));
  const freezer = settings.freezerWeek;
  return {
    id: plan?.id ?? newId(),
    weekStart,
    shoppingDay:
      plan?.shoppingDay ?? shoppingDayFor(weekStart, settings.shoppingWeekday, settings.holidayRegion),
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
    keep: choices.keep ?? { batches, meals },
    recentRecipes: [],
    guests: choices.guests ?? plan?.guests ?? [],
    timeLimits: settings.timeLimits,
    ratings: {},
  };
}

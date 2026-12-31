// Step 2b owns this: everything both ways of building a week need (WP-6, "Build a
// week"). WP13 later fills `ratings`. Stand-in: no `usual` dishes, no recent ones.
import type { DateStr, GuestMeal, Keep, WeekInput, WeekPlan } from '../../domain/types.ts';
import { planningStock } from '../model/inventory.ts';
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
  const cooked = plan?.batches.filter((b) => b.cooked) ?? [];
  const cookedIds = new Set(cooked.map((b) => b.id));
  const kept = plan?.meals.filter(
    (m) => m.date < today || m.kind !== 'batch' || cookedIds.has(m.batchId ?? ''),
  );
  const open = s.plans.filter((p) => p.id !== plan?.id);
  const freezer = settings.freezerWeek;
  return {
    id: plan?.id ?? newId(),
    weekStart,
    shoppingDay:
      plan?.shoppingDay ?? shoppingDayFor(weekStart, settings.shoppingWeekday, settings.holidayRegion),
    people: s.planningPeople,
    recipes,
    ingredients,
    stock: planningStock(plan, open, s.stock, recipes, ingredients, today),
    seed: choices.seed ?? 1,
    freezerGrams: freezer?.weekStart === weekStart ? freezer.grams : settings.freezerGrams,
    cookDays: choices.cookDays ?? 5,
    keep: choices.keep ?? { batches: cooked, meals: kept ?? [] },
    recentRecipes: [],
    guests: choices.guests ?? plan?.guests ?? [],
    timeLimits: settings.timeLimits,
    ratings: {},
  };
}

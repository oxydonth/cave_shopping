// What the port works out again after every change and every sync (WP-6, "People for
// planning" and "After a sync that merged two edits"): amounts that no longer fit, the
// problems of each week and, through `writeFollowing`, the shopping list.
import type { Batch, DateStr, Id, Ingredient, Meal, Problem, Recipe, WeekPlan } from '../../domain/types.ts';
import { currentPlans, openPlans } from '../model/deriveList.ts';
import {
  addDays,
  createPortioner,
  guestShare,
  mealKey,
  shopOpen,
  validateWeek,
  type Portioner,
} from '../model/logic.ts';
import type { PlanningPerson, Snapshot } from '../port.ts';

export interface Catalogue {
  recipes: ReadonlyMap<Id, Recipe>;
  ingredients: ReadonlyMap<Id, Ingredient>;
}

export type Stored = Pick<Snapshot, 'plans' | 'planInfo' | 'settings' | 'stock'>;

/** The weeks in use that are not over. */
const running = (data: Pick<Snapshot, 'plans' | 'planInfo'>, today: DateStr): WeekPlan[] =>
  currentPlans(data).filter((plan) => addDays(plan.weekStart, 6) >= today);

function check(
  plan: WeekPlan,
  data: Stored,
  people: PlanningPerson[],
  { recipes, ingredients }: Catalogue,
  today: DateStr,
): Problem[] {
  const { settings, stock } = data;
  const freezer = settings.freezerWeek;
  let opens = today;
  while (!shopOpen(opens, settings.holidayRegion)) opens = addDays(opens, 1);
  return validateWeek(plan, people, recipes, ingredients, {
    today,
    from: today,
    ...(opens > today && { nextOpenDay: opens }),
    open: openPlans(data, today).filter((other) => other.id !== plan.id),
    stock,
    freezerGrams: freezer?.weekStart === plan.weekStart ? freezer.grams : settings.freezerGrams,
    timeLimits: settings.timeLimits,
  });
}

/** Less too much than this is a matter of rounding. */
const TOO_MUCH = 1 + 1e-6;

const eatingFrom = (plan: WeekPlan, batchId: Id): Meal[] =>
  plan.meals.filter((meal) => meal.kind === 'batch' && meal.batchId === batchId);

/** The part of a pot that its meals and guests ask for. */
function asked(plan: WeekPlan, batch: Batch): number {
  let sum = 0;
  for (const guest of plan.guests) if (guest.batchId === batch.id) sum += guestShare(guest, batch.scale);
  for (const meal of eatingFrom(plan, batch.id)) sum += meal.share ?? 0;
  return sum;
}

/**
 * This pot worked out anew, by itself: whatever else its eaters have on those days counts as a
 * usual meal. So the result depends on no other pot's amounts, and on no day.
 */
function solveAlone(plan: WeekPlan, batch: Batch, portioner: Portioner): WeekPlan {
  const mine = eatingFrom(plan, batch.id);
  const days = new Set(mine.map((meal) => `${meal.personId}|${meal.date}`));
  const beside = plan.meals
    .filter((meal) => !mine.includes(meal) && days.has(`${meal.personId}|${meal.date}`))
    .map((meal): Meal => {
      if (meal.kind !== 'batch') return meal;
      const { personId, date, slot } = meal;
      return { personId, date, slot, kind: 'eatenOut' };
    });
  const guests = plan.guests.filter((guest) => guest.batchId === batch.id);
  return portioner.solve({ ...plan, batches: [batch], meals: [...mine, ...beside], guests }).plan;
}

/**
 * The plans as they are shown and cooked. A pot that is not cooked and of which more is asked than
 * it holds, as after both phones added guests, gets new amounts. They follow from the stored rows
 * alone, so both phones show the same, on every day, without writing it: the app's own change never
 * beats what a person saved. Cooking the pot stores them, and so does a screen that saves the week.
 *
 * A meal with no share at all marks a pot that a screen left so on purpose: guests who joined
 * a dish that was cooked already without being marked.
 */
export function portioned(
  data: Pick<Snapshot, 'plans' | 'planInfo'>,
  people: PlanningPerson[],
  { recipes, ingredients }: Catalogue,
): WeekPlan[] {
  let portioner: Portioner | undefined;
  const changed = new Map<Id, WeekPlan>();
  for (const stored of currentPlans(data)) {
    let plan = stored;
    for (const batch of stored.batches) {
      if (batch.cooked || !(asked(stored, batch) > TOO_MUCH)) continue;
      if (eatingFrom(stored, batch.id).some((meal) => meal.share === 0)) continue;
      portioner ??= createPortioner(people, recipes, ingredients);
      const solved = solveAlone(stored, batch, portioner);
      const made = solved.batches[0]!;
      // Of an unknown dish nothing can be worked out.
      if (!(asked(solved, made) <= TOO_MUCH)) continue;
      const meals = new Map(eatingFrom(solved, batch.id).map((meal) => [mealKey(meal), meal]));
      plan = {
        ...plan,
        batches: plan.batches.map((one) => (one.id === batch.id ? { ...one, scale: made.scale } : one)),
        meals: plan.meals.map((meal) => {
          const found = meals.get(mealKey(meal));
          // As `saveWeek` stores it.
          return found ? { ...found, share: Math.min(1, found.share!) } : meal;
        }),
      };
    }
    if (plan !== stored) changed.set(stored.id, plan);
  }
  return changed.size === 0 ? data.plans : data.plans.map((plan) => changed.get(plan.id) ?? plan);
}

/** By plan, for every week in use: what a person should be told. */
export const problemsOf = (
  data: Stored,
  people: PlanningPerson[],
  catalogue: Catalogue,
  today: DateStr,
): Record<Id, Problem[]> =>
  Object.fromEntries(
    running(data, today).map((plan) => [plan.id, check(plan, data, people, catalogue, today)]),
  );

/**
 * What the list depends on: what people entered, not what the app itself wrote. After a sync the
 * list is derived only if this differs from the last time, so that two phones that calculate
 * differently, such as two versions of the app, do not rewrite each other's rows for ever.
 */
export function listInputs(s: Snapshot, today: DateStr): string {
  const entered = s.list.filter((row) => row.source !== 'plan' || row.checked || row.finished);
  return JSON.stringify([
    today,
    s.plans,
    [...s.planInfo],
    s.stock,
    s.settings,
    s.people,
    s.shops,
    entered.map((r) => [r.id, r.ingredientId, r.weekPlanId, r.list, r.checked, r.checkedPacks, r.finished]),
  ]);
}

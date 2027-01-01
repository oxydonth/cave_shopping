// What the port works out again after every change and every sync (WP-6, "People for
// planning" and "After a sync that merged two edits"): amounts that no longer fit, the
// problems of each week and, through `writeFollowing`, the shopping list.
import type {
  Ask,
  Batch,
  DateStr,
  Id,
  Ingredient,
  Meal,
  Problem,
  Recipe,
  WeekPlan,
} from '../../domain/types.ts';
import { currentPlans, openPlans } from '../model/deriveList.ts';
import {
  addDays,
  createPortioner,
  deriveSwaps,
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
 * This pot worked out anew, every other pot, meal and guest left as it is: the days are filled up
 * around what is really eaten on them. No `from`, so the result depends on no day.
 */
function solveAround(plan: WeekPlan, batch: Batch, portioner: Portioner): WeekPlan {
  const keep = {
    batches: plan.batches.filter((other) => other.id !== batch.id),
    meals: plan.meals.filter((meal) => meal.kind === 'batch' && meal.batchId !== batch.id),
  };
  return portioner.solve(plan, { keep }).plan;
}

const inCookingOrder = (a: Batch, b: Batch): number =>
  a.cookDate.localeCompare(b.cookDate) || a.id.localeCompare(b.id);

/**
 * What is to be asked about pots that are due (lactose-free.md): the foods whose version would be
 * new. The stored products of the pots are shown as they are; only edits change them.
 */
export function asks(
  data: Pick<Snapshot, 'plans' | 'planInfo'>,
  people: PlanningPerson[],
  { recipes, ingredients }: Catalogue,
  today: DateStr,
): Ask[] {
  return currentPlans(data).flatMap((plan) => deriveSwaps(plan, people, recipes, ingredients, today).ask);
}

/**
 * The plans as they are shown and cooked. A pot that is not cooked and of which more is asked than
 * it holds, as after both phones added guests, gets new amounts. They follow from the stored rows
 * and the day, so both phones show the same, without writing it: the app's own change never beats
 * what a person saved. Cooking the pot stores them, and so does a screen that saves the week.
 *
 * A pot of a day before today keeps what is stored, marked as cooked or not: it may have been eaten
 * so, and reading it must not change what the app says of that day. Today's pot is still worked
 * out: as for the planner it is still to be cooked, and whoever joined must be fed.
 *
 * Of several such pots each is worked out after those cooked before it: cooking them in that order
 * stores what was there already, so the amounts of the next one stay.
 *
 * A meal with no share at all marks a pot that a screen left so on purpose: guests who joined
 * a dish that was cooked already without being marked.
 */
export function portioned(
  data: Pick<Snapshot, 'plans' | 'planInfo'>,
  people: PlanningPerson[],
  { recipes, ingredients }: Catalogue,
  today: DateStr,
): WeekPlan[] {
  let portioner: Portioner | undefined;
  const changed = new Map<Id, WeekPlan>();
  for (const stored of currentPlans(data)) {
    let plan = stored;
    for (const batch of [...stored.batches].sort(inCookingOrder)) {
      if (batch.cooked || batch.cookDate < today || !(asked(stored, batch) > TOO_MUCH)) continue;
      if (eatingFrom(stored, batch.id).some((meal) => meal.share === 0)) continue;
      portioner ??= createPortioner(people, recipes, ingredients);
      const solved = solveAround(plan, batch, portioner);
      const made = solved.batches.find((one) => one.id === batch.id)!;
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

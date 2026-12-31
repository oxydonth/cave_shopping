// What the port works out again after every change and every sync (WP-6, "People for
// planning" and "After a sync that merged two edits"): amounts that no longer fit, the
// problems of each week and, through `writeFollowing`, the shopping list.
import type { DateStr, Id, Ingredient, Problem, Recipe, WeekPlan } from '../../domain/types.ts';
import { currentPlans, openPlans } from '../model/deriveList.ts';
import { addDays, createPortioner, shopOpen, validateWeek } from '../model/logic.ts';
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

const errorsOf = (problems: Problem[]) => problems.filter((p) => p.severity === 'error');

/**
 * The plans with amounts that add up. Where the shares of a pot do not, as after both phones
 * added guests, `solve` gives the amounts anew, from today on. The same data gives the same
 * result, so both phones show the same without writing it. It cannot be written as the app's
 * own change: that never beats what a person saved. A screen that saves the week stores it.
 * Pots due today or earlier may be on the stove: they keep their amounts. Anything else that
 * no longer fits, such as after a new target, changes no plan by itself.
 */
export function portioned(
  data: Stored,
  people: PlanningPerson[],
  catalogue: Catalogue,
  today: DateStr,
): WeekPlan[] {
  const changed = new Map<Id, WeekPlan>();
  for (const plan of running(data, today)) {
    const errors = errorsOf(check(plan, data, people, catalogue, today));
    const later = new Set(plan.batches.filter((b) => !b.cooked && b.cookDate > today).map((b) => b.id));
    if (!errors.some((p) => p.code === 'sharesWrong' && later.has(p.batchId ?? ''))) continue;
    const keep = {
      batches: plan.batches.filter((b) => !later.has(b.id)),
      meals: plan.meals.filter((m) => m.kind !== 'batch' || !later.has(m.batchId ?? '')),
    };
    const portioner = createPortioner(people, catalogue.recipes, catalogue.ingredients);
    const solved = portioner.solve(plan, { from: today, keep }).plan;
    if (errorsOf(check(solved, data, people, catalogue, today)).length < errors.length)
      changed.set(plan.id, solved);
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

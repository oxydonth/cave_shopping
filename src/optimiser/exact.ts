// The check with the real portions, the real stock and every rule. A week that fails it is never shown.
import type { Batch, Id, Keep, Problem, WeekPlan } from '../domain/types.ts';
import { fixedParts, isUsual } from '../logic/fixed.ts';
import { potOf } from '../logic/pot.ts';
import { createPortioner } from '../logic/portions.ts';
import { withSwaps } from '../logic/swaps.ts';
import { checkFreshness, validateWeek } from '../logic/validate.ts';
import { planOf, type Pattern } from './model.ts';
import { priceWeek, type Priced } from './price.ts';
import type { World } from './world.ts';

export interface Solved {
  plan: WeekPlan;
  /** Errors of the rules; empty for a valid week. */
  errors: Problem[];
}
export interface Judged extends Solved {
  priced: Priced;
  /** Valid, and everything in it can be bought there. */
  isGood: boolean;
}
export type Judge = ReturnType<typeof createJudge>;

const errorsOf = (problems: readonly Problem[]): Problem[] =>
  problems.filter((problem) => problem.severity === 'error');

/** Dishes that were not chosen here: kept ones and those of every day. */
export function keptIn({ week }: World, plan: WeekPlan): Set<Id> {
  const personById = new Map(week.people.map((person) => [person.id, person]));
  const ids = new Set(week.keep.batches.map((batch) => batch.id));
  for (const batch of plan.batches) {
    const recipe = potOf(week.recipes, batch);
    const meals = plan.meals.filter((meal) => meal.batchId === batch.id);
    if (!recipe || meals.every((meal) => isUsual(meal, recipe, personById.get(meal.personId))))
      ids.add(batch.id);
  }
  return ids;
}

export function createJudge(world: World) {
  const { week, kitchen, trip } = world;
  const { people, recipes, ingredients, eaten, timeLimits, cookDays } = week;
  const portioner = createPortioner(people, recipes, ingredients);
  const solved = new Map<string, Solved>();
  const judged = new Map<string, Judged>();
  const names = new Map<Pattern, number>();
  let solves = 0;

  const options = { ...week, tripDay: trip, from: kitchen.from };
  const asBought = (plan: WeekPlan): WeekPlan => ({ ...plan, shoppingDay: week.shoppingDay });
  /** Every rule, whatever the shop. */
  const rules = (plan: WeekPlan): Problem[] =>
    errorsOf(validateWeek(asBought(plan), people, recipes, ingredients, options));
  const portion = (draft: WeekPlan, keep: Keep): Solved => {
    solves++;
    const fixed = fixedParts(keep, kitchen.from, eaten);
    // Who eats from a pot decides which products it gets, except where it may be cooked already.
    const made = withSwaps(draft, people, recipes, ingredients, (batch: Batch) => fixed.batch(batch));
    const { plan, problems } = portioner.solve(made, {
      keep,
      from: kitchen.from,
      eaten,
      timeLimits,
      cookDays,
    });
    const errors = errorsOf(problems);
    if (errors.length > 0) return { plan, errors };
    return { plan, errors: errorsOf(checkFreshness(asBought(plan), people, recipes, ingredients, options)) };
  };
  const nameOf = (pattern: Pattern): number => {
    let name = names.get(pattern);
    if (name === undefined) names.set(pattern, (name = names.size));
    return name;
  };
  /** The real portions of these dishes; asked for again it costs nothing, whatever the shop. */
  const solve = (pattern: Pattern, chosen: readonly number[]): Solved => {
    const key = `${nameOf(pattern)}|${chosen.join()}`;
    let found = solved.get(key);
    if (!found) solved.set(key, (found = portion(planOf(world, pattern, chosen), pattern.keep)));
    return found;
  };
  const inShops = (one: Solved, shops: readonly number[]): Judged => {
    const priced = priceWeek(world, one.plan, shops, keptIn(world, one.plan));
    return { ...one, priced, isGood: one.errors.length === 0 && errorsOf(priced.problems).length === 0 };
  };
  const judge = (pattern: Pattern, chosen: readonly number[], shops: readonly number[]): Judged => {
    const key = `${nameOf(pattern)}|${chosen.join()}|${shops.join()}`;
    let found = judged.get(key);
    if (!found) judged.set(key, (found = inShops(solve(pattern, chosen), shops)));
    return found;
  };

  return {
    solve,
    judge,
    /** A finished week, such as the one the pattern was taken from. */
    judgePlan: (plan: WeekPlan, shops: readonly number[]): Judged =>
      inShops({ plan, errors: rules(plan) }, shops),
    rules,
    solves: () => solves,
  };
}

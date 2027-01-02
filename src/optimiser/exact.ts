// The check with the real portions, the real stock and every rule. A week that fails it is never shown.
import type { Batch, Id, Keep, Problem, WeekPlan } from '../domain/types.ts';
import { fixedParts, isUsual } from '../logic/fixed.ts';
import { potOf } from '../logic/pot.ts';
import { createPortioner } from '../logic/portions.ts';
import { withSwaps } from '../logic/swaps.ts';
import { nameBatches } from '../logic/week/ids.ts';
import { checkFreshness, validateWeek } from '../logic/validate.ts';
import { BROKEN, PER_MISSED } from './limits.ts';
import { planOf, type Pattern } from './model.ts';
import { priceWeek, type Priced } from './price.ts';
import type { World } from './world.ts';

export interface Solved {
  plan: WeekPlan;
  /** Errors of the rules; empty for a valid week. */
  errors: Problem[];
  /**
   * Cents for days, and for a week, that miss their calories although no rule is broken: beside a meal
   * out or a skipped one a dish may be as large or as small as it can be, and still not be enough or be
   * too much. It counts as on all other days in the search, so that other dishes are chosen if there are.
   */
  missed: number;
}
export interface Judged extends Solved {
  priced: Priced;
  /** Valid, and everything in it can be bought there. */
  isGood: boolean;
}
export type Judge = ReturnType<typeof createJudge>;

const errorsOf = (problems: readonly Problem[]): Problem[] =>
  problems.filter((problem) => problem.severity === 'error');

const CALORIES: ReadonlySet<string> = new Set(['dayOver', 'dayUnder', 'weekOver', 'weekUnder']);
const missedIn = (problems: readonly Problem[]): number =>
  problems
    .filter(({ code }) => CALORIES.has(code))
    .reduce((sum, { actual = 0, limit = 0 }) => sum + BROKEN + PER_MISSED.kcal * Math.abs(actual - limit), 0);

/** What a week costs when it is compared with another one in the same shop. */
export const costOf = ({ priced, missed }: Judged): number => priced.scoreCents + missed;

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
  const { week, input, kitchen, trip, replaced } = world;
  const { people, recipes, ingredients, eaten, timeLimits, cookDays } = week;
  const portioner = createPortioner(people, recipes, ingredients);
  const solved = new Map<string, Solved>();
  const judged = new Map<string, Judged>();
  const names = new Map<Pattern, number>();
  let solves = 0;

  const keptIds = new Set(week.keep.batches.map((batch) => batch.id));
  const taken = [...replaced, ...week.open.flatMap((other) => other.batches.map((batch) => batch.id))];
  /**
   * With the ids that the week is stored with. Of two dishes on one day the id decides which one takes its
   * food first, so the week that is checked here has to be the one that is cooked.
   */
  const named = (plan: WeekPlan): WeekPlan => nameBatches(plan, keptIds, taken, input.seed);

  const options = { ...week, tripDay: trip, from: kitchen.from };
  const asBought = (plan: WeekPlan): WeekPlan => ({ ...plan, shoppingDay: week.shoppingDay });
  const validate = (plan: WeekPlan): Problem[] =>
    validateWeek(asBought(plan), people, recipes, ingredients, options);
  /** Every rule, whatever the shop. */
  const rules = (plan: WeekPlan): Problem[] => errorsOf(validate(plan));
  const portion = (draft: WeekPlan, keep: Keep): Solved => {
    solves++;
    const fixed = fixedParts(keep, kitchen.from, eaten);
    // Who eats from a pot decides which products it gets, except where it may be cooked already.
    const made = withSwaps(draft, people, recipes, ingredients, (batch: Batch) => fixed.batch(batch));
    const { plan, problems } = portioner.solve(named(made), {
      keep,
      from: kitchen.from,
      eaten,
      timeLimits,
      cookDays,
    });
    const errors = errorsOf(problems);
    const missed = missedIn(problems);
    if (errors.length > 0) return { plan, errors, missed };
    const freshness = errorsOf(checkFreshness(asBought(plan), people, recipes, ingredients, options));
    return { plan, errors: freshness, missed };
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
    judgePlan(given: WeekPlan, shops: readonly number[]): Judged {
      const plan = named(given);
      const problems = validate(plan);
      return inShops({ plan, errors: errorsOf(problems), missed: missedIn(problems) }, shops);
    },
    rules,
    solves: () => solves,
  };
}

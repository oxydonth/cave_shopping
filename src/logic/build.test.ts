// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import type { WeekInput, WeekPlan } from '../domain/types.ts';
import { buildWeek } from './build.ts';
import { person, weekInput } from './test/inputs.ts';
import { runs } from './test/random-week.ts';
import { simpleCheck } from './test/simple-check.ts';
import { validateWeek } from './validate.ts';

const real = { recipes, ingredients };

/** The week, or the reasons in the message. Checked by both checkers. */
function found(input: WeekInput): WeekPlan {
  const result = buildWeek(input);
  if (!('plan' in result)) throw new Error(JSON.stringify(result.impossible));
  const { plan } = result;
  const problems = validateWeek(plan, input.people, input.recipes, input.ingredients, input);
  expect(problems.filter((problem) => problem.severity === 'error')).toEqual([]);
  if (input.keep.meals.length === 0)
    expect(simpleCheck(plan, input.people, input.recipes, input.ingredients)).toEqual([]);
  return plan;
}

describe('with the real dishes', () => {
  it.each([
    [1200, 1200],
    [1200, 3000],
    [1450, 2150],
    [1750, 2650],
    [3000, 3000],
  ])('finds every week for %d and %d kcal, with and without a freezer', (one, two) => {
    for (let seed = 1; seed <= runs(30); seed++)
      for (const freezerGrams of [0, 1500]) {
        const people = [person('person-a', one), person('person-b', two)];
        const plan = found(weekInput(seed, people, { ...real, freezerGrams }));
        expect(new Set(plan.batches.map((batch) => batch.recipeId)).size).toBeGreaterThanOrEqual(15);
      }
  });
});

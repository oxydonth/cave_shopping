// privacy: sample-data
// Whole weeks for an invented person who takes lactose-free products, looked at by a second checker
// that reads only the data: what is in each pot, and what somebody leaves off the plate.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import { rng } from '../domain/random.ts';
import type { Batch, Id, LactoseGroup, Person, Problem, WeekInput, WeekPlan } from '../domain/types.ts';
import { buildWeek } from './build.ts';
import { eatOut } from './eatOut.ts';
import { isByPlanner } from './nutrition.ts';
import { allocate } from './stock.ts';
import { deriveSwaps } from './swaps.ts';
import { randomInput } from './test/households.ts';
import { dayAt, runningWeek } from './test/outings.ts';
import { runs } from './test/random-week.ts';
import { validateWeek } from './validate.ts';

const A = 'person-a';
const MEATS: Id[] = [...ingredients.values()]
  .filter((food) => food.labels.includes('meat') && !food.labels.includes('lactose'))
  .map((food) => food.id);
const FINE: LactoseGroup[][] = [[], ['butter'], ['ripened', 'hidden'], ['butter', 'ripened', 'hidden']];
const setting = (seed: number) => ({ fine: FINE[seed % FINE.length]! });

const hasVersion = new Set([...ingredients.values()].map((food) => food.versionOf));
/** Food with lactose on the plate or in the pot of somebody who needs other food. */
function wrongFood(
  plan: WeekPlan,
  { id, lactoseFree }: Person,
  isMeant: (batch: Batch) => boolean = () => true,
): string[] {
  return plan.meals.flatMap((meal) => {
    const batch = plan.batches.find((one) => one.id === meal.batchId);
    if (meal.personId !== id || !batch || !isMeant(batch)) return [];
    return recipes.get(batch.recipeId)!.items.flatMap((row) => {
      const used = batch.swaps?.[row.ingredientId] ?? row.ingredientId;
      const { labels, lactose } = ingredients.get(used)!;
      if (!labels.includes('lactose') || lactose === 'free') return [];
      if (row.plate && meal.without?.includes(row.ingredientId)) return [];
      if (lactose !== undefined && (lactoseFree!.fine.includes(lactose) || !hasVersion.has(used))) return [];
      return [`${meal.date} ${meal.slot}: ${used}`];
    });
  });
}
const versionsIn = (plan: WeekPlan) =>
  plan.batches.flatMap(({ swaps = {} }) =>
    Object.values(swaps).filter((id) => ingredients.get(id)!.versionOf),
  );
const errors = (problems: readonly Problem[]) => problems.filter((problem) => problem.severity === 'error');
const planOf = (input: WeekInput) => {
  const result = buildWeek(input);
  return { plan: 'plan' in result ? result.plan : result.closest, isFound: 'plan' in result };
};
const withSetting = (input: WeekInput, seed: number): WeekInput => ({
  ...input,
  people: input.people.map((one) => (one.id === A ? { ...one, lactoseFree: setting(seed) } : one)),
});

describe('weeks with lactose-free food', () => {
  it('give no ordinary milk product to that person, with any meat', { timeout: 120_000 }, () => {
    let found = 0;
    let versions = 0;
    let meats = 0;
    const count = runs(200);
    for (let seed = 1; seed <= count; seed++) {
      const input = withSetting(randomInput(seed), seed);
      const { people, today, open, stock, freezerGrams } = input;
      const person = people[0]!;
      const { plan, isFound } = planOf(input);
      if (isFound) found++;
      expect(wrongFood(plan, person), `seed ${seed}`).toEqual([]);
      const before = versionsIn(plan).length;
      versions += before;

      // Another meat for some dishes, chosen by a person.
      const random = rng(seed);
      const batches = plan.batches.map((batch): Batch => {
        const meat = recipes.get(batch.recipeId)!.items.find((row) => MEATS.includes(row.ingredientId));
        if (!meat || random() < 0.3) return batch;
        meats++;
        const swaps = { ...batch.swaps, [meat.ingredientId]: MEATS[Math.floor(random() * MEATS.length)]! };
        return { ...batch, swaps };
      });
      const once = deriveSwaps({ ...plan, batches }, people, recipes, ingredients, today).plan;
      expect(wrongFood(once, person), `seed ${seed}`).toEqual([]);
      expect(versionsIn(once)).toHaveLength(before);
      expect(deriveSwaps(once, people, recipes, ingredients, today).plan).toBe(once);
      const { needs } = allocate(once, stock, recipes, ingredients, today, { open, freezerGrams });
      const inPots = new Set(
        once.batches.flatMap(({ recipeId, swaps = {} }) =>
          recipes.get(recipeId)!.items.map((row) => swaps[row.ingredientId] ?? row.ingredientId),
        ),
      );
      expect(needs.filter((need) => !inPots.has(need.ingredientId))).toEqual([]);
    }
    expect(versions).toBeGreaterThan(count);
    expect(meats).toBeGreaterThan(count);
    expect(found).toBeGreaterThan(0.75 * count);
  });

  it('are found with what is at home while the shops are closed', { timeout: 60_000 }, () => {
    let cooked = 0;
    for (let seed = 1; seed <= runs(40); seed++) {
      const input = withSetting(randomInput(seed), seed);
      const today = dayAt(0);
      const nextOpenDay = dayAt(2);
      const closed = { ...input, today, shoppingDay: today, nextOpenDay };
      const { plan, isFound } = planOf(closed);
      expect(wrongFood(plan, input.people[0]!), `seed ${seed}`).toEqual([]);
      if (isFound) expect(shopProblems(plan, closed)).toEqual([]);
      cooked += plan.meals.filter((meal) => meal.date < nextOpenDay && !isByPlanner(meal)).length;
    }
    expect(cooked).toBeGreaterThan(0);
  });
  const shopProblems = (plan: WeekPlan, input: WeekInput) =>
    errors(validateWeek(plan, input.people, recipes, ingredients, input)).filter(
      (problem) => problem.code === 'shopsClosed',
    );

  it('set in midweek: new dishes instead of a ready pot, and later pots change', { timeout: 60_000 }, () => {
    let hit = 0;
    for (let seed = 1; seed <= runs(40); seed++) {
      const { plan, ctx } = runningWeek(seed, dayAt(2), true, { ...randomInput(seed), stock: [] });
      const people = ctx.people.map((one) => (one.id === A ? { ...one, lactoseFree: { fine: [] } } : one));
      const person = people[0]!;
      const input: WeekInput = { ...ctx, people };
      const check = (week: WeekPlan) =>
        new Set(
          validateWeek(week, people, recipes, ingredients, { ...input, from: dayAt(2) })
            .filter((problem) => problem.code === 'lactose' && problem.severity === 'error')
            .map((problem) => problem.date),
        );
      const isMade = (batch: Batch) => !!batch.cooked || batch.cookDate <= dayAt(2);
      const derived = deriveSwaps(plan, people, recipes, ingredients, dayAt(2)).plan;
      // The checker and the validator agree, for pots after today and for those that are ready.
      const later = wrongFood(derived, person, (batch) => !isMade(batch));
      // Feta has no version: the dish stays in the plan, and the validator names it.
      expect(later.filter((one) => hasVersion.has(one.split(': ')[1]))).toEqual([]);
      const dates = new Set(wrongFood(derived, person).map((one) => one.slice(0, 10)));
      expect([...check(derived)].sort()).toEqual([...dates].filter((date) => date >= dayAt(2)).sort());
      if (check(derived).size === 0) continue;
      hit++;
      // Built again around the pots that are ready.
      const made = plan.batches.filter(isMade);
      const meals = plan.meals.filter(
        (meal) => meal.date < dayAt(2) || made.some((batch) => batch.id === meal.batchId),
      );
      const again = planOf({ ...input, keep: { batches: made, meals } });
      expect([...check(again.plan)], `seed ${seed}`).toEqual([]);
      // Also if the same pots hold something that the person does not want any more.
      const unwanted = made.flatMap(({ recipeId }) => {
        const row = recipes.get(recipeId)!.items.find((one) => MEATS.includes(one.ingredientId));
        return row ? [{ what: { ingredientId: row.ingredientId }, when: 'always' as const }] : [];
      });
      const picky = people.map((one) =>
        one.id === A ? { ...one, avoids: [...one.avoids, ...unwanted] } : one,
      );
      const other = planOf({ ...input, people: picky, keep: { batches: made, meals } });
      expect([...check(other.plan)], `seed ${seed}, picky`).toEqual([]);
      for (const batch of again.plan.batches)
        if (made.some((one) => one.id === batch.id)) expect(batch.swaps).toBeUndefined();
    }
    expect(hit).toBeGreaterThan(0);
  });

  it('stay so after a meal out', { timeout: 60_000 }, () => {
    let options = 0;
    for (let seed = 1; seed <= runs(40); seed++) {
      const more = withSetting(randomInput(seed), seed);
      const today = dayAt(1 + (seed % 3));
      const { plan, ctx } = runningWeek(seed, today, seed % 2 === 0, { ...more, stock: [] });
      const date = dayAt(1 + (seed % 3) + (seed % 2));
      const who = seed % 3 === 0 ? [A] : ['person-b'];
      for (const option of eatOut(plan, who, date, ['dinner'], 'eatenOut', {}, ctx).options) {
        options++;
        expect(wrongFood(option.plan, ctx.people[0]!), `seed ${seed} ${option.move}`).toEqual([]);
        // Nobody pays for a version that nobody needs.
        for (const batch of option.plan.batches) {
          if (
            batch.cooked ||
            batch.cookDate <= today ||
            !versionsIn({ ...option.plan, batches: [batch] }).length
          )
            continue;
          const eaters = option.plan.meals.filter((meal) => meal.batchId === batch.id);
          expect(eaters.some((meal) => meal.personId === A)).toBe(true);
        }
      }
    }
    expect(options).toBeGreaterThan(0);
  });
});

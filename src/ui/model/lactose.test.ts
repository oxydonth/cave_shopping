// privacy: sample-data. An invented person takes lactose-free products.
import { describe, expect, it } from 'vitest';
import type { Batch } from '../../domain/types.ts';
import { createFakePort, FAKE_TODAY } from '../fake/index.tsx';
import { portioned } from '../real/afterChange.ts';
import { affectedMeals } from './affected.ts';
import { deriveSwaps, mealKey, notFor, validateWeek } from './logic.ts';
import { swapCandidates } from './swapCandidates.ts';

const B = 'person-b';
const open = () => {
  const s = createFakePort('lactoseFree').getSnapshot();
  const { recipes, ingredients, planningPeople } = s;
  const derived = s.plans.map((plan) => deriveSwaps(plan, planningPeople, recipes, ingredients, FAKE_TODAY));
  return { ...s, plans: derived.map((one) => one.plan), ask: derived.flatMap((one) => one.ask) };
};
const lactoseIn = (s: ReturnType<typeof open>, batch: Batch) =>
  notFor(
    s.recipes.get(batch.recipeId)!,
    batch.swaps,
    s.people.find((one) => one.id === B)!,
    s.ingredients,
  );

describe('lactose-free food on the pages', () => {
  it('names the meals from pots with ordinary food, and only those', () => {
    const s = open();
    const plan = s.plans[0]!;
    const hit = affectedMeals(s, FAKE_TODAY).filter((one) => one.meal.personId === B);
    const expected = plan.meals
      .filter((meal) => meal.personId === B && meal.kind === 'batch' && meal.date >= FAKE_TODAY)
      .filter(
        (meal) =>
          lactoseIn(
            s,
            plan.batches.find((batch) => batch.id === meal.batchId)!,
          ).length > 0,
      );
    expect(hit.map((one) => one.key).sort()).toEqual(expected.map(mealKey).sort());
    for (const { batch } of hit) expect(batch.cookDate <= FAKE_TODAY).toBe(true);
  });

  it('offers other dishes made with the products for whoever eats them', () => {
    const s = open();
    const plan = s.plans[0]!;
    let versions = 0;
    for (const meal of plan.meals.filter((one) => one.personId === B && one.date > FAKE_TODAY)) {
      const { candidates } = swapCandidates({ snapshot: s, plan, mealKey: mealKey(meal), today: FAKE_TODAY });
      for (const { plan: next, recipeId } of candidates) {
        const eaten = next.meals.find((one) => mealKey(one) === mealKey(meal))!;
        const batch = next.batches.find((one) => one.id === eaten.batchId)!;
        expect(batch.recipeId).toBe(recipeId);
        expect(lactoseIn(s, batch)).toEqual([]);
        versions += Object.keys(batch.swaps ?? {}).length;
      }
    }
    expect(versions).toBeGreaterThan(0);
  });

  it('keeps the products when amounts are worked out again', () => {
    const s = open();
    const [plan] = portioned(s, s.planningPeople, s);
    expect(plan!.batches.map((batch) => batch.swaps)).toEqual(s.plans[0]!.batches.map((one) => one.swaps));
    const codes = validateWeek(plan!, s.planningPeople, s.recipes, s.ingredients, {
      today: FAKE_TODAY,
      from: FAKE_TODAY,
      open: [],
    }).filter((problem) => problem.code === 'lactose' && problem.severity === 'error');
    for (const { batchId } of codes)
      expect(plan!.batches.find((batch) => batch.id === batchId)!.cookDate <= FAKE_TODAY).toBe(true);
  });
});

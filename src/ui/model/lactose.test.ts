// privacy: sample-data. An invented person takes lactose-free products.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import { recipes } from '../../data/recipes/index.ts';
import type { Batch, Recipe, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { createFakePort, FAKE_TODAY } from '../fake/index.tsx';
import type { Snapshot } from '../port.ts';
import { portioned } from '../real/afterChange.ts';
import { affectedMeals } from './affected.ts';
import { fixInput, fixWeek, gapsOf } from './fixWeek.ts';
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

  it('says so at a pot that holds a product for a food its recipe does not have', () => {
    const s = open();
    const plan = s.plans[0]!;
    const pot = plan.batches.find(
      (batch) =>
        batch.cookDate > FAKE_TODAY &&
        !s.recipes.get(batch.recipeId)!.items.some((row) => row.ingredientId === 'mustard'),
    )!;
    const eaten = plan.meals.filter((meal) => meal.kind === 'batch' && meal.batchId === pot.id);
    const told = (batch: Batch) => {
      const batches = plan.batches.map((one) => (one.id === pot.id ? batch : one));
      return affectedMeals({ ...s, plans: [{ ...plan, batches }] }, FAKE_TODAY)
        .filter((one) => one.batch.id === pot.id && one.otherRecipe)
        .map((one) => one.key);
    };
    const swaps = { ...pot.swaps, mustard: 'capers' };
    expect(told(pot)).toEqual([]);
    expect(told({ ...pot, swaps }).sort()).toEqual(eaten.map(mealKey).sort());
    expect(told({ ...pot, swaps, cooked: true })).toEqual([]);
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

  it('says what is at home by the product that the pot gets', () => {
    const s = open();
    const plan = s.plans[0]!;
    const ordinary = new Set([...s.ingredients.values()].flatMap((food) => food.versionOf ?? []));
    const stock = [...s.ingredients.values()]
      .filter((food) => !food.versionOf)
      .map(({ id }) => ({
        id: `home-${id}`,
        ingredientId: id,
        grams: 9000,
        opened: false,
        useBy: null,
        place: 'fridge' as const,
        level: 'exact' as const,
      }));
    let missing = 0;
    for (const meal of plan.meals.filter((one) => one.personId === B && one.date > FAKE_TODAY)) {
      const snapshot = { ...s, stock };
      const { candidates } = swapCandidates({ snapshot, plan, mealKey: mealKey(meal), today: FAKE_TODAY });
      for (const { plan: next, recipeId, joins, atHome } of candidates) {
        if (joins) continue;
        const { batchId } = next.meals.find((one) => mealKey(one) === mealKey(meal))!;
        const swaps = next.batches.find((one) => one.id === batchId)!.swaps ?? {};
        const replaced = Object.keys(swaps).filter((id) => ordinary.has(id));
        expect(
          atHome.filter((id) => replaced.includes(id)),
          recipeId,
        ).toEqual([]);
        missing += replaced.length;
      }
    }
    expect(missing).toBeGreaterThan(0);
  });

  it('does not name what everybody leaves off the plate as at home', () => {
    const s = open();
    const snapshot = {
      ...s,
      ingredients,
      recipes: new Map([...s.recipes, ['ash-reshteh', recipes.get('ash-reshteh')!]]),
      stock: [...ingredients.keys()].map((id) => ({
        id: `home-${id}`,
        ingredientId: id,
        grams: 9000,
        opened: false,
        useBy: null,
        place: 'fridge' as const,
        level: 'exact' as const,
      })),
    };
    const plan = s.plans[0]!;
    let offered = 0;
    for (const meal of plan.meals.filter((one) => one.personId === B && one.date > FAKE_TODAY)) {
      const asked = { snapshot, plan, mealKey: mealKey(meal), today: FAKE_TODAY, only: B };
      for (const one of swapCandidates({ ...asked, recipeId: 'ash-reshteh' }).candidates) {
        const eaten = one.plan.meals.find((other) => mealKey(other) === mealKey(meal))!;
        if (!eaten.without?.includes('kashk')) continue;
        offered++;
        expect(one.atHome).toContain('reshteh');
        expect(one.atHome).not.toContain('kashk');
      }
    }
    expect(offered).toBeGreaterThan(0);
  });

  it('gives the same dish made anew another id than a pot that may be on the stove', () => {
    const s = open();
    const people = s.people.map((person) => {
      const before = { ...person };
      delete before.lactoseFree;
      return before;
    });
    const before = {
      ...s,
      people,
      planningPeople: people.map((person) => ({ ...person, planningOnly: true as const })),
    };
    const fixed = (of: Snapshot, plan: WeekPlan) => {
      const input = fixInput(of, plan, FAKE_TODAY);
      const result = buildWeek(input);
      return fixWeek(of, plan, FAKE_TODAY, input, 'plan' in result ? result.plan : result.closest).plan;
    };
    const plan = s.plans[0]!;
    const todays = plan.meals.filter((one) => one.personId === B && one.date === FAKE_TODAY);
    const used = new Set(plan.batches.map((batch) => batch.recipeId));
    // One new dish to choose from, all of it cooked together: then the second answer is the same dish.
    let again = 0;
    for (const meal of todays)
      for (const recipe of s.recipes.values()) {
        const items = recipe.items.map(({ ingredientId, grams }) => ({ ingredientId, grams }));
        const only = new Map<string, Recipe>(
          [...s.recipes].filter(([id]) => used.has(id)).map(([id, one]) => [id, { ...one, slots: [] }]),
        );
        only.set(recipe.id, { ...recipe, items, slots: [meal.slot] });
        const gap = { ...plan, meals: plan.meals.filter((one) => one !== meal) };
        const first = fixed({ ...before, recipes: only }, gap);
        const second = fixed({ ...s, recipes: only }, first);
        const potOn = (of: WeekPlan) => {
          const found = of.meals.find((one) => mealKey(one) === mealKey(meal));
          return of.batches.find((one) => one.id === found?.batchId);
        };
        const [old, now] = [potOn(first), potOn(second)];
        if (!old || !now || old.recipeId !== now.recipeId) continue;
        if (JSON.stringify(old.swaps ?? {}) === JSON.stringify(now.swaps ?? {})) continue;
        again++;
        expect(now.id, recipe.id).not.toBe(old.id);
      }
    expect(again).toBeGreaterThan(0);
  });

  it('fixes a week with other dishes, and with products for whoever joins a pot', () => {
    const s = open();
    const given = s.plans[0]!;
    // The dinner that A eats alone so far; B has lost theirs.
    let filled = 0;
    for (const loose of [false, true])
      for (const lost of given.meals.filter((one) => one.personId === B && one.date >= FAKE_TODAY)) {
        const plan = deriveSwaps(
          { ...given, meals: given.meals.filter((one) => one !== lost) },
          s.people,
          s.recipes,
          s.ingredients,
          FAKE_TODAY,
        ).plan;
        const input = fixInput(s, plan, FAKE_TODAY, loose);
        const result = buildWeek(input);
        const built = 'plan' in result ? result.plan : result.closest;
        const { plan: next, left } = fixWeek(s, plan, FAKE_TODAY, input, built);
        const open = new Set(left.flatMap((gap) => gap.people.map((id) => `${id}|${gap.date}|${gap.slot}`)));
        for (const meal of next.meals) {
          if (meal.personId !== B || meal.date < FAKE_TODAY || open.has(mealKey(meal))) continue;
          const batch = next.batches.find((one) => one.id === meal.batchId);
          if (batch) expect(lactoseIn(s, batch), `${mealKey(lost)} ${mealKey(meal)}`).toEqual([]);
          if (mealKey(meal) === mealKey(lost) && Object.keys(batch?.swaps ?? {}).length) filled++;
        }
        for (const batch of given.batches.filter((one) => one.cooked || one.cookDate <= FAKE_TODAY)) {
          const after = next.batches.find((one) => one.id === batch.id);
          if (after) expect(after.swaps).toEqual(batch.swaps);
        }
        // Nothing left to do for a second tap.
        expect(left.length === 0 ? gapsOf(s, next, FAKE_TODAY) : []).toEqual([]);
      }
    expect(filled).toBeGreaterThan(0);
  });

  it('keeps the products when amounts are worked out again', () => {
    const s = open();
    const [plan] = portioned(s, s.planningPeople, s, FAKE_TODAY);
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

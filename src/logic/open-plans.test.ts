// privacy: sample-data. Invented households.
// The next week is planned already, with dishes that this week may not have, or that nobody knows here.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import { addDays } from '../domain/dates.ts';
import type { Recipe, StockItem, WeekInput, WeekPlan } from '../domain/types.ts';
import { buildWeek } from './build.ts';
import { eatOut } from './eatOut.ts';
import { dishId } from './nutrition.ts';
import { createPortioner, setPortions } from './portions.ts';
import { weekInput } from './test/inputs.ts';
import { couple, dayAt, runningWeek } from './test/outings.ts';
import { runs } from './test/random-week.ts';

/** The same dishes one week later. */
const weekAfter = (plan: WeekPlan): WeekPlan => ({
  ...plan,
  id: 'next',
  weekStart: addDays(plan.weekStart, 7),
  shoppingDay: addDays(plan.shoppingDay, 7),
  batches: plan.batches.map(({ id, recipeId, scale, cookDate }) => ({
    id: `next-${id}`,
    recipeId,
    scale,
    cookDate: addDays(cookDate, 7),
  })),
  meals: plan.meals.map((meal) => ({
    ...meal,
    date: addDays(meal.date, 7),
    ...(meal.batchId !== undefined && { batchId: `next-${meal.batchId}` }),
  })),
  guests: [],
});
/** Its first dish is one that this phone does not have yet. */
const withUnknown = (plan: WeekPlan): WeekPlan => ({
  ...plan,
  batches: plan.batches.map((batch, at) => (at === 0 ? { ...batch, recipeId: 'nobody-knows' } : batch)),
});
const planOf = (input: WeekInput): WeekPlan => {
  const result = buildWeek(input);
  return 'plan' in result ? result.plan : result.closest;
};
const real = (seed: number, more: Partial<WeekInput> = {}) =>
  weekInput(seed, couple(), { recipes, ingredients, ...more });

describe('with the next week planned', () => {
  it('eats out although the dish that goes is in the other plan, and does not choose it again', () => {
    let dropped = 0;
    for (let seed = 1; seed <= runs(100); seed++) {
      const n = seed % 7;
      const today = dayAt(Math.max(-1, n - (seed % 3)));
      const { plan, ctx } = runningWeek(1 + (seed % 25), today, seed % 2 === 0);
      const next = weekAfter(plan);
      const who = seed % 4 === 0 ? ['person-a'] : ['person-a', 'person-b'];
      for (const open of [[next], [withUnknown(next)]]) {
        const { options } = eatOut(plan, who, dayAt(n), ['dinner'], 'eatenOut', {}, { ...ctx, open });
        expect(options.length, `case ${seed}`).toBeGreaterThan(0);
        const pot = plan.meals.find((meal) => meal.date === dayAt(n) && meal.slot === 'dinner')!.batchId;
        const dish = dishId(recipes.get(plan.batches.find((batch) => batch.id === pot)!.recipeId)!);
        const before = new Set(plan.batches.map((batch) => batch.id));
        for (const option of options.filter(({ move }) => move === 'drop')) {
          dropped++;
          const added = option.plan.batches.filter((batch) => !before.has(batch.id));
          const dishes = added.map((batch) => dishId(recipes.get(batch.recipeId) as Recipe));
          expect(dishes, `case ${seed}`).not.toContain(dish);
        }
      }
    }
    expect(dropped).toBeGreaterThan(0);
  }, 60_000);

  it('keeps food for the dish that goes in the other plan as for any other dish', () => {
    for (let seed = 1; seed <= runs(100); seed++) {
      const n = seed % 7;
      const { plan, ctx } = runningWeek(1 + (seed % 25), dayAt(n), true);
      const pot = plan.meals.find((meal) => meal.date === dayAt(n) && meal.slot === 'dinner')!.batchId;
      const { recipeId } = plan.batches.find((batch) => batch.id === pot)!;
      const dish = recipes.get(recipeId)!;
      // The same food under another name, which is never chosen.
      const twin: Recipe = { ...dish, id: 'twin', rootId: 'twin', retired: true };
      const known = new Map([...recipes, [twin.id, twin]]);
      const next = weekAfter(plan);
      const batches = next.batches.filter((batch) => batch.recipeId === recipeId);
      const ids = new Set(batches.map((batch) => batch.id));
      const meals = next.meals.filter((meal) => ids.has(meal.batchId ?? ''));
      const stock: StockItem[] = dish.items.map((row, at) => ({
        id: `next-${at}`,
        ingredientId: row.ingredientId,
        grams: (2 * row.grams) / ingredients.get(row.ingredientId)!.edibleShare,
        opened: false,
        useBy: null,
        place: 'cupboard',
        level: 'exact',
      }));
      const optionsBeside = (id: string) => {
        const open = [{ ...next, meals, batches: batches.map((batch) => ({ ...batch, recipeId: id })) }];
        const context = { ...ctx, recipes: known, stock: [...ctx.stock, ...stock], open };
        const who = ['person-a', 'person-b'];
        return eatOut(plan, who, dayAt(n), ['dinner'], 'eatenOut', {}, context).options;
      };
      expect(optionsBeside(recipeId), `case ${seed}`).toEqual(optionsBeside(twin.id));
    }
  }, 60_000);

  it('builds weeks and sets portions, also beside dishes that nobody knows', () => {
    for (let seed = 1; seed <= runs(30); seed++) {
      const next = weekAfter(planOf(real(seed)));
      for (const open of [[next], [withUnknown(next)]]) {
        const input = real(seed + 100, { open });
        const plan = planOf(input);
        expect(plan.meals).toHaveLength(56);
        const set = setPortions(plan, input.people, recipes, ingredients, { from: input.today });
        expect(set.plan.batches).toHaveLength(plan.batches.length);
        const portioner = createPortioner(input.people, recipes, ingredients);
        expect(portioner.solve(plan, { from: input.today }).plan.meals).toHaveLength(56);
      }
    }
  }, 60_000);

  it('plans on closed days, also beside dishes that nobody knows', () => {
    for (let seed = 1; seed <= runs(20); seed++) {
      const next = weekAfter(planOf(real(seed)));
      const stock = [...recipes.values()].slice(seed, seed + 4).flatMap((recipe) =>
        recipe.items.map((row, at) => ({
          id: `${recipe.id}-${at}`,
          ingredientId: row.ingredientId,
          grams: row.grams * (seed % 2 === 0 ? 0.7 : 2),
          opened: false,
          useBy: dayAt(3),
          place: 'cupboard' as const,
          level: 'exact' as const,
        })),
      );
      for (const open of [[next], [withUnknown(next)]]) {
        const plan = planOf(real(seed + 100, { open, stock, today: dayAt(0), nextOpenDay: dayAt(1) }));
        expect(plan.meals).toHaveLength(56);
      }
    }
  }, 60_000);
});

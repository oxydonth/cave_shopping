// privacy: sample-data. Robin and Kim and all their numbers are invented.
import { expect, it } from 'vitest';
import type { Recipe } from '../../domain/types.ts';
import { createFakePort, FAKE_TODAY } from '../fake/index.tsx';
import type { Snapshot } from '../port.ts';
import { mainAction } from './mainAction.ts';

/** A food of this dish is not on this phone. */
const without = (s: Snapshot, recipeId: string): Snapshot => {
  const recipe = s.recipes.get(recipeId)!;
  const items = [...recipe.items, { ingredientId: 'not-here', grams: 100 }] as Recipe['items'];
  return { ...s, recipes: new Map([...s.recipes, [recipeId, { ...recipe, items }]]) };
};

it('offers to cook no dish with a food that this phone does not know', () => {
  const s = createFakePort().getSnapshot();
  const plan = s.plans[0]!;
  const first = mainAction(s, plan, FAKE_TODAY);
  if (first?.kind !== 'cook') throw new Error('Something is to be cooked today');
  expect(mainAction(without(s, first.recipeId), plan, FAKE_TODAY)).not.toMatchObject({
    recipeId: first.recipeId,
  });
});

it('offers no portions of such a dish either', () => {
  const s = createFakePort().getSnapshot();
  const plan = { ...s.plans[0]! };
  plan.batches = plan.batches.map((b) => ({ ...b, cooked: b.cooked || b.cookDate <= FAKE_TODAY }));
  const first = mainAction(s, plan, FAKE_TODAY);
  if (first?.kind !== 'portions') throw new Error('Something is to be served today');
  const { recipeId } = plan.batches.find((b) => b.id === first.batchId)!;
  expect(mainAction(without(s, recipeId), plan, FAKE_TODAY)).not.toEqual(first);
});

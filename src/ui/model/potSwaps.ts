// What a pot holds is what is stored (docs/plans/lactose-free.md, "The rule"). The swaps are
// worked out here, as part of an edit: never while reading.
import type { DateStr, Id, Swaps, WeekPlan } from '../../domain/types.ts';
import type { SyncData } from '../contract.ts';
import type { Catalogue } from '../real/afterChange.ts';
import { currentPlans } from './deriveList.ts';
import { eatersOf, isKnown, PRINT_VERSION, sameSwaps, swapsFor, swapsPrint } from './logic.ts';

export type Pots = Pick<SyncData, 'plans' | 'planInfo' | 'people'>;

export interface PotWrite {
  id: Id;
  swaps: Swaps | null;
  swapsFor?: string;
}

const potsById = (plans: readonly WeekPlan[]) =>
  new Map(plans.flatMap((plan) => plan.batches.map((batch) => [batch.id, { plan, batch }] as const)));

/**
 * What to write so that every pot holds what it needs. `before`: what a person's edit began with.
 * Then only the pots are worked out whose dish, eaters, answers or chosen products the edit
 * changed; the products of every other one stay as they were. Without it, all that were worked
 * out for something else, as after a sync or an Undo.
 */
export function potWrites(
  now: Pots,
  { recipes, ingredients }: Catalogue,
  today: DateStr,
  before?: Pots,
): PotWrite[] {
  const were = before && potsById(before.plans);
  return currentPlans(now).flatMap((plan) =>
    plan.batches.flatMap((batch): PotWrite[] => {
      const recipe = recipes.get(batch.recipeId);
      if (!recipe || batch.cooked || !isKnown({ recipes, ingredients }, batch)) return [];
      const print = swapsPrint(batch.recipeId, eatersOf(batch, plan.meals, now.people));
      const was = were?.get(batch.id);
      const isPicked = !!were && was?.batch.recipeId !== batch.recipeId;
      let isChosen = false;
      if (before && was && !isPicked) {
        // The foods that a person chose, each version counted as what it replaces.
        const chosen = (swaps?: Swaps) => swapsFor(recipe, [], ingredients, swaps);
        isChosen = !sameSwaps(chosen(was.batch.swaps), chosen(batch.swaps));
        const eaters = eatersOf(was.batch, was.plan.meals, before.people);
        if (!isChosen && swapsPrint(batch.recipeId, eaters) === print) {
          // A proposal may hold what this phone's food data says: that alone writes nothing.
          if (sameSwaps(was.batch.swaps, batch.swaps)) return [];
          return [{ id: batch.id, swaps: was.batch.swaps ?? null }];
        }
      }
      if (!isPicked) {
        // May be cooked by now, or worked out by a newer app.
        if (batch.cookDate <= today) return [];
        if (batch.swapsFor && !batch.swapsFor.startsWith(`${PRINT_VERSION}:`)) return [];
      }
      if (batch.swapsFor === print && !isChosen) return [];
      const swaps = swapsFor(recipe, eatersOf(batch, plan.meals, now.people), ingredients, batch.swaps);
      return [{ id: batch.id, swaps: Object.keys(swaps).length > 0 ? swaps : null, swapsFor: print }];
    }),
  );
}

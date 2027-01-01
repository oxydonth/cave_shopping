// What a pot holds is what is stored (docs/plans/lactose-free.md, "The rule"). The swaps are
// worked out here, as part of an edit: never while reading.
import type { DateStr, Id, Swaps, WeekPlan } from '../../domain/types.ts';
import type { Refused, SyncData } from '../contract.ts';
import type { Catalogue } from '../real/afterChange.ts';
import { currentPlans } from './deriveList.ts';
import { eatersOf, isKnown, PRINT_VERSION, sameSwaps, swapsFor, swapsPrint } from './logic.ts';

export type Pots = Pick<SyncData, 'plans' | 'planInfo' | 'people'>;

export interface PotWrite {
  id: Id;
  swaps: Swaps | null;
  swapsFor?: string | null;
}

/**
 * Whose entries the server did not take. Only this phone has them, so what it worked out from them
 * another one would work out otherwise, and the two would write over each other without end.
 */
const heldBack = (refused: Refused) =>
  new Set(
    refused.flatMap(({ table, row }) =>
      table === 'people' ? [row.id] : table === 'avoids' ? [row.personId as Id] : [],
    ),
  );

/** Only a higher version is left alone: a lower one is an older app's, and is worked out anew. */
const isNewer = (swapsFor: string | undefined) => Number(swapsFor?.split(':')[0]) > Number(PRINT_VERSION);

const potsById = (plans: readonly WeekPlan[]) =>
  new Map(plans.flatMap((plan) => plan.batches.map((batch) => [batch.id, { plan, batch }] as const)));

/**
 * What to write so that every pot holds what it needs. `before`: what a person's edit began with.
 * Then only the pots are worked out whose dish, eaters, answers or chosen products the edit
 * changed; the products of every other one stay as they were. Without it, all that were worked
 * out for something else, as after a sync or an Undo. `refused`: rows the server did not take; no
 * pot is worked out that somebody of those eats from.
 */
export function potWrites(
  now: Pots,
  { recipes, ingredients }: Catalogue,
  today: DateStr,
  before?: Pots,
  refused: Refused = [],
): PotWrite[] {
  const were = before && potsById(before.plans);
  const held = heldBack(refused);
  return currentPlans(now).flatMap((plan) =>
    plan.batches.flatMap((batch): PotWrite[] => {
      const recipe = recipes.get(batch.recipeId);
      if (!recipe || batch.cooked || !isKnown({ recipes, ingredients }, batch)) return [];
      const eaters = eatersOf(batch, plan.meals, now.people);
      const was = were?.get(batch.id);
      if (eaters.some((person) => held.has(person.id))) {
        // The edit may have put other food in, from an answer that only this phone has. No
        // fingerprint may go on vouching for it: after the correction it is worked out anew.
        const isOther =
          !!were && (was?.batch.recipeId !== batch.recipeId || !sameSwaps(was.batch.swaps, batch.swaps));
        const isVouched = batch.swapsFor !== undefined;
        return isOther && isVouched ? [{ id: batch.id, swaps: batch.swaps ?? null, swapsFor: null }] : [];
      }
      const print = swapsPrint(batch.recipeId, eaters);
      const isPicked = !!were && was?.batch.recipeId !== batch.recipeId;
      let isChosen = false;
      if (before && was && !isPicked) {
        // The foods that a person chose, each version counted as what it replaces.
        const chosen = (swaps?: Swaps) => swapsFor(recipe, [], ingredients, swaps);
        isChosen = !sameSwaps(chosen(was.batch.swaps), chosen(batch.swaps));
        const ate = eatersOf(was.batch, was.plan.meals, before.people);
        if (!isChosen && swapsPrint(batch.recipeId, ate) === print) {
          // A proposal may hold what this phone's food data says: that alone writes nothing.
          if (sameSwaps(was.batch.swaps, batch.swaps)) return [];
          return [{ id: batch.id, swaps: was.batch.swaps ?? null }];
        }
      }
      if (!isPicked) {
        // May be cooked by now, or worked out by a newer app.
        if (batch.cookDate <= today) return [];
        if (isNewer(batch.swapsFor)) return [];
      }
      if (batch.swapsFor === print && !isChosen) return [];
      const swaps = swapsFor(recipe, eaters, ingredients, batch.swaps);
      return [{ id: batch.id, swaps: Object.keys(swaps).length > 0 ? swaps : null, swapsFor: print }];
    }),
  );
}

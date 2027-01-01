// What a pot holds is what is stored (docs/plans/lactose-free.md, "The rule"). The swaps are
// worked out here, as part of an edit: never while reading.
import type { Batch, DateStr, Id, Recipe, Swaps, WeekPlan } from '../../domain/types.ts';
import type { Refused, SyncData } from '../contract.ts';
import type { Catalogue } from '../real/afterChange.ts';
import { currentPlans } from './deriveList.ts';
import { asOrdinary, eatersOf, isKnown, PRINT_VERSION, sameSwaps, swapsFor, swapsPrint } from './logic.ts';

export type Pots = Pick<SyncData, 'plans' | 'planInfo' | 'people'>;

export interface PotWrite {
  id: Id;
  swaps?: Swaps | null;
  swapsFor?: string | null;
  /** `null`: the dish was picked anew, and what was bought for the old one says nothing about it. */
  ordinary?: null;
  /** Takes a version out of a pot for which the ordinary product was bought. Not stored. */
  takesBack?: true;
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

const stored = (swaps: Swaps): Swaps | null => (Object.keys(swaps).length > 0 ? swaps : null);

const potsById = (plans: readonly WeekPlan[]) =>
  new Map(plans.flatMap((plan) => plan.batches.map((batch) => [batch.id, { plan, batch }] as const)));

/**
 * The pots as the screens read them: none holds a version of a food of which the ordinary product
 * was bought for it, also while what is stored still does, as right after a sync. The same array
 * and objects where there is nothing to take out.
 */
export function asBought(plans: WeekPlan[], { recipes, ingredients }: Catalogue): WeekPlan[] {
  const read = plans.map((plan) => {
    const batches = plan.batches.map((batch) => {
      const recipe = batch.ordinary && recipes.get(batch.recipeId);
      if (!recipe) return batch;
      const held = batch.swaps ?? {};
      const swaps = asOrdinary(recipe, held, batch.ordinary!, ingredients);
      return sameSwaps(swaps, held) ? batch : { ...batch, swaps };
    });
    return batches.every((batch, at) => batch === plan.batches[at]) ? plan : { ...plan, batches };
  });
  return read.every((plan, at) => plan === plans[at]) ? plans : read;
}

/**
 * What to write so that every pot holds what it needs. `before`: what a person's edit began with.
 * Then only the pots are worked out whose dish, eaters, answers or chosen products the edit
 * changed; the products of every other one stay as they were. Without it, all that were worked
 * out for something else, as after a sync or an Undo. `refused`: rows the server did not take; no
 * pot is worked out that somebody of those eats from.
 *
 * Of every pot, also a due or a cooked one: it says no version of a food of which the ordinary
 * product was bought for it (`Batch.ordinary`), whatever another phone wrote meanwhile.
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
  /** What the dish, the eaters and their answers ask of this pot. */
  const workedOut = (plan: WeekPlan, batch: Batch, recipe: Recipe): PotWrite[] => {
    if (batch.cooked || !isKnown({ recipes, ingredients }, batch)) return [];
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
    const print = swapsPrint(batch.recipeId, eaters, batch.ordinary);
    const isPicked = !!were && was?.batch.recipeId !== batch.recipeId;
    let isChosen = false;
    // Shown from the record of its cooking, a pot did not show what its rows hold: where the edit takes
    // the cooking back, there is nothing to put back, and the rows are judged by their fingerprint.
    if (before && was && !isPicked && !was.batch.marked) {
      // The foods that a person chose, each version counted as what it replaces.
      const chosen = (swaps?: Swaps) => swapsFor(recipe, [], ingredients, swaps);
      isChosen = !sameSwaps(chosen(was.batch.swaps), chosen(batch.swaps));
      const ate = eatersOf(was.batch, was.plan.meals, before.people);
      if (!isChosen && swapsPrint(batch.recipeId, ate, was.batch.ordinary) === print) {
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
    const swaps = swapsFor(recipe, eaters, ingredients, batch.swaps, batch.ordinary);
    return [{ id: batch.id, swaps: stored(swaps), swapsFor: print }];
  };
  return currentPlans(now).flatMap((plan) =>
    plan.batches.flatMap((batch): PotWrite[] => {
      const recipe = recipes.get(batch.recipeId);
      // A pot shown from the record of its cooking: the record stays as it was written, and the
      // screens read it through `asBought`. Its rows are worked out once the cooking is taken back.
      if (!recipe || batch.marked) return [];
      // A dish picked anew ends the choice of the ordinary product. A plan saved again as it was,
      // as after a meal out that is taken back, brings its own.
      const was = were?.get(batch.id)?.batch;
      // Nobody picks the dish of a cooked pot: another one after it is that cooking taken back.
      const isAnew =
        !!batch.ordinary &&
        !!were &&
        !was?.cooked &&
        was?.recipeId !== batch.recipeId &&
        String(was?.ordinary) === String(batch.ordinary);
      const pot: Batch = isAnew ? { ...batch, ordinary: [] } : batch;
      const [write] = workedOut(plan, pot, recipe);
      const swaps = write?.swaps !== undefined ? (write.swaps ?? {}) : (pot.swaps ?? {});
      const kept = asOrdinary(recipe, swaps, pot.ordinary ?? [], ingredients);
      const fixed = !sameSwaps(kept, swaps);
      if (!write && !fixed && !isAnew) return [];
      const held = batch.swaps ?? {};
      const takesBack = !sameSwaps(asOrdinary(recipe, held, pot.ordinary ?? [], ingredients), held);
      return [
        {
          ...write,
          id: batch.id,
          ...(fixed && { swaps: stored(kept) }),
          ...(isAnew && { ordinary: null }),
          ...(takesBack && { takesBack }),
        },
      ];
    }),
  );
}

// Gives meals without a dish a new one and sets the portions again: first only on the days that change,
// then, if that is not enough, on all days to come.
import { rng } from '../../domain/random.ts';
import type { Batch, GuestMeal, Keep, Meal, Problem, WeekInput, WeekPlan } from '../../domain/types.ts';
import { SLOTS } from '../limits.ts';
import { mealKey } from '../nutrition.ts';
import type { Portioner } from '../portions.ts';
import { validateWeek } from '../validate.ts';
import { weekDates } from '../days.ts';
import { draftWeek } from '../week/draft.ts';
import { nameBatches } from '../week/ids.ts';
import { openKitchen } from '../week/kitchen.ts';
import { createJudge, openBroken, repairWeek } from '../week/repair.ts';
import { keysOf, type Variant } from './moves.ts';
import type { Situation } from './situation.ts';

/** Choices of new dishes that are compared. */
const DRAFTS = 2;
/** Exchanges of new dishes, and of any later one if that does not help. */
const SWAPS = { fresh: 10, all: 30 } as const;
const MOST_SOLVES = 60;

export interface Refilled {
  variant: Variant;
  plan: WeekPlan;
  problems: Problem[];
}
export const countErrors = (problems: readonly Problem[]): number =>
  problems.filter((problem) => problem.severity === 'error').length;

/**
 * `reach`: 'near' changes portions only on the days concerned, 'far' on all days to come; 'dishes' may
 * also exchange other later dishes.
 */
export function refill(
  situation: Situation,
  variant: Variant,
  portioner: Portioner,
  bought: boolean,
  reach: 'near' | 'far' | 'dishes',
): Refilled {
  const { input, plan, isOver, isSettled, isUsual, isChosen } = situation;
  const { people } = input;
  const gapKeys = keysOf(variant.gaps);

  // Meals that were open before stay open: nobody asked for them now.
  const taken = keysOf(variant.meals);
  const open: Meal[] = weekDates(plan.weekStart).flatMap((date) =>
    people.flatMap((person) =>
      SLOTS.filter((slot) => person.slotShares[slot] > 0)
        .map((slot): Meal => ({ personId: person.id, date, slot, kind: 'skipped' }))
        .filter((meal) => !taken.has(mealKey(meal)) && !gapKeys.has(mealKey(meal))),
    ),
  );
  const guests: GuestMeal[] = variant.guests;
  const kitchenInput: WeekInput = {
    ...input,
    guests,
    keep: { batches: variant.batches, meals: [...variant.meals, ...open] },
  };
  const kitchen = openKitchen(kitchenInput, bought, variant.gone);
  const judge = createJudge(kitchen, portioner);
  const random = rng(input.seed);
  const keep = whatStays();

  let best: { plan: WeekPlan; errors: Problem[]; weight: number; keep: Keep } | null = null;
  for (let attempt = 0; attempt < (gapKeys.size > 0 ? DRAFTS : 1); attempt++) {
    const draft = draftWeek(kitchen, random, attempt);
    const everyDay = draft.keep.batches.slice(variant.batches.length);
    const all: Keep = {
      batches: [...keep.batches, ...everyDay],
      meals: [...keep.meals, ...draft.keep.meals.slice(variant.meals.length + open.length)],
    };
    const seated = { ...draft.plan, guests: seat(draft.plan) };
    const found = repairWeek(seated, {
      kitchen,
      judge,
      keep: all,
      random,
      swaps: reach === 'dishes' ? SWAPS.all : SWAPS.fresh,
      maxSolves: MOST_SOLVES,
    });
    if (!best || found.weight < best.weight) best = found;
    if (best.weight === 0) break;
  }
  const closed = openBroken(best!, { judge, keep: best!.keep, maxSolves: MOST_SOLVES });
  return finish(closed.plan);

  /** Kept dishes with a scale of 0 and meals without a share get new portions. */
  function whatStays(): Keep {
    const { out } = situation;
    const changed = new Set(variant.gaps.map((meal) => `${meal.personId}|${meal.date}`));
    for (const id of out.who) changed.add(`${id}|${out.date}`);
    for (const meal of variant.meals)
      if (meal.kind === 'batch' && meal.share === undefined) changed.add(`${meal.personId}|${meal.date}`);
    const isFree = (meal: Meal) =>
      meal.share === undefined ||
      (!isOver(meal) && (reach !== 'near' || changed.has(`${meal.personId}|${meal.date}`)));

    const guestsOf = (all: readonly GuestMeal[], { id }: Batch) =>
      all
        .filter((guest) => guest.batchId === id)
        .map(({ date, slot, servings }) => `${date}|${slot}|${servings}`)
        .sort()
        .join();

    const freed = new Set<string>();
    const batches: Batch[] = [];
    for (const batch of variant.batches) {
      const own = variant.meals.filter((meal) => meal.batchId === batch.id);
      const had = plan.meals.filter((meal) => meal.batchId === batch.id);
      // Guests who have come to this pot, or left it, need more or less of it, whoever else eats.
      const hasOtherGuests = guestsOf(guests, batch) !== guestsOf(plan.guests, batch);
      if (isSettled(batch)) batches.push(batch);
      else if (isUsual(batch) && own.length > 0 && !hasOtherGuests) batches.push(batch);
      else if (own.some(isFree) || own.length !== had.length || hasOtherGuests) {
        for (const meal of own) freed.add(mealKey(meal));
        const mayGo = reach === 'dishes' && !isChosen(batch) && batch.id !== situation.main?.id;
        if (!mayGo) batches.push({ ...batch, scale: 0 });
      } else batches.push(batch);
    }
    const byId = new Map(batches.map((batch) => [batch.id, batch]));
    const meals = [...variant.meals, ...open].flatMap((meal): Meal[] => {
      if (meal.kind !== 'batch') return [meal];
      const batch = byId.get(meal.batchId!);
      if (!batch) return [];
      const isOpen = freed.has(mealKey(meal)) || (isFree(meal) && !isUsual(batch));
      if (!isOpen) return [meal];
      const next = { ...meal };
      delete next.share;
      return [next];
    });
    return { batches, meals };
  }

  /** Guests stay with their dish while somebody eats it with them. */
  function seat(draft: WeekPlan): GuestMeal[] {
    return guests.map((guest, at) =>
      draft.meals.some(
        (meal) => meal.batchId === guest.batchId && meal.date === guest.date && meal.slot === guest.slot,
      )
        ? guest
        : draft.guests[at]!,
    );
  }

  function finish(solved: WeekPlan): Refilled {
    const ignored = keysOf(open);
    const meals = solved.meals.filter((meal) => !ignored.has(mealKey(meal)));
    const taken = input.open.flatMap((other) => other.batches.map((batch) => batch.id));
    const known = new Set(plan.batches.map((batch) => batch.id));
    const result = nameBatches(
      { ...plan, batches: solved.batches, meals, guests: solved.guests },
      known,
      taken,
      input.seed,
    );
    return { variant, plan: result, problems: check(situation, result) };
  }
}

/** What has been eaten or cooked cannot be helped, everything else can. */
export function check({ input, isOver, isSettled, isUnknown }: Situation, plan: WeekPlan): Problem[] {
  const { people, recipes, ingredients, today } = input;
  const keep: Keep = {
    batches: [
      ...plan.batches.filter((batch) => isSettled(batch) || isUnknown(batch)),
      ...input.keep.batches
        .filter((batch) => !batch.cooked && batch.cookDate >= today)
        .filter((batch) =>
          plan.batches.some((one) => one.id === batch.id && !isSettled(one) && !isUnknown(one)),
        )
        .map((batch) => ({ ...batch, scale: 0 })),
    ],
    meals: plan.meals.filter((meal) => meal.kind !== 'batch' || isOver(meal)),
  };
  return validateWeek(plan, people, recipes, ingredients, { ...input, keep, from: today });
}

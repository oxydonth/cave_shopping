// The first version of a week: cooking days, leftovers and one dish for every open meal. Portions,
// freshness and the freezer are checked afterwards, see repair.ts.
import type { Batch, GuestMeal, Id, Keep, Meal, Slot, WeekPlan } from '../../domain/types.ts';
import { MEALS_PER_BATCH, PORTION, SERVINGS_AT_SCALE_1, SLOTS, WEEK_DAYS } from '../limits.ts';
import { guestShare, nutrition } from '../nutrition.ts';
import { createChooser } from './choose.ts';
import type { Dish, Kitchen } from './kitchen.ts';

export interface Draft {
  plan: WeekPlan;
  /** What the household fixed, and the dishes of every day. */
  keep: Keep;
  /** Something had to be left open or takes longer than allowed. */
  hasFlaw: boolean;
}
/** Of the wish that must be left in a pot of fixed size before somebody else joins it. */
const ENOUGH_LEFT = 0.8;

/** `enoughLeft`: more of it if leftovers of a fixed amount have made a day short. */
export function draftWeek(
  kitchen: Kitchen,
  random: () => number,
  attempt: number,
  enoughLeft: number = ENOUGH_LEFT,
): Draft {
  const { input, dates } = kitchen;
  const { people, keep } = input;
  const everybody = people.map((_, person) => person);
  const dayNumbers = dates.map((_, day) => day);
  const chooser = createChooser(kitchen, random, attempt);
  const batches: Batch[] = keep.batches.map((batch) => ({ ...batch }));
  const meals: Meal[] = keep.meals.map((meal) => ({ ...meal }));
  const positions = new Map(people.map((person, at) => [person.id, at]));
  const isEveryDay = new Set<Id>();
  let hasFlaw = false;
  let count = 0;

  const dayOf = (batch: Batch) => kitchen.dayOf(batch.cookDate);
  const add = (dish: Pick<Dish, 'recipe'>, day: number, scale = 0): Batch => {
    const batch = { id: `new-${count++}`, recipeId: dish.recipe.id, scale, cookDate: dates[day]! };
    batches.push(batch);
    return batch;
  };
  const put = (batch: Batch, person: number, day: number, slot: Slot, more: Partial<Meal> = {}): void => {
    const at = { personId: people[person]!.id, date: dates[day]!, slot };
    meals.push({ ...at, kind: 'batch', batchId: batch.id, ...more });
    const dish = kitchen.dishOfBatch(batch);
    if (dish) chooser.eat(dish, person, day);
  };
  const mealsFrom = (batch: Batch): Meal[] => meals.filter((meal) => meal.batchId === batch.id);
  const times = (batch: Batch, person: number): number =>
    mealsFrom(batch).filter((meal) => meal.personId === people[person]!.id).length;

  /** Whether these people can eat from a pot on a day: it keeps, suits them and has enough left. */
  const canServe = (batch: Batch, eaters: readonly number[], day: number, slot: Slot): boolean => {
    const dish = kitchen.dishOfBatch(batch);
    const age = day - dayOf(batch);
    if (!dish || age < 0 || age > dish.recipe.leftovers.days) return false;
    if (
      !dish.recipe.slots.includes(slot) &&
      !(slot === 'lunch' && age > 0 && dish.recipe.slots.includes('dinner'))
    )
      return false;
    const isEaten = (person: number) =>
      mealsFrom(batch).some((meal) => meal.personId === people[person]!.id && meal.date === dates[day]);
    if (
      !eaters.every(
        (person) => dish.servings[person]!.fits && times(batch, person) < MEALS_PER_BATCH && !isEaten(person),
      )
    )
      return false;
    if (!(batch.scale > 0)) return true;
    // A fixed amount: what the others leave must do.
    let rest = 1;
    let promised = 0;
    for (const meal of mealsFrom(batch)) {
      if (meal.share !== undefined) rest -= meal.share;
      else
        promised += kitchen.targetOf(positions.get(meal.personId) ?? 0, kitchen.dayOf(meal.date), meal.slot);
    }
    for (const guest of guestsOf(batch)) rest -= guestShare(guest, batch.scale);
    const left = rest * nutrition(dish.recipe, batch.scale, input.ingredients).kcal - promised;
    const wish = eaters.reduce((sum, person) => sum + kitchen.targetOf(person, day, slot), 0);
    const servings = rest * batch.scale * SERVINGS_AT_SCALE_1;
    return left >= enoughLeft * wish && servings >= PORTION[slot].min * eaters.length;
  };
  /** Guests who will eat from a kept pot, because the household does. */
  const guestsOf = (batch: Batch): GuestMeal[] =>
    input.guests.filter((guest) =>
      mealsFrom(batch).some((meal) => meal.date === guest.date && meal.slot === guest.slot),
    );

  // ---------------------------------------------------------------- what is settled already
  const isPinned = new Set<Batch>();
  for (const batch of batches) {
    const dish = kitchen.dishOfBatch(batch);
    const day = dayOf(batch);
    if (!dish) continue;
    const own = mealsFrom(batch);
    for (const meal of own) {
      const person = positions.get(meal.personId);
      if (person !== undefined) chooser.eat(dish, person, kitchen.dayOf(meal.date));
    }
    if (own.length === 0 && !batch.cooked && day >= 0 && day < WEEK_DAYS) isPinned.add(batch);
    const slot = own.some((meal) => meal.slot === 'dinner')
      ? 'dinner'
      : (own[0]?.slot ?? dish.recipe.slots[0]!);
    // What was cooked before today takes no more room.
    const eaters = day >= 0 && day < WEEK_DAYS && !batch.cooked ? everybody : [];
    chooser.take(dish, { slot, day: Math.min(Math.max(day, 0), WEEK_DAYS - 1), eaters });
  }
  /** The kept dish that is on the table at this meal. */
  const keptAt = (day: number, slot: Slot): Batch | null => {
    for (const person of everybody) {
      const meal = kitchen.keptMealAt(person, day, slot);
      const batch = meal?.kind === 'batch' && batches.find((one) => one.id === meal.batchId);
      if (batch) return batch;
    }
    for (const batch of isPinned)
      if (dayOf(batch) === day && kitchen.dishOfBatch(batch)!.recipe.slots.includes(slot)) return batch;
    return null;
  };
  /** Seats everybody at the kept dish who can eat it, and returns the others. */
  const joinKept = (batch: Batch | null, eaters: number[], day: number, slot: Slot): number[] => {
    if (!batch) return eaters;
    const joining = eaters.filter((person) => canServe(batch, [person], day, slot));
    // The household chose this dish. If nobody may eat it, the check says so.
    const isStuck = joining.length === 0 && isPinned.has(batch) && mealsFrom(batch).length === 0;
    const seated: number[] = isStuck ? eaters : [];
    if (!isStuck) for (const person of joining) if (canServe(batch, [person], day, slot)) seated.push(person);
    for (const person of seated) put(batch, person, day, slot);
    isPinned.delete(batch);
    return eaters.filter((person) => !seated.includes(person));
  };
  /** Everybody gets their own dish; equal ones share a pot. */
  const cookEach = (eaters: readonly number[], day: number, slot: Slot): Batch[] => {
    const cooked = new Map<Id, Batch>();
    for (const person of eaters) {
      const place = { slot, day, eaters: [person] };
      const allowed = (dish: Dish) =>
        !batches.some(
          (batch) =>
            batch.cookDate === dates[day] &&
            kitchen.dishOfBatch(batch)?.id === dish.id &&
            (batch.scale > 0 ||
              batch.recipeId !== dish.recipe.id ||
              // A pot that is made already, of food that this person must not get.
              !kitchen.dishOfBatch(batch)!.servings[person]!.fits),
        );
      const share = [...cooked.values()].find(
        (batch) => slot === 'dinner' && canServe(batch, [person], day, slot),
      );
      if (share) {
        put(share, person, day, slot);
        continue;
      }
      let dish = chooser.choose({ ...place, allowed });
      if (!dish) {
        hasFlaw = true;
        dish = chooser.choose({ ...place, allowed, orSlow: true });
      }
      if (!dish) continue;
      // Never a pot with food that this phone does not know: nobody can say whom it suits.
      let batch = batches.find(
        (one) =>
          one.cookDate === dates[day] && one.recipeId === dish.recipe.id && kitchen.dishOfBatch(one) !== null,
      );
      if (!batch) {
        batch = add(dish, day);
        chooser.take(dish, place);
      }
      cooked.set(dish.id, batch);
      put(batch, person, day, slot);
    }
    return [...cooked.values()];
  };

  // ---------------------------------------------------------------- dinners
  const hasDinner = dayNumbers.map((day) => kitchen.openFor(day, 'dinner').length > 0);
  const cooks = chooseCookingDays();
  const dinners: (Batch | null)[] = [];
  let pot: Batch | null = null;
  for (const day of dayNumbers) {
    const kept = keptAt(day, 'dinner');
    if (kept) {
      const others = joinKept(kept, kitchen.openFor(day, 'dinner'), day, 'dinner');
      if (others.length > 0) cookEach(others, day, 'dinner');
      dinners[day] = pot = kept;
      continue;
    }
    dinners[day] = null;
    const eaters = kitchen.openFor(day, 'dinner');
    if (eaters.length === 0) continue;
    const lasts = pot !== null && canServe(pot, eaters, day, 'dinner');
    if (cooks[day] || !lasts) {
      let gap = 1;
      while (day + gap < WEEK_DAYS && !cooks[day + gap] && hasDinner[day + gap]) gap++;
      const place = {
        slot: 'dinner' as const,
        day,
        eaters,
        later: dayNumbers.filter((one) => one > day && cooks[one]),
      };
      const dish =
        (gap > 1
          ? chooser.choose({ ...place, allowed: (one) => one.recipe.leftovers.days >= gap - 1 })
          : null) ?? chooser.choose(place);
      if (dish) {
        pot = add(dish, day);
        chooser.take(dish, place);
      } else if (!lasts) {
        const cooked = cookEach(eaters, day, 'dinner');
        pot = cooked.length === 1 ? cooked[0]! : null;
        dinners[day] = pot;
        continue;
      }
    }
    dinners[day] = pot;
    for (const person of eaters) put(pot!, person, day, 'dinner');
  }

  // ---------------------------------------------------------------- the other meals
  for (const day of dayNumbers) seatUsual(day);
  for (const day of dayNumbers)
    for (const slot of SLOTS) {
      if (slot === 'dinner') continue;
      const open = kitchen.openFor(day, slot).filter((person) => !kitchen.usualAt(person, day, slot));
      const eaters = joinKept(keptAt(day, slot), open, day, slot);
      if (eaters.length === 0) continue;
      const hasGuests = kitchen.guestsAt(day, slot).length > 0;
      if (slot === 'lunch' && !hasGuests) {
        const before = dinners[day - 1];
        if (before && before !== dinners[day] && canServe(before, eaters, day, slot)) {
          for (const person of eaters) put(before, person, day, slot);
          continue;
        }
      }
      if (slot === 'lunch' || hasGuests) {
        const isNew = (dish: Dish) =>
          !batches.some(
            (batch) => batch.cookDate === dates[day] && kitchen.dishOfBatch(batch)?.id === dish.id,
          );
        const dish = chooser.choose({ slot, day, eaters, allowed: isNew });
        if (dish) {
          const batch = add(dish, day);
          chooser.take(dish, { slot, day, eaters });
          for (const person of eaters) put(batch, person, day, slot);
          continue;
        }
      }
      cookEach(eaters, day, slot);
    }

  const used = new Set(meals.map((meal) => meal.batchId));
  const plan: WeekPlan = {
    id: input.id,
    weekStart: input.weekStart,
    shoppingDay: input.shoppingDay,
    // A kept dish without an amount that nobody eats would be an empty pot.
    batches: batches.filter((batch) => used.has(batch.id) || batch.scale > 0),
    meals,
    guests: seatGuests(),
  };
  const all: Keep = {
    batches: [...keep.batches, ...batches.filter((batch) => isEveryDay.has(batch.id))],
    meals: [...keep.meals, ...meals.filter((meal) => isEveryDay.has(meal.batchId ?? ''))],
  };
  return { plan, keep: all, hasFlaw };

  /** Kept dinners and guests fix some days; more are added where the longest gap shrinks most. */
  function chooseCookingDays(): boolean[] {
    const chosen = dayNumbers.map(() => false);
    const days = new Set<number>();
    const cook = (day: number) => {
      days.add(day);
      if (day >= 0 && day < WEEK_DAYS) chosen[day] = true;
    };
    for (const batch of batches) {
      const own = mealsFrom(batch);
      const isDinner = own.some((meal) => meal.slot === 'dinner');
      if (isDinner || (isPinned.has(batch) && keptAt(dayOf(batch), 'dinner') === batch)) cook(dayOf(batch));
    }
    const first = hasDinner.indexOf(true);
    if (first >= 0 && !dayNumbers.slice(0, first + 1).some((day) => chosen[day])) cook(first);
    for (const day of dayNumbers) if (hasDinner[day] && kitchen.guestsAt(day, 'dinner').length > 0) cook(day);

    const possible = dayNumbers
      .filter((day) => hasDinner[day] && !chosen[day] && kitchen.choices('dinner', [], day).length > 0)
      .map((day) => ({ day, order: random() }))
      .sort((a, b) => a.order - b.order);
    const longestGap = (extra: number): number => {
      let gap = 0;
      let longest = 0;
      for (const day of dayNumbers) {
        gap = chosen[day] || day === extra ? 0 : gap + 1;
        longest = Math.max(longest, gap);
      }
      return longest;
    };
    while (days.size < input.cookDays) {
      let best = -1;
      let least = Infinity;
      for (const { day } of possible) {
        if (chosen[day]) continue;
        const gap = longestGap(day);
        if (gap < least) {
          least = gap;
          best = day;
        }
      }
      if (best < 0) break;
      cook(best);
    }
    return chosen;
  }

  /** One pot a day for all who have the same dish every day. */
  function seatUsual(day: number): void {
    for (const slot of SLOTS) {
      const groups = new Map<Id, number[]>();
      for (const person of everybody) {
        const usual = kitchen.usualAt(person, day, slot);
        if (usual) groups.set(usual.recipe.id, [...(groups.get(usual.recipe.id) ?? []), person]);
      }
      for (const eaters of groups.values()) {
        const usuals = eaters.map((person) => kitchen.usualAt(person, day, slot)!);
        const servings = usuals.reduce((sum, usual) => sum + usual.servings, 0);
        const batch = add(usuals[0]!, day, servings / SERVINGS_AT_SCALE_1);
        isEveryDay.add(batch.id);
        eaters.forEach((person, at) => {
          const { servings: own, without } = usuals[at]!;
          put(batch, person, day, slot, {
            share: own / servings,
            ...(without.length > 0 && { without: [...without] }),
          });
        });
      }
    }
  }

  /** Guests eat what most of the household eats. */
  function seatGuests(): GuestMeal[] {
    return input.guests.map((guest) => {
      const eaters = new Map<Id, number>();
      for (const meal of meals)
        if (meal.kind === 'batch' && meal.date === guest.date && meal.slot === guest.slot)
          eaters.set(meal.batchId!, (eaters.get(meal.batchId!) ?? 0) + 1);
      let batchId = '';
      for (const batch of batches)
        if ((eaters.get(batch.id) ?? 0) > (eaters.get(batchId) ?? 0)) batchId = batch.id;
      return { ...guest, batchId };
    });
  }
}

// "Fix" (WP-6, "After a sync that merged two edits"): finds a dish for the meals that have none,
// or none that fits, and leaves everything else as it is. The same plan gives the same result
// on both phones, down to the ids: two taps, one of them offline, make one change.
import type { Batch, DateStr, GuestMeal, Id, Meal, Slot, WeekInput, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { UNASSIGNED_MAX } from '../../logic/limits.ts';
import { guestShare } from '../../logic/nutrition.ts';
import { skippedBefore, weekInput } from '../week/weekInput.ts';
import { affectedMeals } from './affected.ts';
import { diffDays, isDue, isKnown, mealKey, SLOTS, withSwaps } from './logic.ts';
import { batchById, weekDates } from './weekView.ts';

/** One meal of a day that needs a dish, with all who go without one. */
export interface Gap {
  planId: Id;
  /** Meal key of the first person: what the swap screen takes. Absent: only guests have nothing. */
  key?: string;
  date: DateStr;
  slot: Slot;
  people: Id[];
  /** Portions for guests whose pot is gone. */
  guests: number;
}

type Data = Pick<Snapshot, 'plans' | 'planInfo' | 'people' | 'recipes' | 'ingredients'>;

const at = ({ date, slot }: { date: DateStr; slot: Slot }) => `${date}|${slot}`;

/** The days do not go together: eaten before it is cooked, or when it is too old. */
function wrongDay(s: Data, batch: Batch, date: DateStr): boolean {
  const { cookDate, cooked, recipeId } = batch;
  const days = diffDays(cookDate, date);
  if (days < 0) return !cooked;
  return isKnown(s, batch) && days > s.recipes.get(recipeId)!.leftovers.days;
}

/** The meals from today on without a dish that can be eaten. An unknown dish is one: it is said elsewhere. */
function mealsWithout(s: Data, plan: WeekPlan, today: DateStr): Map<string, Meal> {
  const found = new Map<string, Meal>();
  const planned = new Map(plan.meals.map((m) => [mealKey(m), m]));
  const add = (meal: Meal) => found.set(mealKey(meal), meal);
  for (const { id: personId, slotShares } of s.people)
    for (const date of weekDates(plan.weekStart).filter((d) => d >= today))
      for (const slot of SLOTS) {
        const meal = planned.get(mealKey({ personId, date, slot }));
        if (!meal && slotShares[slot] > 0) add({ personId, date, slot, kind: 'batch' });
        if (meal?.kind !== 'batch') continue;
        const batch = batchById(plan, meal.batchId);
        if (!batch || wrongDay(s, batch, date)) add(meal);
      }
  return found;
}

const mustNotEat = (s: Data, plan: WeekPlan, today: DateStr) => affectedMeals({ ...s, plans: [plan] }, today);

/** The pot that most of the household eats from at that meal. */
function potAt({ meals, batches }: Pick<WeekPlan, 'meals' | 'batches'>, date: DateStr, slot: Slot) {
  const here = meals.filter((m) => m.kind === 'batch' && m.date === date && m.slot === slot);
  const eaters = (b: Batch) => here.filter((m) => m.batchId === b.id).length;
  return batches
    .filter((b) => eaters(b) > 0)
    .sort((a, b) => eaters(b) - eaters(a) || a.id.localeCompare(b.id))[0];
}

/** Guests of a pot that is gone, or that nobody they eat with has any more. */
const isLost = (plan: Pick<WeekPlan, 'meals' | 'batches'>, guest: GuestMeal, today: DateStr) => {
  if (guest.date < today || !(guest.servings > 0)) return false;
  const pot = plan.batches.find((b) => b.id === guest.batchId);
  const eaten = plan.meals.some((m) => m.batchId === guest.batchId && at(m) === at(guest));
  return !pot || (!eaten && potAt(plan, guest.date, guest.slot) !== undefined);
};
/** A pot that can still become larger. */
const canGrow = (pot: Batch | undefined, today: DateStr) => !!pot && !pot.cooked && pot.cookDate >= today;

/** `unfit`: also the meals of a dish that somebody must not eat. */
export function gapsOf(s: Data, plan: WeekPlan, today: DateStr, unfit = true): Gap[] {
  const meals = mealsWithout(s, plan, today);
  if (unfit)
    for (const { meal, because } of mustNotEat(s, plan, today))
      if (because.length > 0) meals.set(mealKey(meal), meal);
  const gaps = new Map<string, Gap>();
  const gapAt = ({ date, slot }: { date: DateStr; slot: Slot }): Gap => {
    const key = at({ date, slot });
    if (!gaps.has(key)) gaps.set(key, { planId: plan.id, date, slot, people: [], guests: 0 });
    return gaps.get(key)!;
  };
  for (const meal of meals.values()) {
    const gap = gapAt(meal);
    gap.key ??= mealKey(meal);
    gap.people.push(meal.personId);
  }
  for (const guest of plan.guests) {
    if (!isLost(plan, guest, today)) continue;
    // Beside a pot that is on the stove already nothing can be done for them here.
    if (gaps.has(at(guest)) || canGrow(potAt(plan, guest.date, guest.slot), today))
      gapAt(guest).guests += guest.servings;
  }
  return [...gaps.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot),
  );
}

/** Rows come in another order on each phone; the planner's choice must not depend on it. */
const inOrder = <T>(rows: readonly T[], key: (row: T) => string): T[] =>
  [...rows].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
const sorted = (plan: WeekPlan): WeekPlan => ({
  ...plan,
  batches: inOrder(plan.batches, (b) => b.id),
  meals: inOrder(plan.meals, mealKey),
  guests: inOrder(plan.guests, (g) => `${at(g)}|${g.batchId}`),
});

const seedOf = (text: string): number =>
  [...text].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 1_000_000_007, 7);

/** What stays: every meal with a dish that fits, meals out, all that is past, and their pots. */
function staying(s: Data, given: WeekPlan, today: DateStr) {
  // Pots still to come get the products their eaters need; the others keep what they may hold by now.
  const plan = withSwaps(sorted(given), s.people, s.recipes, s.ingredients, (b) => isDue(b, today));
  const affected = mustNotEat(s, plan, today);
  const free = mealsWithout(s, plan, today);
  for (const { meal, because } of affected) if (because.length > 0) free.set(mealKey(meal), meal);
  // The dish fits as soon as something is left off the plate: then that is all that changes.
  const leaveOut = new Map(affected.filter((a) => a.because.length === 0).map((a) => [a.key, a.leaveOut]));
  const meals = plan.meals
    .filter((m) => !free.has(mealKey(m)))
    .map((m) => {
      const more = leaveOut.get(mealKey(m));
      return more ? { ...m, without: [...(m.without ?? []), ...more] } : m;
    });
  const eaten = new Set(meals.map((m) => m.batchId));
  // Guests alone at the table keep their pot.
  for (const guest of plan.guests)
    if (guest.date < today || !potAt({ meals, batches: plan.batches }, guest.date, guest.slot))
      eaten.add(guest.batchId);
  const batches = plan.batches.filter((b) => b.cooked || eaten.has(b.id));
  return { plan, free, meals, batches, leftOut: leaveOut.size };
}

/** Pots whose amount no longer goes with who eats from them: somebody left, or guests come along. */
function uneven({ plan, free, meals, batches }: ReturnType<typeof staying>, today: DateStr): Set<Id> {
  const found = new Set([...free.values()].map((m) => m.batchId));
  for (const guest of plan.guests)
    if (isLost({ meals, batches }, guest, today))
      found.add(potAt({ meals, batches }, guest.date, guest.slot)?.id);
  for (const batch of batches) {
    const shares = meals.filter((m) => m.batchId === batch.id).reduce((sum, m) => sum + (m.share ?? 0), 0);
    const guests = plan.guests.filter((g) => g.batchId === batch.id);
    const sum = guests.reduce((all, guest) => all + guestShare(guest, batch.scale), shares);
    if (Math.abs(sum - 1) > UNASSIGNED_MAX) found.add(batch.id);
  }
  return new Set(batches.filter((b) => found.has(b.id) && canGrow(b, today)).map((b) => b.id));
}

/**
 * What the planner gets: everything that stays in fixed amounts, so that only the gaps are open.
 * `loose`: the pots not cooked yet keep their dish and day, but not their amount. That gives a
 * dish where the rest of a day leaves too little or too much for the open meal.
 */
export function fixInput(s: Snapshot, given: WeekPlan, today: DateStr, loose = false): WeekInput {
  const stay = staying(s, given, today);
  const { plan, free, meals, batches } = stay;
  const pots = new Set(batches.map((b) => b.id));
  const open = loose
    ? new Set(batches.filter((b) => canGrow(b, today)).map((b) => b.id))
    : uneven(stay, today);
  const known = meals.map((m): Meal => {
    if (m.kind !== 'batch') return m;
    const { personId, date, slot } = m;
    // Eaten, but its pot is gone: the planner can do nothing with it.
    if (!pots.has(m.batchId ?? '')) return { personId, date, slot, kind: 'skipped' };
    if (!open.has(m.batchId!)) return m;
    const amountOpen = { ...m };
    delete amountOpen.share;
    return amountOpen;
  });
  // A pot with ordinary milk products that may be on the stove already, and that nobody else eats from.
  const replaced = s.people.some((p) => p.lactoseFree)
    ? plan.batches.filter((b) => !pots.has(b.id) && isDue(b, today)).map((b) => b.id)
    : [];
  const input = weekInput(s, today, plan.weekStart, {
    plan,
    // Another seed for another gap, so that a new pot does not get the id of an earlier one.
    seed: seedOf([...free.keys(), ...replaced].sort().join()),
    keep: {
      batches: batches.map((b) => (open.has(b.id) ? { ...b, scale: 0 } : b)),
      meals: [...known, ...skippedBefore(today, plan.weekStart, s.planningPeople, known)],
    },
    guests: plan.guests.filter((guest) => {
      if (!isLost({ meals, batches }, guest, today)) return pots.has(guest.batchId);
      const pot = potAt({ meals, batches }, guest.date, guest.slot);
      return !pot || open.has(pot.id);
    }),
  });
  return { ...input, open: input.open.map(sorted), stock: inOrder(input.stock, (item) => item.id) };
}

export interface Fixed {
  plan: WeekPlan;
  /** The meals that still have no dish. */
  left: Gap[];
  /** Whether `plan` is better than before at all. */
  changed: boolean;
}

/**
 * Takes over from the planner's week what fills a gap and the amounts that were open in `input`,
 * and nothing else.
 */
export function fixWeek(
  s: Snapshot,
  given: WeekPlan,
  today: DateStr,
  input: Pick<WeekInput, 'keep'>,
  built: WeekPlan,
): Fixed {
  const { plan, free, meals, batches, leftOut } = staying(s, given, today);
  const ids = new Set(batches.map((b) => b.id));
  const newMeals = new Map(built.meals.map((m) => [mealKey(m), m]));
  const newPots = new Map(built.batches.map((b) => [b.id, b]));
  // Taken over whole or not at all: a share is a part of a certain amount.
  const sized = new Set(
    input.keep.batches
      .filter(({ id, scale }) => scale === 0 && (newPots.get(id)?.scale ?? 0) > 0)
      .map((b) => b.id)
      .filter((id) => meals.every((m) => m.batchId !== id || newMeals.get(mealKey(m))?.share !== undefined)),
  );
  const pots = batches.map((b) => (sized.has(b.id) ? { ...b, scale: newPots.get(b.id)!.scale } : b));
  const stay = meals.map((m) =>
    sized.has(m.batchId ?? '') ? { ...m, share: newMeals.get(mealKey(m))!.share! } : m,
  );
  const fill = (skip: ReadonlySet<string>): WeekPlan => {
    const filled = built.meals.filter((m) => free.has(mealKey(m)) && !skip.has(mealKey(m)));
    const used = new Set(filled.map((m) => m.batchId));
    const fresh = built.batches.filter((b) => !ids.has(b.id) && used.has(b.id));
    const week = { ...plan, batches: [...pots, ...fresh], meals: [...stay, ...filled], guests: [] };
    // Somebody may have joined a pot that stays, or left it.
    const isMade = (b: Batch) => ids.has(b.id) && isDue(b, today);
    return withSwaps(week, s.people, s.recipes, s.ingredients, isMade);
  };
  // What the planner gave up on is no answer.
  const gaps = gapsOf(s, fill(new Set()), today);
  const next = fill(new Set(gaps.flatMap((g) => g.people.map((id) => `${id}|${at(g)}`))));

  let seated = 0;
  const guests = new Map<string, GuestMeal>();
  for (const guest of plan.guests) {
    let to = guest;
    if (isLost(next, guest, today)) {
      // Where the planner counted them in, if it did.
      const seat = built.guests.find((g) => at(g) === at(guest))?.batchId;
      const pot = next.batches.find((b) => b.id === seat) ?? potAt(next, guest.date, guest.slot);
      if (pot && (sized.has(pot.id) || !ids.has(pot.id))) {
        to = { ...guest, batchId: pot.id };
        seated++;
      }
    }
    const key = `${at(to)}|${to.batchId}`;
    const there = guests.get(key);
    guests.set(key, there ? { ...there, servings: there.servings + to.servings } : to);
  }
  next.guests = [...guests.values()];
  return {
    plan: next,
    left: gapsOf(s, next, today),
    changed: next.meals.length > meals.length || seated > 0 || leftOut > 0,
  };
}

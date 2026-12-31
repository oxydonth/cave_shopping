// Step 2b owns this: the dishes that can take the place of one dish of a plan (WP-6,
// "Swap"). Step 2g takes the first.
import type { Batch, DateStr, Id, Meal, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { planningStock, rankByStock } from './inventory.ts';
import {
  createPortioner,
  diffDays,
  dishId,
  fitFor,
  mealKey,
  mealNutrition,
  weekday,
  type Fit,
} from './logic.ts';

export interface SwapInput {
  snapshot: Snapshot;
  plan: WeekPlan;
  /** The meal tapped; all meals of its batch change. */
  mealKey: string;
  today: DateStr;
  /** "Only for me": only this person's meal moves to a batch of its own. */
  only?: Id;
  /** "Use it sooner": only dishes for meals up to this day. */
  until?: DateStr;
  /** Opened with a dish already chosen: only this one is looked at. */
  recipeId?: Id;
}
export interface SwapCandidate {
  recipeId: Id;
  /** The plan with the dish swapped, ready for `savePlan`. */
  plan: WeekPlan;
  without: { personId: Id; ingredientIds: Id[] }[];
  /** Ingredients not at home; 0: "all at home". */
  missing: number;
  /** Ingredients at home, the largest amount first; oils are not worth naming. */
  atHome: Id[];
  /** Of those, what should be used soon. */
  usesSoon: Id[];
  /** kcal of this meal with the new dish, by person. */
  kcal: Record<Id, number>;
  minutes: number;
  /** Change of kcal of the tapped day, by person. */
  kcalChange: Record<Id, number>;
}
export interface Swaps {
  candidates: SwapCandidate[];
  /**
   * For "Show the other dishes". `overTime`: minutes, over the limit of that day;
   * `keeps`: days it keeps, too few for one of the meals.
   */
  others: { recipeId: Id; because: Fit['because']; overTime?: number; keeps?: number }[];
}

export const SWAPS_SHOWN = 8;

/** A dinner dish also serves as a later lunch (WP-4). */
const serves = (recipe: Recipe, slot: Slot, after: boolean) =>
  recipe.slots.includes(slot) || (after && slot === 'lunch' && recipe.slots.includes('dinner'));

/**
 * The meals that get the new dish: those of the batch. A meal without a dish (open,
 * eaten out or skipped) gets a batch of its own, with all who are open there too.
 */
export function swapTarget({
  snapshot: s,
  plan,
  mealKey: key,
  only,
}: Pick<SwapInput, 'snapshot' | 'plan' | 'mealKey' | 'only'>): {
  batch: Batch;
  eating: Meal[];
  open: boolean;
} | null {
  const [personId, date, slot] = key.split('|') as [Id, DateStr, Slot];
  const meal = plan.meals.find((m) => mealKey(m) === key);
  const found = meal?.kind === 'batch' ? plan.batches.findLast((b) => b.id === meal.batchId) : undefined;
  if (found) {
    const eating = plan.meals.filter((m) => m.batchId === found.id && (!only || m.personId === only));
    return eating.length ? { batch: found, eating, open: false } : null;
  }
  if (!date || !slot || !s.people.some((p) => p.id === personId)) return null;
  const there = plan.meals.filter((m) => m.date === date && m.slot === slot);
  const hasDish = (m: Meal) => plan.batches.some((b) => b.id === m.batchId);
  const who =
    meal && meal.kind !== 'batch'
      ? [personId]
      : s.people
          .map((p) => p.id)
          .filter((id) => !there.some((m) => m.personId === id && (m.kind !== 'batch' || hasDish(m))));
  if (!who.length) return null;
  const batch: Batch = {
    id: `${plan.id}-${date}-${slot}-${who.join('-')}`,
    recipeId: '',
    scale: who.length / 2,
    cookDate: date,
  };
  const eating = who.map((id): Meal => {
    const share = 1 / who.length;
    return { personId: id, date, slot, kind: 'batch', batchId: batch.id, share };
  });
  return { batch, eating, open: true };
}

export function swapCandidates(input: SwapInput): Swaps {
  const { snapshot: s, plan, mealKey: key, today, only, until, recipeId } = input;
  const target = swapTarget(input);
  if (!target) return { candidates: [], others: [] };
  const { batch, eating, open } = target;
  const meal = eating.find((m) => mealKey(m) === key) ?? eating[0]!;
  if (until !== undefined && meal.date > until) return { candidates: [], others: [] };
  const eaters = s.planningPeople.filter((p) => eating.some((m) => m.personId === p.id));
  const now = s.recipes.get(batch.recipeId);
  const limit = s.settings.timeLimits[weekday(batch.cookDate)];
  const others: Swaps['others'] = [];
  const days = Math.max(0, ...eating.map((m) => diffDays(batch.cookDate, m.date)));
  const fits = [...s.recipes.values()].flatMap((recipe) => {
    if (recipeId !== undefined && recipe.id !== recipeId) return [];
    if (recipe.retired || (now && dishId(recipe) === dishId(now))) return [];
    // A breakfast is not offered for a dinner.
    if (!eating.every((m) => serves(recipe, m.slot, m.date > batch.cookDate))) return [];
    const by = eaters.map((p) => ({ personId: p.id, ...fitFor(recipe, p, s.ingredients) }));
    const because = by.flatMap((f) => f.because);
    if (because.length) {
      others.push({ recipeId: recipe.id, because });
      return [];
    }
    if (days > recipe.leftovers.days) {
      others.push({ recipeId: recipe.id, because: [], keeps: recipe.leftovers.days });
      return [];
    }
    if (limit !== undefined && recipe.minutes.total > limit) {
      others.push({ recipeId: recipe.id, because: [], overTime: recipe.minutes.total });
      return [];
    }
    return [{ recipe, by }];
  });
  const stock = planningStock(
    plan,
    s.plans.filter((p) => p.id !== plan.id),
    s.stock,
    s.recipes,
    s.ingredients,
    today,
    [batch.id],
  );
  const ranked = rankByStock({
    recipes: new Map(fits.map((f) => [f.recipe.id, f.recipe])),
    ingredients: s.ingredients,
    stock,
    people: s.planningPeople,
    eaters: eaters.map((p) => p.id),
    today,
    cookDate: batch.cookDate,
  });
  const day = (p: WeekPlan, personId: Id) =>
    p.meals
      .filter((m) => m.date === meal.date && m.personId === personId)
      .reduce((a, m) => a + mealNutrition(p, mealKey(m), s.recipes, s.ingredients, s.people).kcal, 0);
  const own = only ? `${batch.id}-${only}` : batch.id;
  const portioner = createPortioner(s.planningPeople, s.recipes, s.ingredients);
  const known = new Set(portioner.solve(plan, { from: today }).problems.map((p) => JSON.stringify(p)));
  const dishes = new Set<Id>();
  const candidates = ranked.flatMap((option): SwapCandidate[] => {
    const recipe = s.recipes.get(option.recipeId)!;
    // Only one version of a dish.
    if (dishes.has(dishId(recipe))) return [];
    dishes.add(dishId(recipe));
    const moved = eating.map((m) => {
      const without = option.without.find((w) => w.personId === m.personId)?.ingredientIds;
      const next: Meal = { ...m, batchId: own, without: without ?? [] };
      if (!without) delete next.without;
      return next;
    });
    const fresh = { ...batch, id: own, recipeId: recipe.id };
    // What another dish used in the pot does not carry over.
    delete fresh.swaps;
    const replaced = new Map(moved.map((m) => [mealKey(m), m]));
    const changed: WeekPlan = {
      ...plan,
      batches: only
        ? [...plan.batches, { ...fresh, scale: batch.scale / 2 }]
        : open
          ? [...plan.batches, fresh]
          : plan.batches.map((b) => (b.id === batch.id ? fresh : b)),
      meals: [
        ...plan.meals.map((m) => replaced.get(mealKey(m)) ?? m),
        ...moved.filter((n) => !plan.meals.some((m) => mealKey(m) === mealKey(n))),
      ],
    };
    const solved = portioner.solve(changed, { from: today });
    // A dish that breaks something is not offered.
    if (solved.problems.some((p) => !known.has(JSON.stringify(p)))) return [];
    const next = solved.plan;
    const short = new Set(option.missing.map((m) => m.ingredientId));
    const atHome = [...recipe.items]
      .sort((a, b) => b.grams - a.grams)
      .map((i) => i.ingredientId)
      .filter((id) => !short.has(id) && s.ingredients.get(id)?.aisle !== 'oils');
    return [
      {
        recipeId: recipe.id,
        plan: next,
        without: option.without,
        missing: option.missing.length,
        atHome,
        usesSoon: option.usesSoon,
        kcal: Object.fromEntries(
          next.meals
            .filter((m) => m.date === meal.date && m.slot === meal.slot)
            .filter((m) => eaters.some((p) => p.id === m.personId))
            .map((m) => [
              m.personId,
              mealNutrition(next, mealKey(m), s.recipes, s.ingredients, s.people).kcal,
            ]),
        ),
        minutes: recipe.minutes.total,
        kcalChange: Object.fromEntries(eaters.map((p) => [p.id, day(next, p.id) - day(plan, p.id)])),
      },
    ];
  });
  // All at home first, then one or two missing; within that the smallest change.
  const group = (c: SwapCandidate) => (c.missing === 0 ? 0 : c.missing <= 2 ? 1 : 2);
  const change = (c: SwapCandidate) => Object.values(c.kcalChange).reduce((a, k) => a + Math.abs(k), 0);
  candidates.sort(
    (a, b) => group(a) - group(b) || change(a) - change(b) || a.recipeId.localeCompare(b.recipeId),
  );
  return { candidates: candidates.slice(0, SWAPS_SHOWN), others };
}

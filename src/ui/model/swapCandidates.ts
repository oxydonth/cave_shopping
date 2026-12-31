// Step 2b owns this: the dishes that can take the place of one dish of a plan (WP-6,
// "Swap"). Step 2g takes the first.
import type { DateStr, Id, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { planningStock, rankByStock } from './inventory.ts';
import { createPortioner, dishId, fitFor, mealKey, mealNutrition, weekday, type Fit } from './logic.ts';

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
  minutes: number;
  /** Change of kcal of the tapped day, by person. */
  kcalChange: Record<Id, number>;
}
export interface Swaps {
  candidates: SwapCandidate[];
  /** For "Show the other dishes". `overTime`: minutes, over the limit of that day. */
  others: { recipeId: Id; because: Fit['because']; overTime?: number }[];
}

export const SWAPS_SHOWN = 8;

export function swapCandidates(input: SwapInput): Swaps {
  const { snapshot: s, plan, mealKey: key, today, only, until, recipeId } = input;
  const meal = plan.meals.find((m) => mealKey(m) === key);
  const batch = plan.batches.find((b) => b.id === meal?.batchId);
  if (!meal || !batch) return { candidates: [], others: [] };
  if (until !== undefined && meal.date > until) return { candidates: [], others: [] };
  const eating = plan.meals.filter((m) => m.batchId === batch.id && (!only || m.personId === only));
  const eaters = s.planningPeople.filter((p) => eating.some((m) => m.personId === p.id));
  const now = s.recipes.get(batch.recipeId);
  const limit = s.settings.timeLimits[weekday(batch.cookDate)];
  const others: Swaps['others'] = [];
  const fits = [...s.recipes.values()].flatMap((recipe) => {
    if (recipeId !== undefined && recipe.id !== recipeId) return [];
    if (recipe.retired || (now && dishId(recipe) === dishId(now))) return [];
    const by = eaters.map((p) => ({ personId: p.id, ...fitFor(recipe, p, s.ingredients) }));
    const because = by.flatMap((f) => f.because);
    if (because.length) {
      others.push({ recipeId: recipe.id, because });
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
    const changed: WeekPlan = {
      ...plan,
      batches: only
        ? [...plan.batches, { ...batch, id: own, recipeId: recipe.id, scale: batch.scale / 2 }]
        : plan.batches.map((b) => (b.id === batch.id ? { ...b, recipeId: recipe.id } : b)),
      meals: plan.meals.map((m) => {
        if (!eating.includes(m)) return m;
        const without = option.without.find((w) => w.personId === m.personId)?.ingredientIds;
        const swapped = { ...m, batchId: own, without: without ?? [] };
        if (!without) delete (swapped as { without?: Id[] }).without;
        return swapped;
      }),
    };
    const solved = portioner.solve(changed, { from: today });
    // A dish that breaks something is not offered.
    if (solved.problems.some((p) => !known.has(JSON.stringify(p)))) return [];
    const next = solved.plan;
    return [
      {
        recipeId: recipe.id,
        plan: next,
        without: option.without,
        missing: option.missing.length,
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

// Step 2b owns this: the dishes that can take the place of one dish of a plan (WP-6,
// "Swap"). Step 2g takes the first.
import type { Batch, DateStr, Id, Meal, Problem, Recipe, Slot, WeekPlan } from '../../domain/types.ts';
import type { Snapshot } from '../port.ts';
import { planningStock, rankByStock } from './inventory.ts';
import { potId } from './potId.ts';
import {
  createPortioner,
  diffDays,
  dishId,
  fitFor,
  isDue,
  isKnown,
  mealKey,
  potOf,
  itemsForBatch,
  mealNutrition,
  weekday,
  withSwaps,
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
  /** A product that is not to be had: no dish whose pot would need it. */
  soldOut?: Id;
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
  /** What the swap would newly break. Empty, unless no dish at all fits without. */
  off: Problem[];
  /** Set on the dish that somebody else has at that meal already: their pot, shared. */
  joins?: Id;
}
export interface Swaps {
  candidates: SwapCandidate[];
  /**
   * For "Show the other dishes". `overTime`: minutes, over the limit of that day;
   * `keeps`: days it keeps, too few for one of the meals. `problem`: what it would break.
   */
  others: { recipeId: Id; because: Fit['because']; overTime?: number; keeps?: number; problem?: Problem }[];
}

export const SWAPS_SHOWN = 8;

/** Misses of variety and calories: with few dishes, offered and named rather than nothing. */
const SOFT: readonly string[] = [
  'repeated',
  'dayOver',
  'dayUnder',
  'weekOver',
  'weekUnder',
  'proteinLow',
  'portionSmall',
  'portionLarge',
  'cookDaysOver',
];
/** The same miss, whatever its amounts and whichever batch is named. */
const sameMiss = (p: Problem) => [p.code, p.personId, p.date, p.slot, p.recipeId, p.ingredientId].join('|');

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
  // Out or skipped: all who are so at that meal, as one row of the day shows them, or "only" one.
  const who =
    meal && meal.kind !== 'batch'
      ? there.filter((m) => m.kind === meal.kind && (!only || m.personId === only)).map((m) => m.personId)
      : s.people
          .map((p) => p.id)
          .filter((id) => !there.some((m) => m.personId === id && (m.kind !== 'batch' || hasDish(m))));
  if (!who.length) return null;
  const batch: Batch = {
    id: potId(plan.id, date, slot, ...who),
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

const group = (c: SwapCandidate) => (c.missing === 0 ? 0 : c.missing <= 2 ? 1 : 2);
const change = (c: SwapCandidate) => Object.values(c.kcalChange).reduce((a, k) => a + Math.abs(k), 0);

/** Without a catch first; then all at home, then one or two missing; then the smallest change. */
export const bySwapOrder = (a: SwapCandidate, b: SwapCandidate): number =>
  a.off.length - b.off.length ||
  group(a) - group(b) ||
  change(a) - change(b) ||
  a.recipeId.localeCompare(b.recipeId);

export function swapCandidates(input: SwapInput): Swaps {
  const { snapshot: s, plan, mealKey: key, today, only, until, recipeId, soldOut } = input;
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
    if (recipe.retired || !isKnown(s, { recipeId: recipe.id }) || (now && dishId(recipe) === dishId(now)))
      return [];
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
  // A meal whose pot is gone, as after both phones changed a week, or whose dish nobody here
  // knows, has no calories to count.
  const counted = (p: WeekPlan) => (m: Meal) =>
    m.kind !== 'batch' || p.batches.some((b) => b.id === m.batchId && isKnown(s, b));
  const day = (p: WeekPlan, personId: Id) =>
    p.meals
      .filter((m) => m.date === meal.date && m.personId === personId)
      // An unknown dish stays as it is, so it is no part of the change.
      .filter(counted(p))
      .reduce((a, m) => a + mealNutrition(p, mealKey(m), s.recipes, s.ingredients, s.people).kcal, 0);
  const own = only ? potId(batch.id, only) : batch.id;
  const portioner = createPortioner(s.planningPeople, s.recipes, s.ingredients);
  const known = new Map(portioner.solve(plan, { from: today }).problems.map((p) => [sameMiss(p), p]));
  // A dish that is now in the week once more counts as new.
  const isNew = (p: Problem) => {
    const before = known.get(sameMiss(p));
    return !before || (p.code === 'repeated' && (p.actual ?? 0) > (before.actual ?? 0));
  };
  /** What the pot shared with somebody has and lacks at home, beside all other dishes. */
  function atHomeFor(shared: WeekPlan, batchId: Id): Pick<SwapCandidate, 'missing' | 'atHome'> {
    // A cooked dish is there.
    if (shared.batches.some((b) => b.id === batchId && b.cooked)) return { missing: 0, atHome: [] };
    const others = s.plans.filter((p) => p.id !== shared.id);
    const free = planningStock(shared, others, s.stock, s.recipes, s.ingredients, today, [batchId]);
    const items = itemsForBatch(shared, batchId, s.recipes, s.ingredients);
    const have = (id: Id) => free.filter((f) => f.ingredientId === id).reduce((sum, f) => sum + f.grams, 0);
    // As `rankByStock` counts it for the other dishes.
    const enough = items.filter((i) => have(i.ingredientId) >= 0.95 * i.grams);
    return {
      missing: items.length - enough.length,
      atHome: enough
        .sort((a, b) => b.grams - a.grams)
        .map((i) => i.ingredientId)
        .filter((id) => s.ingredients.get(id)?.aisle !== 'oils'),
    };
  }

  /** The dish on these meals, with its portions; `null` if it would break something that matters. */
  function offered(
    recipe: Recipe,
    batches: WeekPlan['batches'],
    moved: Meal[],
    without: SwapCandidate['without'],
  ): SwapCandidate | null {
    const replaced = new Map(moved.map((m) => [mealKey(m), m]));
    const changed: WeekPlan = {
      ...plan,
      batches,
      meals: [
        ...plan.meals.map((m) => replaced.get(mealKey(m)) ?? m),
        ...moved.filter((n) => !plan.meals.some((m) => mealKey(m) === mealKey(n))),
      ],
    };
    // The products for whoever eats it now; a pot that may be cooked by now keeps what it holds.
    const isMade = (b: Batch) => plan.batches.includes(b) && isDue(b, today);
    const made = withSwaps(changed, s.planningPeople, s.recipes, s.ingredients, isMade);
    const pot = made.batches.find((b) => b.id === moved[0]!.batchId)!;
    if (potOf(s.recipes, pot)!.items.some((row) => row.ingredientId === soldOut)) return null;
    const solved = portioner.solve(made, { from: today });
    const off = solved.problems.filter(isNew);
    const hard = off.find((p) => !SOFT.includes(p.code));
    if (hard) {
      others.push({ recipeId: recipe.id, because: [], problem: hard });
      return null;
    }
    const next = solved.plan;
    return {
      recipeId: recipe.id,
      plan: next,
      without,
      missing: 0,
      atHome: [],
      usesSoon: [],
      kcal: Object.fromEntries(
        next.meals
          .filter((m) => m.date === meal.date && m.slot === meal.slot)
          .filter((m) => eaters.some((p) => p.id === m.personId))
          // Somebody who shares the dish on another day may have lost their pot at this meal.
          .filter(counted(next))
          .map((m) => [m.personId, mealNutrition(next, mealKey(m), s.recipes, s.ingredients, s.people).kcal]),
      ),
      minutes: recipe.minutes.total,
      kcalChange: Object.fromEntries(eaters.map((p) => [p.id, day(next, p.id) - day(plan, p.id)])),
      off,
    };
  }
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
    delete fresh.ordinary;
    const batches = only
      ? [...plan.batches, { ...fresh, scale: batch.scale / 2 }]
      : open
        ? [...plan.batches, fresh]
        : plan.batches.map((b) => (b.id === batch.id ? fresh : b));
    const found = offered(recipe, batches, moved, option.without);
    if (!found) return [];
    const short = new Set(option.missing.map((m) => m.ingredientId));
    // What this pot gets and somebody eats, not what the recipe names.
    const items = itemsForBatch(found.plan, own, s.recipes, s.ingredients);
    const atHome = items
      .sort((a, b) => b.grams - a.grams)
      .map((i) => i.ingredientId)
      .filter((id) => !short.has(id) && s.ingredients.get(id)?.aisle !== 'oils');
    return [{ ...found, missing: option.missing.length, atHome, usesSoon: option.usesSoon }];
  });
  candidates.sort(bySwapOrder);

  // Somebody who was out, or has no dish, is first offered what the others have at this meal.
  // Not for "use it sooner": their food is planned already.
  const pots =
    !open || until !== undefined
      ? []
      : plan.batches.filter(
          (b) =>
            plan.meals.some((m) => m.batchId === b.id && m.date === meal.date && m.slot === meal.slot) &&
            !eating.some((m) => m.batchId === b.id),
        );
  const joined = pots.flatMap((pot): SwapCandidate[] => {
    const recipe = s.recipes.get(pot.recipeId);
    // What is in an unknown pot, and for whom, nobody here can say.
    if (!recipe || !isKnown(s, pot) || (recipeId !== undefined && recipe.id !== recipeId)) return [];
    const by = eaters.map((p) => ({ personId: p.id, ...fitFor(recipe, p, s.ingredients) }));
    if (by.some((f) => f.because.length) || diffDays(pot.cookDate, meal.date) > recipe.leftovers.days)
      return [];
    const moved = eating.map((m) => {
      const without = by.find((f) => f.personId === m.personId)!.without;
      const next: Meal = { ...m, batchId: pot.id, without };
      if (!without.length) delete next.without;
      return next;
    });
    const candidate = offered(
      recipe,
      plan.batches,
      moved,
      by.flatMap((f) => (f.without.length ? [{ personId: f.personId, ingredientIds: f.without }] : [])),
    );
    const host = plan.meals.find((m) => m.batchId === pot.id && m.date === meal.date && m.slot === meal.slot);
    return candidate ? [{ ...candidate, ...atHomeFor(candidate.plan, pot.id), joins: host!.personId }] : [];
  });
  const taken = new Set(joined.map((c) => dishId(s.recipes.get(c.recipeId)!)));
  const rest = candidates.filter((c) => !taken.has(dishId(s.recipes.get(c.recipeId)!)));
  // Not also named among the other dishes, say for its time: it is cooked anyway.
  for (let at = others.length - 1; at >= 0; at--)
    if (joined.some((c) => c.recipeId === others[at]!.recipeId)) others.splice(at, 1);

  // A dish that breaks something is only offered if there is no other.
  const clean = rest.filter((c) => !c.off.length);
  const offer = (dishes: SwapCandidate[]) => [...joined, ...dishes].slice(0, SWAPS_SHOWN);
  if (!clean.length) return { candidates: offer(rest), others };
  for (const c of rest)
    if (c.off.length) others.push({ recipeId: c.recipeId, because: [], problem: c.off[0]! });
  return { candidates: offer(clean), others };
}

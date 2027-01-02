// privacy: sample-data
// The true cheapest week, found by trying everything: every dish for every open meal, in every shop, with
// real portions and every rule. In the first half what it costs is worked out here as well.
import { describe, expect, it } from 'vitest';
import { rng } from '../domain/random.ts';
import type {
  Batch,
  Id,
  Ingredient,
  Meal,
  OptimiseInput,
  PriceQuote,
  Recipe,
  WeekPlan,
} from '../domain/types.ts';
import { buildWeek } from '../logic/build.ts';
import { createPortioner } from '../logic/portions.ts';
import { allocate } from '../logic/stock.ts';
import { person } from '../logic/test/inputs.ts';
import { runs } from '../logic/test/random-week.ts';
import { validateWeek } from '../logic/validate.ts';
import { createJudge } from './exact.ts';
import { inOrder } from './in-order.ts';
import { BROKEN, PER_MISSED } from './limits.ts';
import { tastes } from './price.ts';
import { compare } from './shops.ts';
import { invented } from './test/data.ts';
import { openWorld } from './world.ts';

const OPEN_MEALS = 3;
const DISHES = 5;
const pick = <T>(from: readonly T[], count: number, random: () => number): T[] => {
  const rest = [...from];
  return Array.from({ length: Math.min(count, rest.length) }, () =>
    rest.splice(Math.floor(random() * rest.length), 1),
  ).flat();
};

/** A week of one person in which everything is settled but three meals, and few dishes for those. */
function smallCase(seed: number, isPlain: boolean): { input: OptimiseInput; open: Meal[] } | null {
  const random = rng(seed * 31);
  const people = [person('person-a', 1900 + Math.floor(random() * 600))];
  const { input } = invented(seed, { shops: 2, home: isPlain ? 0 : 0.35, speciality: 1, more: { people } });
  const lasting = (food: Ingredient): Ingredient => ({ ...food, keepsDays: { closed: 60, opened: 60 } });
  const base: OptimiseInput = isPlain
    ? {
        ...input,
        ingredients: new Map([...input.ingredients].map(([id, food]) => [id, lasting(food)])),
        stock: [],
        stockUpTrip: [...input.ingredients.values()].filter((food) => food.stockUp).map((food) => food.id),
        freezerGrams: 1_000_000,
      }
    : input;
  const built = buildWeek(base);
  if (!('plan' in built)) return null;
  const { plan } = built;
  const mealsOf = (batch: Batch) => plan.meals.filter((meal) => meal.batchId === batch.id);
  const open = pick(
    plan.batches.filter((batch) => mealsOf(batch).length === 1),
    OPEN_MEALS,
    random,
  );
  if (open.length < OPEN_MEALS) return null;
  const isOpen = new Set(open.map((batch) => batch.id));
  const batches = plan.batches.filter((batch) => !isOpen.has(batch.id));
  const meals = plan.meals.filter((meal) => !isOpen.has(meal.batchId ?? ''));
  const openMeals = open.map((batch) => mealsOf(batch)[0]!);
  // Dishes of the settled week are not chosen again, and the others have to be cooked for each meal.
  const recipes = new Map<Id, Recipe>(
    batches.map(({ recipeId }) => [recipeId, { ...base.recipes.get(recipeId)!, retired: true }]),
  );
  for (const slot of new Set(openMeals.map((meal) => meal.slot))) {
    const own = open.flatMap((batch, n) => (openMeals[n]!.slot === slot ? [batch.recipeId] : []));
    const others = [...base.recipes.values()]
      .filter((one) => one.slots.includes(slot) && !recipes.has(one.id) && !own.includes(one.id))
      .map((one) => one.id);
    for (const id of [...own, ...pick(others, DISHES - own.length, random)]) {
      const recipe = base.recipes.get(id)!;
      if (!recipes.has(id)) recipes.set(id, { ...recipe, leftovers: { ...recipe.leftovers, days: 0 } });
    }
  }
  return { input: { ...base, recipes, keep: { batches, meals } }, open: openMeals };
}

/** Every week there is, with its real portions. */
function everyWeek({ input, open }: { input: OptimiseInput; open: Meal[] }): WeekPlan[] {
  const { people, recipes, ingredients, keep } = input;
  const portioner = createPortioner(people, recipes, ingredients);
  const weeks: WeekPlan[] = [];
  const choices = open.map((meal) =>
    [...recipes.values()].filter((recipe) => !recipe.retired && recipe.slots.includes(meal.slot)),
  );
  const go = (chosen: Recipe[]): void => {
    if (chosen.length < open.length) {
      for (const recipe of choices[chosen.length]!) go([...chosen, recipe]);
      return;
    }
    const draft: WeekPlan = {
      id: input.id,
      weekStart: input.weekStart,
      shoppingDay: input.shoppingDay,
      batches: [
        ...keep.batches,
        ...chosen.map((recipe, n) => ({
          id: `open-${n}`,
          recipeId: recipe.id,
          scale: 0,
          cookDate: open[n]!.date,
        })),
      ],
      meals: [
        ...keep.meals,
        ...open.map(({ personId, date, slot }, n): Meal => ({
          personId,
          date,
          slot,
          kind: 'batch',
          batchId: `open-${n}`,
        })),
      ],
      guests: [],
    };
    const { plan, problems } = portioner.solve(draft, {
      keep,
      from: input.weekStart,
      timeLimits: input.timeLimits,
      cookDays: input.cookDays,
    });
    if (problems.some((problem) => problem.severity === 'error')) return;
    const errors = validateWeek(plan, people, recipes, ingredients, { ...input, from: input.weekStart });
    if (errors.every((problem) => problem.severity !== 'error')) weeks.push(plan);
  };
  go([]);
  return weeks;
}

// ---------------------------------------------------------------- what it costs, worked out again

const isLoose = ({ packs }: Ingredient) => packs.length === 0 || packs[0]!.label === 'lose';
const perGram = (quote: PriceQuote) => quote.priceCents / quote.packGrams / quote.packCount;
const middle = (values: number[]): number => {
  const sorted = values.sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
};

/** Food cost of a week for which nothing is at home and nothing spoils. */
function costOf(plan: WeekPlan, chain: string, input: OptimiseInput): number {
  const { recipes, ingredients, today, freezerGrams } = input;
  const { needs, later } = allocate(plan, [], recipes, ingredients, today, { open: [], freezerGrams });
  let till = 0;
  let kept = 0;
  const usualOf = (id: Id): number =>
    middle(
      input.chains.map((one) =>
        Math.min(
          ...input.quotes
            .filter((quote) => quote.ingredientId === id && quote.chain === one && quote.basis !== 'offer')
            .map(perGram),
        ),
      ),
    );
  // Frozen goods for the dinner on the next shopping day wait for that trip.
  const nextTrip = later.reduce((sum, need) => sum + need.grams * usualOf(need.ingredientId), 0);
  for (const { ingredientId: id, grams } of needs) {
    const food = ingredients.get(id)!;
    if (food.stockUp) continue;
    const quotes = input.quotes.filter((quote) => quote.ingredientId === id);
    const usual = usualOf(id);
    const amounts = [...recipes.values()].flatMap((recipe) => {
      if (recipe.retired) return [];
      const rows = recipe.items.filter((row) => row.ingredientId === id);
      return rows.length > 0 ? [rows.reduce((sum, row) => sum + row.grams, 0) / food.edibleShare] : [];
    });
    const sizes = food.packs.map((pack) => pack.grams).filter((size) => size > 0);
    const cap = Math.max(
      sizes.length > 0 ? Math.min(...sizes) : 0,
      4 * (amounts.length > 0 ? middle(amounts) : 0),
    );
    const here = quotes.filter((quote) => quote.chain === chain);
    let best: { cost: number; cents: number; value: number } | null = null;
    const consider = (cents: number, weight: number, cheapest: number) => {
      const value = Math.min(0.8 * usual, cheapest) * Math.min(cap, Math.max(0, weight - grams));
      if (
        !best ||
        cents - value < best.cost - 1e-6 ||
        (cents - value < best.cost + 1e-6 && cents < best.cents)
      )
        best = { cost: cents - value, cents, value };
    };
    if (isLoose(food)) {
      const piece = food.gramsPerPiece ?? 0;
      const weight = piece > 0 ? Math.ceil(grams / piece - 1e-6) * piece : Math.ceil(grams - 1e-6);
      for (const quote of here) consider(Math.round(perGram(quote) * weight), weight, perGram(quote));
    } else
      for (const a of here)
        for (const b of here) {
          const [inA, inB] = [a.packGrams * a.packCount, b.packGrams * b.packCount];
          for (let n = 0; n <= Math.ceil(grams / inA); n++) {
            const more = Math.max(0, Math.ceil((grams - n * inA) / inB - 1e-9));
            if (n + more === 0) continue;
            const paid = [...(n > 0 ? [perGram(a)] : []), ...(more > 0 ? [perGram(b)] : [])];
            consider(n * a.priceCents + more * b.priceCents, n * inA + more * inB, Math.min(...paid));
          }
        }
    const found = best as { cents: number; value: number } | null;
    if (!found) return Infinity;
    till += found.cents;
    kept += found.value;
  }
  return till - kept + nextTrip;
}

/** Calories that a day or the week misses with a mere warning count as on all other days. */
function missedIn(plan: WeekPlan, input: OptimiseInput): number {
  const options = { ...input, from: input.weekStart };
  return validateWeek(plan, input.people, input.recipes, input.ingredients, options)
    .filter(({ code }) => ['dayOver', 'dayUnder', 'weekOver', 'weekUnder'].includes(code))
    .reduce((sum, { actual, limit }) => sum + BROKEN + PER_MISSED.kcal * Math.abs(actual! - limit!), 0);
}

describe('the cheapest week of all', () => {
  /** By shop: what trying everything found, and what the comparison found. */
  const both = (seed: number, isPlain: boolean): { chain: string; least: number; found: number }[] => {
    const one = smallCase(seed, isPlain);
    if (!one) return [];
    const { input } = one;
    const world = openWorld(inOrder(input));
    const judge = createJudge(world);
    const least = new Map(input.chains.map((chain) => [chain, Infinity]));
    for (const plan of everyWeek(one))
      input.chains.forEach((chain, at) => {
        const score = isPlain
          ? Math.round(costOf(plan, chain, input) + tastes(world, plan))
          : (() => {
              const { isGood, priced } = judge.judgePlan(plan, [at]);
              return isGood ? priced.scoreCents : Infinity;
            })();
        least.set(chain, Math.min(least.get(chain)!, score + missedIn(plan, input)));
      });
    const { ranked } = compare(input).result;
    return input.chains.map((chain) => {
      const option = ranked.find((one) => one.chains.join() === chain);
      const found = option ? option.scoreCents + missedIn(option.plan, input) : Infinity;
      return { chain, least: least.get(chain)!, found };
    });
  };
  const check = (isPlain: boolean, from: number, count: number) => {
    let same = 0;
    let all = 0;
    for (let seed = from; seed < from + count; seed++)
      for (const { chain, least, found } of both(seed, isPlain)) {
        if (least === Infinity && found === Infinity) continue;
        const at = `seed ${seed}, ${chain}: ${found} for ${least}`;
        // Cents are rounded for each line here, and once there.
        expect(found, at).toBeGreaterThanOrEqual(least - 2);
        expect(found - least, at).toBeLessThanOrEqual(Math.max(2, 0.01 * Math.abs(least)));
        all++;
        if (found <= least + 2) same++;
      }
    expect(all).toBeGreaterThan(count);
    // 196 of 200 in all; in one group three are up to 0.4% dearer.
    expect(same / all).toBeGreaterThanOrEqual(0.85);
  };

  it.each(Array.from({ length: runs(5) }, (_, n) => 4001 + 10 * n))(
    'is found if nothing spoils and nothing is at home, from %i',
    { timeout: 300_000 },
    (from) => check(true, from, 10),
  );
  it.each(Array.from({ length: runs(5) }, (_, n) => 4101 + 10 * n))(
    'is found with food at home that spoils, and packs that do not last, from %i',
    { timeout: 300_000 },
    (from) => check(false, from, 10),
  );
});

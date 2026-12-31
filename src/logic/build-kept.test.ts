// privacy: sample-data
// Weeks that have begun, pinned dishes and a small freezer, tastes on the plate, and absurd numbers.
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import { addDays } from '../domain/dates.ts';
import type { Id, Meal, Person, Problem, Recipe, WeekInput, WeekPlan } from '../domain/types.ts';
import { buildWeek, search } from './build.ts';
import { fitFor, recipeLabels } from './fit.ts';
import { mealKey } from './nutrition.ts';
import { choosePacks, packsTotal } from './packs.ts';
import { WEEK_START, person, weekInput } from './test/inputs.ts';
import { runs } from './test/random-week.ts';
import { validateWeek } from './validate.ts';
import { withTastes } from './week/tastes.ts';

const real = { recipes, ingredients };
const day = (n: number) => addDays(WEEK_START, n);
const two = (more: Partial<Person> = {}, others: Partial<Person> = {}) => [
  person('person-a', 1750, more),
  person('person-b', 2650, others),
];
const check = (plan: WeekPlan, input: WeekInput) =>
  validateWeek(plan, input.people, input.recipes, input.ingredients, { ...input, from: input.today });
const codes = (problems: readonly Problem[]) => [...new Set(problems.map((problem) => problem.code))].sort();

function found(input: WeekInput): WeekPlan {
  const result = buildWeek(input);
  if (!('plan' in result)) throw new Error(JSON.stringify([result.impossible, result.problems]));
  expect(check(result.plan, input).filter((problem) => problem.severity === 'error')).toEqual([]);
  return result.plan;
}
function failed(input: WeekInput) {
  const result = buildWeek(input);
  if ('plan' in result) throw new Error('a week was found');
  return result;
}
/** The same week again on its day `n`: all before has been cooked and eaten, the rest is free. */
function midweek(input: WeekInput, plan: WeekPlan, n: number): WeekInput {
  const today = day(n);
  const batches = plan.batches.filter((batch) => batch.cookDate < today);
  return {
    ...input,
    seed: input.seed + 5000,
    today,
    shoppingDay: today,
    keep: {
      batches: batches.map((batch) => ({ ...batch, cooked: true })),
      meals: plan.meals.filter((meal) => meal.date < today),
    },
  };
}

describe('a usual breakfast with something on the plate', () => {
  const pairs = [...recipes.values()]
    .filter((recipe) => recipe.slots.includes('breakfast'))
    .flatMap((recipe) =>
      recipe.items
        .filter((row) => row.plate)
        .map((row): [dish: Id, garnish: Id] => [recipe.id, row.ingredientId]),
    )
    .filter(([dish, garnish]) => {
      const avoids: Person['avoids'] = [{ what: { ingredientId: garnish }, when: 'always' }];
      return fitFor(recipes.get(dish)!, { excludedLabels: [], excludedRecipes: [], avoids }, ingredients)
        .fits;
    });
  it('has such dishes', () => expect(pairs.length).toBeGreaterThan(5));
  it.each(pairs)('%s is served without %s to whoever avoids it', (recipeId, garnish) => {
    const one: Partial<Person> = {
      usual: { breakfast: { recipeId, servings: 0.9 } },
      avoids: [{ what: { ingredientId: garnish }, when: 'always' }],
    };
    const plan = found(weekInput(3, two(one), real));
    for (let n = 0; n < 7; n++) {
      const own = plan.meals.find(
        (meal) => meal.personId === 'person-a' && meal.date === day(n) && meal.slot === 'breakfast',
      )!;
      expect(plan.batches.find((batch) => batch.id === own.batchId)!.recipeId).toBe(recipeId);
      expect(own.without).toEqual([garnish]);
    }
  });
});

describe('a week that has begun', () => {
  it('is planned to its end after a new dislike of something already eaten', () => {
    let hits = 0;
    let count = 0;
    let tries = 0;
    for (let seed = 1; seed <= runs(50); seed++) {
      const input = weekInput(seed, two(), real);
      const plan = found(input);
      const later = midweek(input, plan, 1 + (seed % 5));
      const own = later.keep.meals.filter((meal) => meal.personId === 'person-a');
      const dish = plan.batches.find((batch) => batch.id === own[seed % own.length]!.batchId)!;
      const { items } = recipes.get(dish.recipeId)!;
      const { ingredientId } = items[seed % items.length]!;
      const people = two({ avoids: [{ what: { ingredientId }, when: 'always' }] });
      count++;
      const { result, solves } = search({ ...later, people });
      tries += solves;
      if (!('plan' in result)) continue;
      hits++;
      for (const meal of later.keep.meals) expect(result.plan.meals).toContainEqual(meal);
    }
    // Some foods, such as salt or onion, leave too few dishes.
    expect(hits / count).toBeGreaterThan(0.7);
    // The search itself knows that it is over, not only the last check.
    expect(tries / count).toBeLessThan(12);
  });
  /** From day `n` on, with breakfast eaten and marked as cooked, or not yet marked. */
  const afterBreakfast = (input: WeekInput, plan: WeekPlan, n: number, cooked: boolean): WeekInput => {
    const later = midweek(input, plan, n);
    const meals = plan.meals.filter((meal) => meal.date === day(n) && meal.slot === 'breakfast');
    const batches = plan.batches.filter((batch) => meals.some((meal) => meal.batchId === batch.id));
    const { keep } = later;
    return {
      ...later,
      keep: {
        batches: [...keep.batches, ...batches.map((batch) => ({ ...batch, ...(cooked && { cooked }) }))],
        meals: [...keep.meals, ...meals],
      },
    };
  };
  it(
    'goes on after a dislike of what was eaten today, but not of what is still to come',
    { timeout: 60_000 },
    () => {
      let hits = 0;
      let count = 0;
      for (let seed = 1; seed <= runs(50); seed++) {
        const input = weekInput(seed, two(), real);
        const plan = found(input);
        const n = 1 + (seed % 5);
        const own = plan.meals.find(
          (meal) => meal.personId === 'person-a' && meal.date === day(n) && meal.slot === 'breakfast',
        )!;
        const { items } = recipes.get(plan.batches.find((batch) => batch.id === own.batchId)!.recipeId)!;
        const inPot = items.find((row) => !row.plate);
        if (!inPot) continue;
        const people = two({
          avoids: [{ what: { ingredientId: inPot.ingredientId }, when: 'always' }],
        });
        count++;
        const eaten = { ...afterBreakfast(input, plan, n, true), people };
        const result = buildWeek(eaten);
        if ('plan' in result) {
          hits++;
          expect(check(result.plan, eaten).filter((problem) => problem.severity === 'error')).toEqual([]);
          expect(result.plan.meals).toContainEqual(own);
        }
        const { problems } = failed({ ...afterBreakfast(input, plan, n, false), people });
        expect(problems).toContainEqual(
          expect.objectContaining({ code: 'avoided', severity: 'error', date: day(n), slot: 'breakfast' }),
        );
      }
      expect(count).toBeGreaterThan(runs(50) / 2);
      expect(hits / count).toBeGreaterThan(0.7);
    },
  );
  describe('cooked is not eaten', () => {
    /** Everything of today is cooked, and nobody has said that it has been eaten. */
    const allCooked = (seed: number) => {
      const input = weekInput(seed, two(), real);
      const plan = found(input);
      const n = 1 + (seed % 5);
      const batches = plan.batches
        .filter((batch) => batch.cookDate <= day(n))
        .map((batch) => ({ ...batch, cooked: true }));
      const ids = new Set(batches.map((batch) => batch.id));
      const meals = plan.meals.filter((meal) => meal.date < day(n) || ids.has(meal.batchId!));
      const later: WeekInput = {
        ...input,
        id: plan.id,
        today: day(n),
        shoppingDay: day(n),
        keep: { batches, meals },
      };
      const tonight = plan.meals.find(
        (meal) => meal.personId === 'person-a' && meal.date === day(n) && meal.slot === 'dinner',
      )!;
      const recipe = recipes.get(plan.batches.find((batch) => batch.id === tonight.batchId)!.recipeId)!;
      return { later, tonight, recipe };
    };
    const built = (input: WeekInput) => {
      const result = buildWeek(input);
      const plan = 'plan' in result ? result.plan : result.closest;
      return { isFound: 'plan' in result, plan, problems: check(plan, input) };
    };
    const at = (plan: WeekPlan, one: Meal) => plan.meals.find((meal) => mealKey(meal) === mealKey(one));

    it('takes no meal of a later day as eaten, whoever says so', { timeout: 60_000 }, () => {
      let count = 0;
      for (let seed = 1; seed <= runs(50); seed++) {
        const { later } = allCooked(seed);
        const next = later.keep.meals.find((meal) => meal.personId === 'person-a' && meal.date > later.today);
        const pot = later.keep.batches.find((batch) => batch.id === next?.batchId);
        const [label] = pot ? recipeLabels(recipes.get(pot.recipeId)!, ingredients) : [];
        if (!next || !label) continue;
        count++;
        const people = two({ excludedLabels: [label] });
        const input = { ...later, people, eaten: [mealKey(next)] };
        const { plan, problems } = built(input);
        expect(at(plan, next)?.batchId, `seed ${seed}`).not.toBe(next.batchId);
        expect(problems.filter((one) => one.code === 'excluded' && one.date! > later.today)).toEqual([]);
        // The check does not believe it either.
        expect(check({ ...plan, batches: later.keep.batches, meals: [next] }, input)).toContainEqual(
          expect.objectContaining({ code: 'excluded', severity: 'error', date: next.date }),
        );
      }
      expect(count).toBeGreaterThan(0);
    });

    it('keeps a pot that is not cooked yet for whoever may still eat from it', () => {
      const dish = [...recipes.values()].find((recipe) =>
        recipeLabels(recipe, ingredients).includes('lactose'),
      )!;
      const [excludes, stays] = ['person-a', 'person-b'].map((personId): Meal => {
        return { personId, date: day(2), slot: 'dinner', kind: 'batch', batchId: 'shared', share: 0.5 };
      });
      const batches = [{ id: 'shared', recipeId: dish.id, cookDate: day(2), scale: 1 }];
      const input = weekInput(1, two({ excludedLabels: ['lactose'] }), {
        ...real,
        keep: { batches, meals: [excludes!, stays!] },
      });
      const { input: next, refused } = withTastes(input);
      expect(refused).toEqual([excludes]);
      expect(next.keep.meals).toEqual([stays]);
      expect(next.keep.batches).toEqual(batches);
    });

    it('cooks no usual breakfast that its person now excludes', { timeout: 60_000 }, () => {
      const usual = [...recipes.values()].find(
        (recipe) =>
          recipe.slots.includes('breakfast') && recipeLabels(recipe, ingredients).includes('lactose'),
      )!;
      const eats = { usual: { breakfast: { recipeId: usual.id, servings: 1 } } };
      let hits = 0;
      const count = runs(40);
      for (let seed = 1; seed <= count; seed++) {
        const input = weekInput(seed, two(eats), real);
        const plan = found(input);
        const later = midweek(input, plan, 1 + (seed % 4));
        const meals = plan.meals.filter(
          (meal) => meal.personId === 'person-a' && meal.slot === 'breakfast' && meal.date >= later.today,
        );
        const pots = plan.batches.filter((batch) => meals.some((meal) => meal.batchId === batch.id));
        expect(pots.length).toBeGreaterThan(0);
        const keep = {
          batches: [...later.keep.batches, ...pots],
          meals: [...later.keep.meals, ...meals],
        };
        const {
          plan: next,
          problems,
          isFound,
        } = built({
          ...later,
          keep,
          people: two({ ...eats, excludedLabels: ['lactose'] }),
        });
        if (isFound) hits++;
        expect(problems.filter((one) => one.code === 'excluded' && one.severity === 'error')).toEqual([]);
        for (const batch of next.batches.filter(({ cookDate }) => cookDate >= later.today))
          expect(
            next.meals.some((meal) => meal.batchId === batch.id),
            `seed ${seed}`,
          ).toBe(true);
      }
      expect(hits / count).toBeGreaterThan(0.8);
    });

    it("leaves a new dislike off tonight's plate", { timeout: 60_000 }, () => {
      let count = 0;
      for (let seed = 1; seed <= runs(50); seed++) {
        const { later, tonight, recipe } = allCooked(seed);
        const garnish = recipe.items.find(
          (row) =>
            row.plate && !recipe.items.some((one) => one.ingredientId === row.ingredientId && !one.plate),
        )?.ingredientId;
        if (!garnish) continue;
        count++;
        const people = two({ avoids: [{ what: { ingredientId: garnish }, when: 'always' }] });
        const { plan, problems } = built({ ...later, people });
        expect(at(plan, tonight), `seed ${seed}`).toEqual({ ...tonight, without: [garnish] });
        expect(problems.filter((one) => one.code === 'avoided' && one.severity === 'error')).toEqual([]);
        // Known to be eaten: a fact.
        expect(at(built({ ...later, people, eaten: [mealKey(tonight)] }).plan, tonight)).toEqual(tonight);
      }
      expect(count).toBeGreaterThan(0);
    });

    it('warns of a dislike in a pot that is ready, and finds the week', { timeout: 60_000 }, () => {
      let hits = 0;
      let count = 0;
      for (let seed = 1; seed <= runs(50); seed++) {
        const { later, tonight, recipe } = allCooked(seed);
        const { ingredientId } = recipe.items.find((row) => !row.plate)!;
        const people = two({ avoids: [{ what: { ingredientId }, when: 'always' }] });
        const { plan, problems, isFound } = built({ ...later, people });
        count++;
        if (isFound) hits++;
        expect(at(plan, tonight)!.batchId).toBe(tonight.batchId);
        expect(problems).toContainEqual(
          expect.objectContaining({
            code: 'avoided',
            severity: 'warning',
            date: tonight.date,
            slot: 'dinner',
          }),
        );
      }
      expect(hits / count).toBeGreaterThan(0.7);
    });

    it(
      'never serves an excluded label, ready or not, unless it is known to be eaten',
      { timeout: 60_000 },
      () => {
        let count = 0;
        for (let seed = 1; seed <= runs(50); seed++) {
          const { later, tonight, recipe } = allCooked(seed);
          const [label] = recipeLabels(recipe, ingredients);
          if (!label) continue;
          count++;
          const people = two({ excludedLabels: [label] });
          const { plan, problems } = built({ ...later, people });
          const bad = problems.filter((one) => one.code === 'excluded' && one.date! >= later.today);
          expect(bad, `seed ${seed}`).toEqual([]);
          expect(at(plan, tonight)?.batchId).not.toBe(tonight.batchId);
          // The other person keeps the pot.
          const other = later.keep.meals.filter((meal) => meal.personId === 'person-b');
          for (const meal of other) expect(at(plan, meal)).toEqual(meal);
          // Marked as eaten it is history.
          const known = built({ ...later, people, eaten: [mealKey(tonight)] });
          expect(at(known.plan, tonight)).toEqual(tonight);
          expect(known.problems).toContainEqual(
            expect.objectContaining({
              code: 'excluded',
              severity: 'warning',
              date: tonight.date,
              slot: 'dinner',
            }),
          );
        }
        expect(count).toBeGreaterThan(runs(50) / 4);
      },
    );
  });
  it('leaves a new dislike off the plate of kept leftovers', { timeout: 60_000 }, () => {
    let count = 0;
    for (let seed = 1; seed <= runs(150); seed++) {
      const input = weekInput(seed, two(), real);
      const plan = found(input);
      const later = midweek(input, plan, 1 + (seed % 5));
      const ids = new Set(later.keep.batches.map((batch) => batch.id));
      const meals = plan.meals.filter((meal) => meal.date < later.today || ids.has(meal.batchId!));
      const itemsOf = (batchId: Id) =>
        recipes.get(plan.batches.find((batch) => batch.id === batchId)!.recipeId)!.items;
      for (const own of meals.filter((meal) => meal.date >= later.today)) {
        const items = itemsOf(own.batchId!);
        const garnish = items.find((row) => row.plate)?.ingredientId;
        if (!garnish || items.some((row) => row.ingredientId === garnish && !row.plate)) continue;
        const avoids: Person['avoids'] = [{ what: { ingredientId: garnish }, when: 'always' }];
        const people = own.personId === 'person-a' ? two({ avoids }) : two({}, { avoids });
        if (
          !fitFor(
            recipes.get(plan.batches.find(({ id }) => id === own.batchId)!.recipeId)!,
            people.find(({ id }) => id === own.personId)!,
            ingredients,
          ).fits
        )
          continue;
        count++;
        const result = buildWeek({ ...later, people, keep: { ...later.keep, meals } });
        const next = 'plan' in result ? result.plan : result.closest;
        expect('plan' in result, `seed ${seed} ${garnish}`).toBe(true);
        expect(next.meals).toContainEqual({ ...own, without: [garnish] });
      }
    }
    expect(count).toBeGreaterThan(runs(150) / 15);
  });
  it('gives no short days because of leftovers', { timeout: 60_000 }, () => {
    let short = 0;
    for (let seed = 1; seed <= runs(150); seed++) {
      const input = weekInput(seed, two(), real);
      const later = midweek(input, found(input), 1 + (seed % 6));
      const problems = check(found(later), later).filter((problem) => (problem.date ?? '') >= later.today);
      if (problems.some(({ code }) => code === 'dayUnder' || code === 'proteinLow')) short++;
    }
    expect(short).toBe(0);
  });
});

describe('a pinned dinner and the freezer', () => {
  const needsRoom = [...recipes.values()].filter(
    (recipe) =>
      recipe.slots.includes('dinner') &&
      recipe.items.some((row) => ingredients.get(row.ingredientId)!.rawAnimal),
  );
  const pin = (recipe: Recipe, n: number, freezerGrams: number): WeekInput =>
    weekInput(n, two(), {
      ...real,
      freezerGrams,
      keep: {
        batches: [{ id: 'pinned', recipeId: recipe.id, scale: 0, cookDate: day(n) }],
        meals: ['person-a', 'person-b'].map((personId) => ({
          personId,
          date: day(n),
          slot: 'dinner',
          kind: 'batch',
          batchId: 'pinned',
        })),
      },
    });
  it.each([
    [1500, 1],
    [700, 0.85],
  ])('with %d g at least the part %d is found: the pot gets smaller', { timeout: 60_000 }, (grams, part) => {
    let hits = 0;
    for (const [at, recipe] of needsRoom.entries()) {
      const input = pin(recipe, 2 + (at % 5), grams);
      const result = buildWeek(input);
      if (!('plan' in result)) {
        expect(codes(result.impossible)).toContain('freezerFull');
        continue;
      }
      found(input);
      hits++;
      const own = result.plan.meals.filter(
        (meal) => meal.batchId === 'pinned' && meal.date === input.keep.meals[0]!.date,
      );
      expect(own).toHaveLength(2);
    }
    expect(hits / needsRoom.length).toBeGreaterThanOrEqual(part);
  });
});

describe('the true reason', () => {
  const isFrozen = (recipe: Recipe) =>
    recipe.items.some((row) => ingredients.get(row.ingredientId)!.aisle === 'frozen');
  const dinners = (keep: (recipe: Recipe) => boolean) =>
    new Map([...recipes].filter(([, recipe]) => !recipe.slots.includes('dinner') || keep(recipe)));
  it('is the freezer if more room would fill the meal, proven or not', () => {
    const input = weekInput(1, two(), { ...real, recipes: dinners(isFrozen), freezerGrams: 0 });
    const { impossible } = failed(input);
    const about = impossible.filter((problem) => problem.slot === 'dinner');
    expect(codes(about)).toEqual(['freezerFull']);
    expect(about[0]).toMatchObject({ severity: 'error', limit: 0 });
    found({ ...input, freezerGrams: 10_000 });
  });
  it('is the freezer in a proof as well', () => {
    const spoils = (recipe: Recipe) =>
      recipe.leftovers.days <= 2 &&
      recipe.items.some((row) => {
        const { rawAnimal, keepsDays } = ingredients.get(row.ingredientId)!;
        return rawAnimal && keepsDays.closed <= 2 && keepsDays.frozen !== undefined;
      });
    const input = weekInput(1, two(), { ...real, recipes: dinners(spoils), freezerGrams: 0 });
    const { impossible, proven } = failed(input);
    expect(proven).toBe(true);
    expect(codes(impossible)).toEqual(['freezerFull']);
    expect(impossible[0]).toMatchObject({ personId: 'person-a', slot: 'dinner', limit: 0 });
  });
  it('is the choice of dishes if more room would not help', () => {
    const input = weekInput(1, two(), {
      ...real,
      recipes: dinners(({ id }) => id === 'dal-adas'),
      freezerGrams: 0,
    });
    const { impossible } = failed(input);
    const about = impossible.filter((problem) => problem.slot === 'dinner');
    expect(about.length).toBeGreaterThan(0);
    expect(codes(about)).not.toContain('freezerFull');
  });
});

describe('absurd numbers', () => {
  it.each([-1, 0, 101, NaN])('%d guests are named at once', (servings) => {
    const guests = [{ date: day(2), slot: 'dinner' as const, batchId: '', servings }];
    const { impossible, proven } = failed(weekInput(1, two(), { ...real, guests }));
    expect(proven).toBe(true);
    expect(impossible).toEqual([
      { code: 'badInput', severity: 'error', date: day(2), slot: 'dinner', actual: servings },
    ]);
  });
  it.each([[[0.05]], [[0.2]], [[1]], [[2, 1, 0.05]]])(
    'packs of %o g for rice end the search in time',
    { timeout: 20_000 },
    (sizes) => {
      const food = ingredients.get('basmati-rice')!;
      const packs = sizes.map((grams) => ({ ...food.packs[0]!, grams }));
      const input = weekInput(3, two(), {
        ...real,
        ingredients: new Map(ingredients).set(food.id, { ...food, packs }),
      });
      found(input);
    },
  );
  it('many combinations of packs end, and the packs are enough', () => {
    const packs = choosePacks(
      9000,
      [7, 3, 1, 0.5, 0.05].map((grams) => ({ grams })),
    );
    expect(packsTotal(packs)).toBeCloseTo(9000);
  });
});

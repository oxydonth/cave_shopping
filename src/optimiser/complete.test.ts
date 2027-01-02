// privacy: sample-data
// Every use of a week is served from home, bought, or named: as food for later or as a problem. Checked by
// buying the basket and cooking the week day by day, in every shop, in two shops and without a trip.
import { describe, expect, it } from 'vitest';
import type { Batch, Id, OptimiseInput, ShopOption } from '../domain/types.ts';
import { buildWeek } from '../logic/build.ts';
import { runs } from '../logic/test/random-week.ts';
import { createJudge } from './exact.ts';
import { inOrder } from './in-order.ts';
import { TIERS } from './limits.ts';
import type { Priced } from './price.ts';
import { compare } from './shops.ts';
import { wrongBasket } from './test/checks.ts';
import { crowded, household, KINDS, type Kind } from './test/households.ts';
import { openWorld } from './world.ts';

interface Answer {
  at: string;
  priced: Priced;
  isGood: boolean;
  wrong: string[];
}
/** The same finished week in every shop, in the first two, and without any. */
function everywhere(given: OptimiseInput, seed: number): Answer[] {
  const input = inOrder(given);
  const world = openWorld(input);
  const built = buildWeek({ ...world.week, seed });
  if (!('plan' in built)) return [];
  const { plan } = built;
  const judge = createJudge(world);
  return [[], ...world.chains.map((_, at) => [at]), [0, 1]].map((shops) => {
    const { priced, isGood } = judge.judgePlan(plan, shops);
    const option: ShopOption = {
      ...priced,
      plan,
      chains: shops.map((shop) => world.chains[shop]!),
      coverage: null,
      meals: [],
    };
    const wrong = isGood ? wrongBasket(input, option, priced.problems) : [];
    return { at: `seed ${seed}, shops ${shops.join(' and ') || 'none'}`, priced, isGood, wrong };
  });
}
const wrongIn = (answers: readonly Answer[]): string[] =>
  answers.flatMap(({ at, wrong }) => wrong.map((text) => `${at}: ${text}`));

describe('food that the kitchen no longer has once the trip is made', () => {
  // A food, seed and kind of a household, seed of the week, the shops, and the room in the freezer if
  // there is much more at home.
  const CASES: [Id, number, Kind, number, string, number?][] = [
    ['quark-low-fat', 70002, 'out', 0, '0'],
    ['quark-low-fat', 80029, 'full', 1, '1', 1000],
    ['tomato', 80138, 'kept', 0, '0'],
    ['bell-pepper', 72121, 'out', 0, '2', 600],
    ['mixed-rye-bread', 76104, 'closed', 1, '0'],
    ['mixed-rye-bread', 76104, 'closed', 1, '0 and 1'],
    ['wholemeal-bread', 82059, 'begun', 0, '0 and 1', 1000],
    ['bacon', 84068, 'begun', 2, '1'],
    ['bacon', 84068, 'begun', 2, '0 and 1'],
  ];
  it.each(CASES)('is bought: %s (%s, %s, week %s, shops %s)', (id, seed, kind, week, shops, room) => {
    const given = household(seed, kind)!;
    const answers = everywhere(room === undefined ? given : crowded(given, seed, room), seed + week * 13);
    expect(wrongIn(answers)).toEqual([]);
    const { priced, isGood } = answers.find(({ at }) => at.endsWith(`shops ${shops}`))!;
    expect(isGood).toBe(true);
    expect(priced.lines.map((line) => line.ingredientId)).toContain(id);
  });

  it.each([
    ['flatbread', 72053, 'full', 3, '1', 1000],
    ['spinach', 78074, 'one', 1, '0 and 1', undefined],
  ] as const)('is not put off in silence if the freezer is full: %s', (id, seed, kind, week, shops, room) => {
    const given = household(seed, kind)!;
    const answers = everywhere(room === undefined ? given : crowded(given, seed, room), seed + week * 13);
    expect(wrongIn(answers)).toEqual([]);
    const { priced, isGood } = answers.find(({ at }) => at.endsWith(`shops ${shops}`))!;
    expect(isGood).toBe(false);
    expect(priced.problems).toContainEqual(
      expect.objectContaining({ code: 'freezerFull', severity: 'error', ingredientId: id }),
    );
  });

  it.each([
    [70353, 0, 1000],
    [84376, 0, undefined],
  ])('is not a speciality item that a new dish takes from a kept one: %s', (seed, week, room) => {
    const given = household(seed, 'kept')!;
    const answers = everywhere(room === undefined ? given : crowded(given, seed, room), seed + week * 13);
    expect(wrongIn(answers)).toEqual([]);
    expect(answers.length).toBeGreaterThan(2);
    for (const { priced, isGood } of answers) {
      expect(isGood).toBe(false);
      expect(priced.problems).toContainEqual(
        expect.objectContaining({ code: 'notSold', severity: 'error', ingredientId: 'saffron' }),
      );
    }
  });

  it('makes a week impossible if nobody sells it, however little is missing', () => {
    const answers = everywhere(household(80000, 'begun')!, 80026);
    expect(answers.length).toBeGreaterThan(2);
    for (const { priced, isGood } of answers) {
      expect(isGood).toBe(false);
      expect(priced.problems).toContainEqual(
        expect.objectContaining({ code: 'notSold', severity: 'error', ingredientId: 'saffron' }),
      );
    }
  });
});

describe('a kept dish before the trip that lacks something', () => {
  it('is cooked anyway, and the answer says what is missing', () => {
    let count = 0;
    for (let seed = 88008; count < 2 && seed < 88208; seed += 10) {
      const input = household(seed, 'closed');
      const plan = input && compare(input, { tier: TIERS.small }).result.best?.plan;
      if (!plan) continue;
      const early = plan.batches.filter((batch) => batch.cookDate < input.tripDay!);
      const foodsOf = (batch: Batch): Id[] =>
        input.recipes.get(batch.recipeId)!.items.map((row) => row.ingredientId);
      const [pot, ...others] = early;
      const lacking =
        pot &&
        foodsOf(pot).find((id) => {
          const { rawAnimal, stockUp } = input.ingredients.get(id)!;
          return !rawAnimal && !stockUp && !others.some((other) => foodsOf(other).includes(id));
        });
      if (!pot || !lacking) continue;
      const kept: OptimiseInput = {
        ...input,
        stock: input.stock.filter((item) => item.ingredientId !== lacking),
        keep: {
          batches: [...input.keep.batches, pot],
          meals: [...input.keep.meals, ...plan.meals.filter((meal) => meal.batchId === pot.id)],
        },
      };
      const { best, problems } = compare(kept, { tier: TIERS.small }).result;
      if (!best) continue;
      count++;
      expect(problems, `seed ${seed}`).toContainEqual(
        expect.objectContaining({
          code: 'shopsClosed',
          severity: 'warning',
          batchId: pot.id,
          ingredientId: lacking,
          date: pot.cookDate,
        }),
      );
      expect(wrongBasket(kept, best, problems), `seed ${seed}`).toEqual([]);
      expect(wrongBasket(kept, best)).not.toEqual([]);
    }
    expect(count).toBe(2);
  }, 300_000);
});

describe('every use of a week', () => {
  it.each(KINDS)('is served, bought or named: %s', { timeout: 300_000 }, (kind) => {
    let good = 0;
    for (let n = 0; n < runs(40); n++) {
      const seed = 87001 + n * 10 + KINDS.indexOf(kind);
      const given = household(seed, kind);
      if (!given) continue;
      // Every second one has much at home that is good for a few days only.
      const input = n % 2 === 0 ? given : crowded(given, seed, [300, 600, 1000][n % 3]!);
      for (const week of [0, 13]) {
        const answers = everywhere(input, seed + week);
        expect(wrongIn(answers), `${kind}, household ${seed}`).toEqual([]);
        good += answers.filter(({ isGood }) => isGood).length;
      }
    }
    expect(good).toBeGreaterThan(runs(40));
  });
});

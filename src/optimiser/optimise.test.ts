// privacy: sample-data
// Whole comparisons on invented weeks: no rule is ever broken for a cheaper price, and the money is right.
import { describe, expect, it } from 'vitest';
import type { OptimiseInput, ShopOption } from '../domain/types.ts';
import { randomInput, type Setting as Household } from '../logic/test/households.ts';
import { runs } from '../logic/test/random-week.ts';
import { validateWeek } from '../logic/validate.ts';
import { TIERS } from './limits.ts';
import { compare, mostEvaluations } from './shops.ts';
import { tripOf, wrongBasket, wrongLater, wrongMoney, wrongRules, wrongUses } from './test/checks.ts';
import { invented, type Setting } from './test/data.ts';
import { crowded, household, KINDS } from './test/households.ts';

/** An invented household with meals out, guests, limits and avoided food, and invented shops. */
function week(seed: number, household: Household = {}, setting: Setting = {}): OptimiseInput {
  const { people, timeLimits, guests, keep, cookDays, freezerGrams } = randomInput(seed, household);
  const more = { people, timeLimits, guests, keep, cookDays, freezerGrams, ...setting.more };
  return invented(seed, { ...setting, more }).input;
}
const all = (input: OptimiseInput): { options: ShopOption[]; found: ReturnType<typeof compare> } => {
  const found = compare(input, { tier: TIERS.small });
  return {
    found,
    options: [...found.result.ranked, ...(found.result.pair ? [found.result.pair.option] : [])],
  };
};

const HOUSEHOLDS: [string, Household, Setting][] = [
  ['nobody avoids anything', {}, {}],
  ['each avoids five foods, no freezer', { avoided: 5, freezerGrams: 0 }, {}],
  ['a full freezer, little at home', { avoided: 2, freezerGrams: 3000 }, { home: 0.05 }],
  ['a small freezer, much at home', { freezerGrams: 1000 }, { home: 0.7 }],
  ['one without lactose', { labels: [['lactose'], []], freezerGrams: 1000 }, { shops: 2 }],
  ['short evenings', { weekdayMinutes: 35, avoided: 3 }, { speciality: 0.3 }],
];

describe('every week that comes back', () => {
  it.each(HOUSEHOLDS)(
    'keeps every rule, and its basket lasts: %s',
    { timeout: 300_000 },
    (_, household, setting) => {
      let count = 0;
      for (let n = 0; n < runs(15); n++) {
        const seed = 3001 + n;
        const input = week(seed, household, setting);
        const { options, found } = all(input);
        expect(found.evaluations).toBeLessThanOrEqual(mostEvaluations(TIERS.small, input.chains.length));
        for (const option of options) {
          count++;
          const at = `seed ${seed}, ${option.chains.join(' and ')}`;
          expect(wrongRules(input, option), at).toEqual([]);
          expect(wrongMoney(input, option), at).toEqual([]);
          expect(wrongBasket(input, option), at).toEqual([]);
        }
      }
      expect(count).toBeGreaterThan(runs(15));
    },
  );

  it.each(KINDS)('keeps every rule, and its basket lasts: %s', { timeout: 300_000 }, (kind) => {
    let count = 0;
    // Some of these households have no week at all: a small run goes on until it has seen one.
    for (let n = 0; n < runs(10) || (count === 0 && n < 10); n++) {
      const seed = 88001 + n * 10 + KINDS.indexOf(kind);
      const given = household(seed, kind);
      if (!given) continue;
      const input = n % 2 === 0 ? given : crowded(given, seed, 1000);
      const { options, found } = all(input);
      const { best, problems } = found.result;
      for (const option of options) {
        count++;
        const at = `seed ${seed}, ${option.chains.join(' and ') || 'at home'}`;
        expect(wrongRules(input, option), at).toEqual([]);
        expect(wrongMoney(input, option), at).toEqual([]);
        expect(wrongLater(input, option), at).toEqual([]);
        expect(wrongUses(input, option), at).toEqual([]);
        // What a kept dish lacks before the trip is only named for the week that is recommended.
        if (option === best || input.tripDay === input.today)
          expect(wrongBasket(input, option, problems), at).toEqual([]);
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});

describe('a day with a meal out or a skipped one', () => {
  const CALORIES = ['dayOver', 'dayUnder', 'weekOver', 'weekUnder'];
  const missed = (input: OptimiseInput, { plan }: ShopOption): number =>
    validateWeek(
      { ...plan, shoppingDay: tripOf(input) },
      input.people,
      input.recipes,
      input.ingredients,
      input,
    )
      .filter((problem) => CALORIES.includes(problem.code))
      .reduce((sum, { actual = 0, limit = 0 }) => sum + Math.abs(actual - limit), 0);

  // The cheapest dishes alone missed 557, 1255 and 388 kcal in these weeks; the validator only warns.
  it.each([
    [52269, 'allergy', 0],
    [57285, 'out', 332],
    [53200, 'freezer', 81],
  ] as const)('counts like all others: %s', { timeout: 120_000 }, (seed, kind, most) => {
    const input = household(seed, kind)!;
    const { best } = compare(input).result;
    expect(missed(input, best!)).toBeLessThanOrEqual(most);
  });

  it('keeps the guests of a meal at which nobody of the household eats, and says so', () => {
    const input = household(50232, 'out')!;
    const { plan } = compare(input, { tier: TIERS.small }).result.best!;
    const isThere = (date: string, slot: string) =>
      plan.meals.some((meal) => meal.kind === 'batch' && meal.date === date && meal.slot === slot);
    const alone = input.guests.filter(({ date, slot }) => !isThere(date, slot));
    expect(alone).toHaveLength(1);
    const { date, slot, servings } = alone[0]!;
    expect(plan.guests).toContainEqual({ date, slot, servings, batchId: '' });
    const problems = validateWeek(plan, input.people, input.recipes, input.ingredients, input);
    expect(problems).toContainEqual({ code: 'guestsAlone', severity: 'warning', date, slot });
  });
});

describe('weeks that the quick amounts like but the freezer does not hold', () => {
  it('give way to weeks without the dish that is to blame', { timeout: 120_000 }, () => {
    const given = household(95339, 'out')!;
    const stockUpTrip = [...given.ingredients.values()].filter((food) => food.stockUp).map((food) => food.id);
    const [chain] = given.chains;
    const { ranked } = compare({ ...given, chains: [chain!], stockUpTrip }).result;
    const option = ranked.find((one) => one.chains.length > 0)!;
    // All of the best weeks had the same dish with mince to freeze, and no room for it. Refused one after
    // the other, they left only the week that `buildWeek` made, for 16439 cents.
    expect(option.scoreCents).toBeLessThan(13_000);
  });
});

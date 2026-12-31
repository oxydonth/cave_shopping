// privacy: sample-data
import { describe, expect, it } from 'vitest';
import type { Id, Person, Problem, Recipe, Slot, WeekPlan } from '../domain/types.ts';
import { SLOTS } from './limits.ts';
import {
  FOODS,
  batch,
  day,
  dish,
  guests,
  meal,
  person,
  recipeMap,
  stockItem,
  week,
  type Row,
} from './test/mini.ts';
import { validateWeek, type ValidateOptions } from './validate.ts';

const DAYS = [0, 1, 2, 3, 4, 5, 6];
/** 2100 kcal: 600, 500, 800 and 200. */
const eater = (more: Partial<Person> = {}) =>
  person('person-a', {
    dailyKcal: 2100,
    proteinMinG: 40,
    slotShares: { breakfast: 600, lunch: 500, dinner: 800, snack: 200 },
    ...more,
  });
const oats = (kcal: number): Row => ['oats', (2 * kcal * 100) / 370];
const rice = (kcal: number): Row => ['rice', (2 * kcal * 100) / 350];
/** Breakfast, lunch and snack change after the fourth day, dinner every day. */
const dishOf = (slot: Slot, n: number) => `${slot}-${slot === 'dinner' ? n : n < 4 ? 'a' : 'b'}`;

/** A valid week: one serving of everything, 54.1 g of protein a day (21.1 + 10 + 16 + 7). */
interface Valid {
  plan: WeekPlan;
  people: Person[];
  recipes: Map<Id, Recipe>;
  opts: ValidateOptions;
}
function valid(): Valid {
  const kcal = { breakfast: 600, lunch: 500, dinner: 800, snack: 200 };
  const recipes = new Map<Id, Recipe>();
  for (const slot of SLOTS)
    for (const n of DAYS) {
      const row = slot === 'breakfast' || slot === 'snack' ? oats(kcal[slot]) : rice(kcal[slot]);
      recipes.set(dishOf(slot, n), dish(dishOf(slot, n), [slot], [row]));
    }
  const all = SLOTS.flatMap((slot) => DAYS.map((n) => ({ slot, n, id: `${slot}${n}` })));
  const plan = week(
    all.map(({ slot, n, id }) => batch(id, dishOf(slot, n), 0.5, n)),
    all.map(({ slot, n, id }) => meal('person-a', n, slot, id, 1)),
  );
  return { plan, people: [eater()], recipes, opts: {} };
}
const batchOf = (one: Valid, id: Id) => one.plan.batches.find((batch) => batch.id === id)!;
const mealOf = (one: Valid, id: Id) => one.plan.meals.find((meal) => meal.batchId === id)!;
const eat = (one: Valid, id: Id, servings: number) => (batchOf(one, id).scale = servings / 2);
const check = ({ plan, people, recipes, opts }: Valid) => validateWeek(plan, people, recipes, FOODS, opts);
const summary = (problems: Problem[]) => [
  ...new Set(problems.map(({ code, severity }) => `${code} ${severity}`)),
];
/** Adds a little of another food to a dinner. */
const addTo = (one: Valid, n: number, row: Row) => {
  const id = dishOf('dinner', n);
  one.recipes.set(id, dish(id, ['dinner'], [rice(790), row]));
};

describe('a valid week', () => {
  it('has no problem, broken once it has exactly that one', () => {
    expect(check(valid())).toEqual([]);
  });

  const cases: [expected: string, how: string, damage: (one: Valid) => void][] = [
    [
      'dayOver error',
      '2180 kcal, the next day 2050',
      (one) => (eat(one, 'dinner0', 1.1), eat(one, 'dinner1', 0.9375)),
    ],
    [
      'dayUnder error',
      '2020 kcal, the next day 2150',
      (one) => (eat(one, 'dinner0', 0.9), eat(one, 'dinner1', 1.0625)),
    ],
    [
      'weekOver error',
      '25 kcal more every day',
      (one) => DAYS.forEach((n) => eat(one, `dinner${n}`, 1.03125)),
    ],
    [
      'weekUnder error',
      '25 kcal less every day',
      (one) => DAYS.forEach((n) => eat(one, `dinner${n}`, 0.96875)),
    ],
    ['proteinLow error', '55 g are not reached', (one) => (one.people = [eater({ proteinMinG: 55 })])],
    [
      'portionSmall error',
      '0.4 servings of breakfast',
      (one) => {
        eat(one, 'breakfast0', 0.4);
        eat(one, 'lunch0', 1.3);
        eat(one, 'dinner0', 1.1875);
      },
    ],
    [
      'portionLarge error',
      '2.1 servings of a snack',
      (one) => (eat(one, 'snack0', 2.1), eat(one, 'breakfast0', 0.56)),
    ],
    [
      'portionLarge error',
      'a plate of 857 g',
      (one) => {
        // 1000 kcal of rice are 286 g, cooked 857; breakfast gives up 240.
        eat(one, 'dinner0', 1.25);
        eat(one, 'breakfast0', 0.6);
      },
    ],
    [
      'sharesWrong error',
      'a tenth is given to nobody',
      (one) => {
        batchOf(one, 'dinner0').scale = 0.5 / 0.9;
        mealOf(one, 'dinner0').share = 0.9;
      },
    ],
    [
      'sharesWrong error',
      'guests, but nothing for them',
      (one) => one.plan.guests.push(guests(0, 'dinner', 'dinner0', 1)),
    ],
    [
      'missingMeal error',
      'an open snack',
      (one) => {
        one.plan.meals = one.plan.meals.filter((meal) => meal.batchId !== 'snack0');
        one.plan.batches = one.plan.batches.filter((batch) => batch.id !== 'snack0');
        eat(one, 'breakfast0', 1.4);
      },
    ],
    ['unknownId error', 'an unknown dish', (one) => one.plan.batches.push(batch('extra', 'gone', 1, 0))],
    [
      'unknownId error',
      'an unknown person',
      (one) => one.plan.meals.push(meal('nobody', 0, 'dinner', 'dinner0', 0)),
    ],
    ['excluded error', 'a label', (one) => (one.people = [eater({ excludedLabels: ['gluten'] })])],
    ['excluded error', 'a dish', (one) => (one.people = [eater({ excludedRecipes: ['dinner-3'] })])],
    [
      'avoided error',
      'a food in the pot',
      (one) => {
        one.people = [eater({ avoids: [{ what: { ingredientId: 'rice' }, when: 'always' }] })];
      },
    ],
    [
      'avoided error',
      'a food on the plate',
      (one) => {
        addTo(one, 0, ['radish', 20, 'rp']);
        one.people = [eater({ avoids: [{ what: { ingredientId: 'radish' }, when: 'raw' }] })];
      },
    ],
    ['tooOld error', 'cooked the day before', (one) => (batchOf(one, 'dinner4').cookDate = day(3))],
    ['beforeCooking error', 'cooked the day after', (one) => (batchOf(one, 'dinner4').cookDate = day(5))],
    [
      'repeated error',
      'the same breakfast on five days',
      (one) => (batchOf(one, 'breakfast4').recipeId = 'breakfast-a'),
    ],
    ['repeated error', 'the same dinner twice', (one) => (batchOf(one, 'dinner4').recipeId = 'dinner-0')],
    ['notFresh error', 'raw fish on Friday', (one) => addTo(one, 5, ['fish', 20])],
    ['notFresh error', 'raw fish on the plate', (one) => addTo(one, 5, ['fish', 20, 'rp'])],
    ['buyOnDay warning', 'chives on Friday', (one) => addTo(one, 5, ['chives', 20, 'rp'])],
    [
      'freezerFull error',
      'mince on Friday, no freezer',
      (one) => {
        addTo(one, 5, ['mince', 20]);
        one.opts = { freezerGrams: 0 };
      },
    ],
    ['overTime error', '20 minutes on a Sunday', (one) => (one.opts = { timeLimits: { 7: 15 } })],
    ['cookDaysOver warning', '7 days instead of 5', (one) => (one.opts = { cookDays: 5 })],
    [
      'guestsAlone warning',
      'guests where nobody eats at home',
      (one) => {
        Object.assign(mealOf(one, 'snack0'), { kind: 'eatenOut', kcalAssumed: 200, batchId: undefined });
        one.plan.batches = one.plan.batches.filter((batch) => batch.id !== 'snack0');
        one.plan.guests.push(guests(0, 'snack', 'dinner0', 1));
        batchOf(one, 'dinner0').scale = 1;
        mealOf(one, 'dinner0').share = 0.5;
      },
    ],
    ['badInput error', 'a buffer above half', (one) => (one.people = [eater({ bufferKcal: 1050 })])],
    ['badInput error', 'a scale of 0', (one) => one.plan.batches.push(batch('extra', 'dinner-0', 0, 0))],
    [
      'targetLow warning',
      '1155 kcal',
      (one) => {
        one.people = [eater({ dailyKcal: 1155, proteinMinG: 20 })];
        for (const batch of one.plan.batches) batch.scale *= 0.55;
      },
    ],
  ];
  it.each(cases)('%s: %s', (expected, _, damage) => {
    const one = valid();
    damage(one);
    expect(summary(check(one))).toEqual([expected]);
  });
});

describe('numbers in the messages', () => {
  it('tell what is and what may be', () => {
    const one = valid();
    eat(one, 'dinner0', 1.1);
    eat(one, 'dinner1', 0.9375);
    const [over] = check(one);
    expect(over).toMatchObject({ code: 'dayOver', personId: 'person-a', date: day(0) });
    expect(over!.actual).toBeCloseTo(2180, 6);
    expect(over!.limit).toBeCloseTo(2163, 6);
  });
  it('accept a day and a week exactly at the limit', () => {
    const one = valid();
    // 63 kcal are 3% of a day, 21 kcal every day 1% of the week.
    eat(one, 'dinner0', 863 / 800);
    eat(one, 'dinner1', 737 / 800);
    expect(check(one)).toEqual([]);
    for (const n of DAYS) eat(one, `dinner${n}`, 821 / 800);
    expect(check(one)).toEqual([]);
  });
  it('count the buffer as not planned', () => {
    const one = valid();
    one.people = [eater({ dailyKcal: 2250, bufferKcal: 150 })];
    expect(check(one)).toEqual([]);
  });
});

describe('meals out are facts', () => {
  const out = (kcalAssumed?: number) => {
    const one = valid();
    Object.assign(mealOf(one, 'dinner0'), { kind: 'eatenOut', batchId: undefined });
    if (kcalAssumed !== undefined)
      one.plan.meals.find((meal) => meal.kind === 'eatenOut')!.kcalAssumed = kcalAssumed;
    one.plan.batches = one.plan.batches.filter((batch) => batch.id !== 'dinner0');
    return one;
  };
  it('without an estimate they count as usual', () => expect(check(out())).toEqual([]));
  it('a huge one is a warning, once the rest is as small as possible', () => {
    // 900 + 1300: smaller portions would do, 900 + 300 + 250 + 80 = 1530. With 1700 they are 2330.
    expect(summary(check(out(900)))).toEqual(['dayOver error']);
    const one = out(1700);
    eat(one, 'breakfast0', 0.5);
    eat(one, 'lunch0', 0.5);
    eat(one, 'snack0', 0.4);
    // 230 kcal too many are 1.6% of the week, which the other days need not make up for.
    expect(summary(check(one)).sort()).toEqual(['dayOver warning', 'weekOver warning']);
  });
});

describe('repetition', () => {
  const porridge = dish('porridge', ['breakfast'], [oats(400)]);
  const recipes = recipeMap(porridge, { ...porridge, id: 'porridge-own', rootId: 'porridge' });
  const eats = (days: number[], persons: Person[], shares = [1]) => {
    const plan = week(
      days.map((n) => batch(`b${n}`, 'porridge', shares.length === 1 ? 0.5 : 1.25, n)),
      days.flatMap((n) => persons.map((one, at) => meal(one.id, n, 'breakfast', `b${n}`, shares[at]!))),
    );
    return validateWeek(plan, persons, recipes, FOODS).filter((problem) => problem.code === 'repeated');
  };
  const usual: Partial<Person> = { usual: { breakfast: { recipeId: 'porridge', servings: 1 } } };

  it('four days are fine, five are not, a usual breakfast may be on seven', () => {
    expect(eats([0, 1, 2, 3], [eater()])).toEqual([]);
    expect(eats([0, 1, 2, 3, 4], [eater()])).toMatchObject([{ personId: 'person-a', actual: 5, limit: 4 }]);
    expect(eats(DAYS, [eater(usual)])).toEqual([]);
  });
  it('is judged for each person', () => {
    const both = [eater(usual), { ...eater(), id: 'person-b' }];
    expect(eats([0, 1, 2, 3, 4], both, [0.4, 0.6])).toMatchObject([{ personId: 'person-b', actual: 5 }]);
  });
  it('people who eat the same on a day share the pot', () => {
    const people = [eater(), { ...eater(), id: 'person-b' }];
    const plan = week(
      [batch('x', 'porridge', 0.5, 0), batch('y', 'porridge-own', 0.5, 0)],
      [meal('person-a', 0, 'breakfast', 'x', 1), meal('person-b', 0, 'breakfast', 'y', 1)],
    );
    const found = validateWeek(plan, people, recipes, FOODS).filter((problem) => problem.code === 'repeated');
    expect(found).toMatchObject([{ actual: 2, limit: 1, batchId: 'y' }]);
  });
  it('one pot serves a person three times at most, and once a day', () => {
    const pot = recipeMap(dish('pot', ['dinner'], [rice(500)], { leftovers: { days: 4, freezable: false } }));
    const found = (meals: [number, Slot][]) =>
      validateWeek(
        week(
          [batch('x', 'pot', 2, 0)],
          meals.map(([n, slot]) => meal('person-a', n, slot, 'x', 0.25)),
        ),
        [eater()],
        pot,
        FOODS,
      ).filter((problem) => problem.code === 'repeated');
    expect(
      found([
        [0, 'dinner'],
        [1, 'lunch'],
        [2, 'lunch'],
      ]),
    ).toEqual([]);
    expect(
      found([
        [0, 'dinner'],
        [1, 'lunch'],
        [2, 'lunch'],
        [3, 'lunch'],
      ]),
    ).toMatchObject([{ actual: 4, limit: 3 }]);
    expect(
      found([
        [0, 'lunch'],
        [0, 'dinner'],
      ]),
    ).toMatchObject([{ date: day(0), limit: 1 }]);
  });
});

describe('freshness and freezer', () => {
  const found = (change: (one: Valid) => void, opts: ValidateOptions = {}) => {
    const one = valid();
    change(one);
    one.opts = opts;
    return check(one);
  };
  const mince = (n: number) => (one: Valid) => addTo(one, n, ['mince', 20]);

  it('mince: Sunday fresh, Friday frozen or refused, the last dinner bought that day', () => {
    expect(found(mince(0), { freezerGrams: 0 })).toEqual([]);
    expect(found(mince(5), { freezerGrams: 1000 })).toEqual([]);
    expect(found(mince(5), { freezerGrams: 0 })).toMatchObject([{ code: 'freezerFull', batchId: 'dinner5' }]);
    expect(found(mince(6), { freezerGrams: 0 })).toEqual([]);
  });
  it('fish that is never frozen: only the day after the trip, or for the last dinner', () => {
    const fish = (n: number) => (one: Valid) => addTo(one, n, ['fish', 20]);
    expect(found(fish(0))).toEqual([]);
    expect(found(fish(1))).toMatchObject([{ code: 'notFresh', ingredientId: 'fish', batchId: 'dinner1' }]);
    expect(found(fish(6))).toEqual([]);
  });
  it('counts from the real trip', () => {
    // The shop is closed on Saturday: bought on Friday, Sunday is the second day.
    expect(summary(found(mince(0), { freezerGrams: 0, tripDay: day(-2) }))).toEqual(['freezerFull error']);
  });
  it('sees what is at home', () => {
    const stock = [stockItem('s', 'fish', 100, 3)];
    expect(found((one) => addTo(one, 2, ['fish', 20]), { stock })).toEqual([]);
  });
  it('peas by the pack: 750 g take 1125', () => {
    const peas = (one: Valid) => addTo(one, 2, ['peas', 20]);
    expect(found(peas, { freezerGrams: 1125 })).toEqual([]);
    expect(found(peas, { freezerGrams: 1124 })).toMatchObject([{ code: 'freezerFull', limit: 1124 }]);
    expect(found(peas, { freezerGrams: 1124 })[0]!.actual).toBeCloseTo(1125, 6);
  });
  it('a dish made mostly of what must be bought on the day is refused', () => {
    const one = valid();
    // 2 x 400 kcal of avocado, raw on the plate, half of the dish and a little more.
    one.recipes.set('dinner-5', dish('dinner-5', ['dinner'], [rice(390), ['avocado', 525, 'rp']]));
    eat(one, 'dinner5', 1);
    expect(check(one).some((problem) => problem.code === 'notFresh')).toBe(true);
  });
  it('the usual breakfast is only warned about, and names the person', () => {
    const one = valid();
    one.recipes.set('breakfast-a', dish('breakfast-a', ['breakfast'], [oats(500), ['bread', 80]]));
    for (const n of DAYS) batchOf(one, `breakfast${n}`).recipeId = 'breakfast-a';
    one.people = [eater({ usual: { breakfast: { recipeId: 'breakfast-a', servings: 1 } } })];
    one.opts = { freezerGrams: 0 };
    const problems = check(one);
    // Bread keeps until Thursday: Friday and Saturday are left. 40 g are 100 kcal.
    expect(problems.map(({ code, date }) => [code, date])).toEqual([
      ['buyOnDay', day(5)],
      ['buyOnDay', day(6)],
    ]);
    expect(problems[0]).toMatchObject({ severity: 'warning', personId: 'person-a', slot: 'breakfast' });
    expect(problems[0]!.actual).toBeCloseTo(100, 6);
  });
});

describe('what was fixed before', () => {
  it('is a warning, but never for excluded food', () => {
    const one = valid();
    batchOf(one, 'dinner1').cookDate = day(0);
    eat(one, 'dinner0', 0.4);
    const keep = { batches: one.plan.batches, meals: one.plan.meals };
    one.opts = { keep };
    expect(check(one).every((problem) => problem.severity === 'warning')).toBe(true);
    expect(summary(check(one))).toEqual(expect.arrayContaining(['tooOld warning', 'portionSmall warning']));
    one.people = [eater({ excludedLabels: ['gluten'] })];
    expect(summary(check(one))).toContain('excluded error');
  });
});

it('has nothing to say about nobody, and only open meals about an empty week', () => {
  expect(validateWeek(week([], []), [], recipeMap(), FOODS)).toEqual([]);
  const open = validateWeek(week([], []), [eater()], recipeMap(), FOODS);
  expect(open).toHaveLength(28);
  expect(summary(open)).toEqual(['missingMeal error']);
});

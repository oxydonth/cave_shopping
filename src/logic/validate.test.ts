// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { mealKey } from './nutrition.ts';
import { addDays } from '../domain/dates.ts';
import type { Id, Ingredient, Person, Problem, Recipe, Slot, WeekPlan } from '../domain/types.ts';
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

/** On the day of the trip, or on the day of a later change. */
const withToday = (plan: WeekPlan, opts: Partial<ValidateOptions>): ValidateOptions => {
  const { tripDay, from = '' } = opts;
  const trip = tripDay && tripDay < plan.shoppingDay ? tripDay : plan.shoppingDay;
  return { open: [], today: from > trip ? from : trip, ...opts };
};

/** A valid week: one serving of everything, 54.1 g of protein a day (21.1 + 10 + 16 + 7). */
interface Valid {
  plan: WeekPlan;
  people: Person[];
  recipes: Map<Id, Recipe>;
  opts: Partial<ValidateOptions>;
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
const check = ({ plan, people, recipes, opts }: Valid) =>
  validateWeek(plan, people, recipes, FOODS, withToday(plan, opts));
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

describe('facts excuse only what cannot be helped', () => {
  /** Sunday without a dinner at home; breakfast, lunch and snack in servings. */
  const sunday = (
    dinner: { kcalAssumed: number } | 'skipped',
    breakfast: number,
    lunch: number,
    snack: number,
    more: Partial<Person> = {},
  ) => {
    const one = valid();
    const out = mealOf(one, 'dinner0');
    if (dinner === 'skipped') Object.assign(out, { kind: 'skipped', batchId: undefined });
    else Object.assign(out, { kind: 'eatenOut', batchId: undefined, ...dinner });
    one.plan.batches = one.plan.batches.filter((batch) => batch.id !== 'dinner0');
    eat(one, 'breakfast0', breakfast);
    eat(one, 'lunch0', lunch);
    eat(one, 'snack0', snack);
    one.people = [eater(more)];
    return summary(check(one).filter((problem) => problem.date === day(0)));
  };

  it('too much beside a large meal out is an error', () => {
    // 1700 + 1080 + 900 + 400 = 4080 kcal; 1700 + 300 + 250 + 80 = 2330 is possible, 32 more is near.
    expect(sunday({ kcalAssumed: 1700 }, 1.8, 1.8, 2)).toEqual(['dayOver error']);
    expect(sunday({ kcalAssumed: 1700 }, 0.5, 0.5, 0.4)).toEqual(['dayOver warning']);
    expect(sunday({ kcalAssumed: 1700 }, 0.55, 0.5, 0.4)).toEqual(['dayOver warning']);
    expect(sunday({ kcalAssumed: 1700 }, 0.6, 0.5, 0.4)).toEqual(['dayOver error']);
  });
  it('too little beside a skipped meal is one, too', () => {
    // Protein would be missing as well, so none is asked for. At most 1080 + 900 + 400 = 2380 kcal.
    const none = { proteinMinG: 0 };
    expect(sunday('skipped', 1, 1, 1, none)).toEqual(['dayUnder error']);
    // 100 kcal out: 100 + 1080 + 400 = 1580 with the smallest lunch is not the best either.
    expect(sunday({ kcalAssumed: 100 }, 1.8, 0.5, 2, none)).toEqual(['dayUnder error']);
  });
  it('as little as the plates allow is a fact', () => {
    const one = valid();
    for (const id of ['dinner0', 'lunch0'])
      Object.assign(mealOf(one, id), { kind: 'skipped', batchId: undefined });
    one.plan.batches = one.plan.batches.filter((batch) => !['dinner0', 'lunch0'].includes(batch.id));
    const found = (breakfast: number, snack: number, proteinMinG: number) => {
      eat(one, 'breakfast0', breakfast);
      eat(one, 'snack0', snack);
      one.people = [eater({ proteinMinG })];
      return summary(check(one).filter((problem) => problem.date === day(0)));
    };
    // 1080 + 400 = 1480 kcal with 52 g of protein are the most.
    expect(found(1.8, 2, 0)).toEqual(['dayUnder warning']);
    expect(found(1.5, 1, 0)).toEqual(['dayUnder error']);
    expect(found(1.8, 2, 54)).toEqual(['dayUnder warning', 'proteinLow warning']);
    // 28 g, although 52 are possible.
    expect(found(1, 1, 54)).toEqual(['dayUnder error', 'proteinLow error']);
  });
  it('knows that whole pieces can be too large for the plate', () => {
    // A serving is 2 eggs of 53.4 g and 150 g of radish; 3 eggs from 1.25 servings, 4 from 1.75. The
    // plate of 400 g is full at 160.2 + 1.5985 x 150; the fourth egg would make it 476 g.
    const snack = (servings: number) => {
      const one = valid();
      one.recipes.set(
        'snack-a',
        dish(
          'snack-a',
          ['snack'],
          [
            ['egg', 213.6],
            ['radish', 300],
          ],
        ),
      );
      for (const id of ['dinner0', 'lunch0'])
        Object.assign(mealOf(one, id), { kind: 'skipped', batchId: undefined });
      one.plan.batches = one.plan.batches.filter((batch) => !['dinner0', 'lunch0'].includes(batch.id));
      eat(one, 'breakfast0', 1.8);
      eat(one, 'snack0', servings);
      one.people = [eater({ proteinMinG: 0 })];
      return check(one).find((problem) => problem.date === day(0) && problem.code === 'dayUnder');
    };
    expect(snack(1.59)).toMatchObject({ severity: 'warning' });
    // 1 serving is 2 eggs and 183 kcal instead of 260; more would fit.
    expect(snack(1)).toMatchObject({ severity: 'error' });
  });
  it('does not excuse too much from a pot that is already cooked', () => {
    const one = valid();
    eat(one, 'dinner0', 1.5);
    batchOf(one, 'dinner0').cooked = true;
    expect(summary(check(one))).toContain('dayOver error');
  });
});

describe('the week', () => {
  it('is no fact without any fixed day, even if the smallest portions are too much', () => {
    // 300 + 250 + 400 + 80 = 1030 kcal are 1.5% above 1015: fine for a day, not for the week.
    const one = valid();
    for (const batch of one.plan.batches) batch.scale = batch.id.startsWith('snack') ? 0.2 : 0.25;
    one.people = [eater({ dailyKcal: 1015, proteinMinG: 0 })];
    expect(summary(check(one))).toEqual(['targetLow warning', 'weekOver error']);
  });
  it('is a fact when the days that have passed are the reason', () => {
    // Six days 2.5% above, 52.5 kcal each: the last could only make up for 63 of 315.
    const one = valid();
    for (const n of DAYS) eat(one, `dinner${n}`, (800 + (n < 6 ? 52.5 : -60)) / 800);
    one.opts = { from: day(6) };
    expect(summary(check(one))).toEqual(['weekOver warning']);
    // It does not even try.
    eat(one, 'dinner6', 1.05);
    expect(summary(check(one))).toEqual(['weekOver error']);
  });
});

describe('numbers that are none', () => {
  const badKcal = (kcalAssumed: number) => (one: Valid) => {
    Object.assign(mealOf(one, 'dinner0'), { kind: 'eatenOut', batchId: undefined, kcalAssumed });
    one.plan.batches = one.plan.batches.filter((batch) => batch.id !== 'dinner0');
  };
  const spare = (recipe: Recipe) => (one: Valid) => {
    one.recipes.set('spare', recipe);
    one.plan.batches.push(batch('extra', 'spare', 1, 0));
  };
  const foods = (change: object) => new Map(FOODS).set('spread', { ...FOODS.get('spread')!, ...change });
  const cases: [string, (one: Valid) => void, ReadonlyMap<Id, Ingredient>?][] = [
    ['a meal out of NaN kcal', badKcal(NaN)],
    ['a meal out of -500 kcal', badKcal(-500)],
    ['an endless meal out', badKcal(Infinity)],
    ['grams in a dish', spare(dish('spare', ['dinner'], [['rice', NaN]]))],
    ['negative grams in a dish', spare(dish('spare', ['dinner'], [['rice', -1]]))],
    ['minutes', spare(dish('spare', ['dinner'], [['rice', 1]], { minutes: { active: 1, total: NaN } }))],
    [
      'days of leftovers',
      spare(dish('spare', ['dinner'], [['rice', 1]], { leftovers: { days: NaN, freezable: false } })),
    ],
    [
      'calories of a food',
      spare(dish('spare', ['dinner'], [['spread', 1]])),
      foods({ per100g: { ...FOODS.get('spread')!.per100g, kcal: NaN } }),
    ],
    ['the edible share', spare(dish('spare', ['dinner'], [['spread', 1]])), foods({ edibleShare: 0 })],
    [
      'keeping times',
      spare(dish('spare', ['dinner'], [['spread', 1]])),
      foods({ keepsDays: { closed: NaN, opened: 1 } }),
    ],
    ['far too many calories a day', (one) => (one.people = [eater({ dailyKcal: 1e12 })])],
    ['hardly any calories a day', (one) => (one.people = [eater({ dailyKcal: 1e-12 })])],
    ['far too much protein', (one) => (one.people = [eater({ proteinMinG: 1e12 })])],
    ['far too much in a dish', spare(dish('spare', ['dinner'], [['rice', 1e12]]))],
    ['a meal out of far too many kcal', badKcal(1e12)],
    [
      'a tiny pack',
      spare(dish('spare', ['dinner'], [['spread', 1]])),
      foods({ packs: [{ grams: 1e-12, label: '' }] }),
    ],
    [
      'tiny pieces',
      spare(dish('spare', ['dinner'], [['spread', 1]])),
      foods({ gramsPerPiece: 1e-12, pieceStep: 1 }),
    ],
    ['far too much at home', (one) => (one.opts = { stock: [stockItem('s', 'rice', 1e12, 300)] })],
    ['the freezer', (one) => (one.opts = { freezerGrams: NaN })],
    ['the cooking days', (one) => (one.opts = { cookDays: NaN })],
    ['the time limits', (one) => (one.opts = { timeLimits: { 3: NaN } })],
    ['the stock', (one) => (one.opts = { stock: [stockItem('s', 'rice', NaN, 300)] })],
  ];
  it.each(cases)('are named: %s', (_, damage, ingredients = FOODS) => {
    const one = valid();
    damage(one);
    const problems = validateWeek(
      one.plan,
      one.people,
      one.recipes,
      ingredients,
      withToday(one.plan, one.opts),
    );
    expect(summary(problems)).toEqual(['badInput error']);
  });
  it.each([Infinity, NaN, -1, 1e12, 1e-12])(
    'a batch of scale %s ends as an error, whoever gives the amount',
    (scale) => {
      const one = valid();
      batchOf(one, 'dinner3').scale = scale;
      expect(summary(check(one))).toContain('badInput error');
      const { batches, meals } = one.plan;
      one.opts = { keep: { batches, meals }, stock: [stockItem('s', 'rice', 500, 300)] };
      expect(summary(check(one))).toContain('badInput error');
      // The same in another plan does not stop the check of this one.
      const other = valid();
      other.opts = { open: [{ ...one.plan, id: 'other' }] };
      expect(check(other)).toEqual([]);
    },
  );
  it('are named for guests', () => {
    const one = valid();
    one.plan.guests.push(guests(0, 'dinner', 'dinner0', Infinity));
    expect(summary(check(one))).toContain('badInput error');
    one.plan.guests[0]!.servings = 1e12;
    expect(summary(check(one))).toContain('badInput error');
  });
});

it('rounding is no mistake, a real difference is', () => {
  const servings = (size: number) => {
    const one = valid();
    eat(one, 'breakfast0', size);
    eat(one, 'lunch0', 1.3);
    eat(one, 'dinner0', 1.18);
    return summary(check(one));
  };
  expect(servings(0.499998)).toEqual([]);
  expect(servings(0.4999)).toEqual(['portionSmall error']);
});

describe('repetition', () => {
  const porridge = dish('porridge', ['breakfast'], [oats(400)]);
  const recipes = recipeMap(porridge, { ...porridge, id: 'porridge-own', rootId: 'porridge' });
  const eats = (days: number[], persons: Person[], shares = [1]) => {
    const plan = week(
      days.map((n) => batch(`b${n}`, 'porridge', shares.length === 1 ? 0.5 : 1.25, n)),
      days.flatMap((n) => persons.map((one, at) => meal(one.id, n, 'breakfast', `b${n}`, shares[at]!))),
    );
    return validateWeek(plan, persons, recipes, FOODS, { open: [], today: day(-1) }).filter(
      (problem) => problem.code === 'repeated',
    );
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
    const found = validateWeek(plan, people, recipes, FOODS, { open: [], today: day(-1) }).filter(
      (problem) => problem.code === 'repeated',
    );
    expect(found).toMatchObject([{ actual: 2, limit: 1, batchId: 'y' }]);
  });
  it('two people never eat a dish from two pots on one day, also if one is a day older', () => {
    const soup = recipeMap(
      dish('soup', ['lunch'], [rice(500)], { leftovers: { days: 2, freezable: false } }),
    );
    const found = (n: number) => {
      const plan = week(
        [batch('x', 'soup', 0.5, 0), batch('y', 'soup', 0.5, 1)],
        [meal('person-a', n, 'lunch', 'x', 1), meal('person-b', 1, 'lunch', 'y', 1)],
      );
      const people = [eater(), { ...eater(), id: 'person-b' }];
      const problems = validateWeek(plan, people, soup, FOODS, { open: [], today: day(-1) });
      return problems.filter((problem) => problem.code === 'repeated');
    };
    expect(found(1)).toMatchObject([{ severity: 'error', date: day(1), batchId: 'y', actual: 2, limit: 1 }]);
    expect(found(1)[0]).not.toHaveProperty('personId');
    expect(found(0)).toEqual([]);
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
        { open: [], today: day(-1) },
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

it('nobody gets a dish twice on a day, from two batches either', () => {
  const one = valid();
  // The snack is the breakfast again, cooked the day before.
  one.recipes.set(
    'breakfast-a',
    dish('breakfast-a', ['breakfast', 'snack'], [oats(600)], { leftovers: { days: 1, freezable: false } }),
  );
  batchOf(one, 'snack1').recipeId = 'breakfast-a';
  batchOf(one, 'snack1').cookDate = day(0);
  eat(one, 'snack1', 0.4);
  const twice = check(one).filter((problem) => problem.code === 'repeated' && problem.personId);
  expect(twice).toMatchObject([
    { personId: 'person-a', date: day(1), actual: 2, limit: 1, severity: 'error' },
  ]);
});

describe('what a person goes without', () => {
  const withoutOf = (row: Row, avoided: boolean, from?: string) => {
    const one = valid();
    addTo(one, 0, row);
    mealOf(one, 'dinner0').without = [row[0]];
    if (avoided) one.people = [eater({ avoids: [{ what: { ingredientId: row[0] }, when: 'raw' }] })];
    if (from) one.opts = { from };
    return check(one).map(({ code, severity, ingredientId }) => [code, severity, ingredientId]);
  };
  it('must be on the plate, not in the pot', () => {
    expect(withoutOf(['carrot', 20], false)).toEqual([['badInput', 'error', 'carrot']]);
    expect(withoutOf(['radish', 20, 'rp'], true)).toEqual([]);
  });
  it('should be something the person avoids', () => {
    expect(withoutOf(['radish', 20, 'rp'], false)).toEqual([['needlessWithout', 'warning', 'radish']]);
  });
  it('stays as it was for a meal that has been eaten', () => {
    expect(withoutOf(['carrot', 20], false, day(1))).toEqual([]);
    expect(withoutOf(['radish', 20, 'rp'], false, day(1))).toEqual([]);
  });
});

describe('dishes in the wrong place', () => {
  it('a dish for another meal', () => {
    const one = valid();
    one.recipes.set('snack-b', dish('snack-b', ['breakfast'], [oats(200)]));
    expect(summary(check(one))).toEqual(['wrongSlot error']);
    one.opts = { keep: { batches: one.plan.batches, meals: [] } };
    expect(summary(check(one))).toEqual(['wrongSlot warning']);
  });
  it('but the rest of a dinner makes a lunch, only not on the same day', () => {
    const one = valid();
    one.recipes.set(
      'lunch-b',
      dish('lunch-b', ['dinner'], [rice(500)], { leftovers: { days: 1, freezable: false } }),
    );
    expect(
      new Set(
        check(one)
          .filter((p) => p.code === 'wrongSlot')
          .map((p) => p.date),
      ),
    ).toEqual(new Set([day(4), day(5), day(6)]));
    for (const n of [4, 5, 6]) batchOf(one, `lunch${n}`).cookDate = day(n - 1);
    expect(check(one).filter((p) => p.code === 'wrongSlot')).toEqual([]);
  });
  it('a retired dish, unless the plan already has it', () => {
    const one = valid();
    one.recipes.set('dinner-3', { ...one.recipes.get('dinner-3')!, retired: true });
    expect(check(one)).toMatchObject([{ code: 'retired', severity: 'warning', batchId: 'dinner3' }]);
    one.opts = { keep: { batches: [batchOf(one, 'dinner3')], meals: [] } };
    expect(check(one)).toEqual([]);
  });
  it('guests at a pot that is not on the table', () => {
    const one = valid();
    // Monday's guests get what is left of Sunday, while the household has something else.
    one.recipes.set('dinner-0', {
      ...one.recipes.get('dinner-0')!,
      leftovers: { days: 1, freezable: false },
    });
    batchOf(one, 'dinner0').scale = 1;
    mealOf(one, 'dinner0').share = 0.5;
    one.plan.guests.push(guests(1, 'dinner', 'dinner0', 1));
    expect(check(one)).toMatchObject([
      { code: 'guestsAlone', severity: 'warning', batchId: 'dinner0', date: day(1) },
    ]);
  });
});

describe('freshness and freezer', () => {
  it('knows what the older week leaves for this trip', () => {
    // 700 g of mince for the sixth day fit into 1,500 g, but not beside a pack of 750 g of peas for
    // tonight's dinner, which takes 1,125 g of room.
    const one = valid();
    addTo(one, 5, ['mince', 1400]); // at half scale
    const older = valid();
    addTo(older, 6, ['peas', 400]);
    const oldPlan: WeekPlan = {
      ...older.plan,
      id: 'older',
      weekStart: day(-7),
      shoppingDay: day(-8),
      batches: older.plan.batches.map((each) => ({
        ...each,
        id: `old-${each.id}`,
        recipeId: `old-${each.recipeId}`,
        cookDate: addDays(each.cookDate, -7),
      })),
      meals: older.plan.meals.map((each) => ({
        ...each,
        batchId: `old-${each.batchId!}`,
        date: addDays(each.date, -7),
      })),
    };
    for (const recipe of older.recipes.values())
      one.recipes.set(`old-${recipe.id}`, { ...recipe, id: `old-${recipe.id}` });
    const found = (freezerGrams: number, open: WeekPlan[]) => {
      one.opts = { freezerGrams, open, stock: [], today: one.plan.shoppingDay };
      return check(one).filter((problem) => ['notFresh', 'freezerFull'].includes(problem.code));
    };
    expect(found(1500, [])).toEqual([]);
    expect(found(1500, [oldPlan])).toMatchObject([
      { code: 'freezerFull', severity: 'error', batchId: 'dinner5', limit: 1500 },
    ]);
    expect(found(3000, [oldPlan])).toEqual([]);
    // The older week alone is too much: no other dish in this week would help.
    one.recipes = new Map([...one.recipes, ...valid().recipes]);
    expect(found(1000, [oldPlan])).toMatchObject([{ code: 'freezerFull', severity: 'warning', limit: 1000 }]);
    expect(found(1000, [oldPlan])[0]).not.toHaveProperty('batchId');
  });

  const found = (change: (one: Valid) => void, opts: Partial<ValidateOptions> = {}) => {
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
  it('so is avoided food, in the pot or on the plate', () => {
    const one = valid();
    addTo(one, 3, ['radish', 20, 'rp']);
    addTo(one, 5, ['carrot', 20]);
    const avoids = (ingredientId: Id) => [eater({ avoids: [{ what: { ingredientId }, when: 'always' }] })];
    const found = (ingredientId: Id, from: string) => {
      one.people = avoids(ingredientId);
      one.opts = { from };
      return summary(check(one).filter((problem) => problem.code === 'avoided'));
    };
    expect(found('radish', day(4))).toEqual(['avoided warning']);
    expect(found('radish', day(3))).toEqual(['avoided error']);
    expect(found('carrot', day(6))).toEqual(['avoided warning']);
    expect(found('carrot', day(5))).toEqual(['avoided error']);
  });
  it('excluded food is a warning only once it has been eaten', () => {
    const one = valid();
    one.people = [eater({ excludedRecipes: ['dinner-3'] })];
    const found = (opts: Partial<ValidateOptions>) => {
      one.opts = opts;
      return summary(check(one));
    };
    const keep = { batches: one.plan.batches, meals: one.plan.meals };
    expect(found({ from: day(4) })).toEqual(['excluded warning']);
    expect(found({ from: day(3) })).toEqual(['excluded error']);
    expect(found({ keep })).toEqual(['excluded error']);
    expect(found({ keep, from: day(3) })).toEqual(['excluded error']);
  });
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

it.each([0, 4e-16])('says of a marked pot that a meal got nothing of it, share %s', (share) => {
  const one = valid();
  // The guests take the whole pot, so the shares add up.
  one.plan.guests.push(guests(0, 'dinner', 'dinner0', 1));
  mealOf(one, 'dinner0').share = share;
  const said = () => check(one).some((problem) => problem.code === 'sharesWrong');
  expect(said()).toBe(false);
  batchOf(one, 'dinner0').marked = [mealKey(mealOf(one, 'dinner0'))];
  expect(said()).toBe(true);
});

it('has nothing to say about nobody, and only open meals about an empty week', () => {
  expect(validateWeek(week([], []), [], recipeMap(), FOODS, { open: [], today: day(-1) })).toEqual([]);
  const open = validateWeek(week([], []), [eater()], recipeMap(), FOODS, { open: [], today: day(-1) });
  expect(open).toHaveLength(28);
  expect(summary(open)).toEqual(['missingMeal error']);
});

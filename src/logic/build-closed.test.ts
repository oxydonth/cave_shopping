// privacy: sample-data. Invented households.
// A week planned on a day on which the shops are closed: until they open, only the food at home.
import { describe, expect, it, vi } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import type { DateStr, Problem, Recipe, StockItem, WeekInput, WeekPlan } from '../domain/types.ts';
import { buildWeek, search as searchWeek } from './build.ts';
import { isByPlanner, nutrition } from './nutrition.ts';
import { person, weekInput } from './test/inputs.ts';
import { validateWeek } from './validate.ts';
import { planWhileClosed } from './week/closed.ts';
import { openKitchen } from './week/kitchen.ts';
import { proveImpossible } from './week/prove.ts';

const people = () => [person('person-a', 1750), person('person-b', 2650)];
/** A week that was shopped for on Saturday, planned again on Sunday. */
const sunday = (more: Partial<WeekInput> = {}) =>
  weekInput(1, people(), {
    recipes,
    ingredients,
    today: '2027-01-10',
    nextOpenDay: '2027-01-11',
    ...more,
  });
/** Christmas: the last day of the week is closed, and the shops stay closed until the week is over. */
const lastDay = (more: Partial<WeekInput> = {}) =>
  sunday({
    weekStart: '2026-12-20',
    shoppingDay: '2026-12-19',
    today: '2026-12-26',
    nextOpenDay: '2026-12-28',
    // The days before are over.
    keep: {
      batches: [],
      meals: people().flatMap(({ id }) =>
        ['20', '21', '22', '23', '24', '25'].flatMap((day) =>
          (['breakfast', 'lunch', 'snack', 'dinner'] as const).map((slot) => ({
            personId: id,
            date: `2026-12-${day}`,
            slot,
            kind: 'skipped' as const,
          })),
        ),
      ),
    },
    ...more,
  });

const errors = (problems: readonly Problem[]) => problems.filter((p) => p.severity === 'error');
const check = (plan: WeekPlan, input: WeekInput) =>
  validateWeek(plan, input.people, input.recipes, input.ingredients, input);
function found(input: WeekInput): WeekPlan {
  const result = buildWeek(input);
  if (!('plan' in result)) throw new Error(JSON.stringify(errors(result.problems)));
  expect(errors(check(result.plan, input))).toEqual([]);
  return result.plan;
}
const on = (plan: WeekPlan, date: DateStr) => plan.meals.filter((m) => m.date === date);
const cooked = (plan: WeekPlan, date: DateStr) => plan.batches.filter((b) => b.cookDate === date);

/** Food for `times` two servings of these dishes. */
const atHome = (dishes: Recipe[], times: number): StockItem[] =>
  dishes
    .flatMap((recipe) => recipe.items)
    .map(({ ingredientId, grams }, n) => ({
      id: `lot-${n}`,
      ingredientId,
      grams: (times * grams) / ingredients.get(ingredientId)!.edibleShare,
      opened: false,
      useBy: '2027-01-14',
      place: 'cupboard',
      level: 'exact',
    }));
const dinner = [...recipes.values()].find((r) => r.slots.includes('dinner') && r.items.every((i) => !i.raw))!;

describe('a week planned while the shops are closed', () => {
  it('leaves what nothing at home gives to eating out, and finds the rest of the week', () => {
    const plan = found(sunday());
    expect(cooked(plan, '2027-01-10')).toEqual([]);
    expect(on(plan, '2027-01-10').map((m) => m.kind)).toEqual(Array(8).fill('eatenOut'));
    expect(on(plan, '2027-01-10').every(isByPlanner)).toBe(true);
    for (let day = 11; day <= 16; day++)
      expect(on(plan, `2027-01-${day}`).every((m) => m.kind === 'batch')).toBe(true);
  });

  it('cooks from the food at home, and nothing else', () => {
    const input = sunday({ stock: atHome([dinner], 6) });
    const plan = found(input);
    const evening = on(plan, '2027-01-10').filter((m) => m.slot === 'dinner');
    expect(evening.map((m) => m.kind)).toEqual(['batch', 'batch']);
    expect(cooked(plan, '2027-01-10').map((b) => b.recipeId)).toEqual([dinner.id]);
  });

  it('takes no more than there is at home', () => {
    // Enough for the dinner of one person at most.
    const plan = found(sunday({ stock: atHome([dinner], 0.4) }));
    for (const { recipeId, scale } of cooked(plan, '2027-01-10')) {
      expect(recipeId).toBe(dinner.id);
      expect(scale).toBeLessThanOrEqual(0.4);
    }
    // That would be no proper meal for anybody.
    expect(cooked(found(sunday({ stock: atHome([dinner], 0.1) })), '2027-01-10')).toEqual([]);
  });

  it('is checked on its own: a dish from food that nobody can buy is an error', () => {
    const { nextOpenDay, ...unaware } = sunday();
    const plan = found(unaware);
    expect(cooked(plan, '2027-01-10')).not.toEqual([]);
    const named = errors(check(plan, { ...unaware, nextOpenDay: nextOpenDay! }));
    expect(new Set(named.map((p) => p.code))).toEqual(new Set(['shopsClosed']));
    expect(new Set(named.map((p) => p.date))).toEqual(new Set(['2027-01-10']));
  });

  it('counts guests of such a day, and says that nobody cooks for them', () => {
    const guests = [{ date: '2027-01-10', slot: 'dinner' as const, batchId: '', servings: 2 }];
    const input = sunday({ guests });
    const plan = found(input);
    expect(plan.guests).toEqual(guests);
    expect(check(plan, input).map((p) => p.code)).toContain('guestsAlone');
  });

  it('plans nothing that would be bought after the week', () => {
    const plan = found(lastDay());
    expect(cooked(plan, '2026-12-26')).toEqual([]);
    expect(on(plan, '2026-12-26').map((m) => m.kind)).not.toContain('batch');
  });

  it('gives the dish of every day only from what is there', () => {
    const breakfast = [...recipes.values()].find(
      (r) => r.slots.includes('breakfast') && r.items.every((i) => !i.raw),
    )!;
    const usual = { breakfast: { recipeId: breakfast.id, servings: 1 } };
    const household = () => people().map((p) => ({ ...p, usual }));
    // Both closed days of a holiday before a Sunday; two of the four breakfasts are at home.
    const input = sunday({
      people: household(),
      weekStart: '2027-01-03',
      shoppingDay: '2027-01-02',
      today: '2027-01-03',
      nextOpenDay: '2027-01-05',
      stock: atHome([breakfast], 1),
    });
    const plan = found(input);
    const mornings = ['03', '04'].flatMap((day) =>
      on(plan, `2027-01-${day}`).filter((m) => m.slot === 'breakfast'),
    );
    expect(mornings.map((m) => m.kind)).toEqual(['batch', 'batch', 'eatenOut', 'eatenOut']);
    expect(cooked(found(sunday({ people: household() })), '2027-01-10')).toEqual([]);
  });

  it('knows at once on how many closed days the dish of every day is at home', () => {
    const breakfast = [...recipes.values()].find(
      (r) => r.slots.includes('breakfast') && r.items.every((i) => !i.raw),
    )!;
    const usual = { breakfast: { recipeId: breakfast.id, servings: 1 } };
    const household = () => people().map((p) => ({ ...p, usual }));
    // Both closed days of a holiday before a Sunday; two of the four breakfasts are at home.
    const input = sunday({
      people: household(),
      weekStart: '2027-01-03',
      shoppingDay: '2027-01-02',
      today: '2027-01-03',
      nextOpenDay: '2027-01-05',
      stock: atHome([breakfast], 1),
    });
    const search = vi.fn((given: WeekInput) => searchWeek(given).result);
    expect(planWhileClosed(input, search)).toHaveProperty('plan');
    expect(search).toHaveBeenCalledOnce();
  });

  it('cooks the newest version of an own dish of every day', () => {
    const breakfast = [...recipes.values()].find((r) => r.slots.includes('breakfast'))!;
    const mine = { ...breakfast, id: 'mine-2', rootId: breakfast.id };
    const usual = { breakfast: { recipeId: breakfast.id, servings: 1 } };
    const plan = found(
      sunday({
        people: people().map((p) => ({ ...p, usual })),
        recipes: new Map([...recipes, [mine.id, mine]]),
        stock: atHome([breakfast], 4),
      }),
    );
    expect(cooked(plan, '2027-01-10').map((b) => b.recipeId)).toContain(mine.id);
  });

  it('keeps no food back for what is cooked once the shops are open', () => {
    // Tuesday's chosen dish would take all that there is; it can be bought on Monday.
    // Another dish of the same food, or it would be the same dish twice.
    const twin = { ...dinner, id: 'twin' };
    const batch = { id: 'later', recipeId: twin.id, scale: 2, cookDate: '2027-01-12' };
    // Nothing else is to be planned in this week.
    const meals = people().flatMap(({ id }) =>
      [11, 12, 13, 14, 15, 16].flatMap((day) =>
        (['breakfast', 'lunch', 'snack', 'dinner'] as const).map((slot) => ({
          personId: id,
          date: `2027-01-${day}`,
          slot,
          ...(day === 12 && slot === 'dinner'
            ? { kind: 'batch' as const, batchId: batch.id, share: 0.5 }
            : { kind: 'skipped' as const }),
        })),
      ),
    );
    const input = sunday({
      recipes: new Map([...recipes, [twin.id, twin]]),
      stock: atHome([dinner], 2),
      keep: { batches: [batch], meals },
    });
    const plan = found(input);
    const evening = on(plan, '2027-01-10').filter((m) => m.slot === 'dinner');
    expect(evening.map((m) => m.kind)).toEqual(['batch', 'batch']);
  });

  it('gives a dish after all to a meal that the search let go, if one is at home', () => {
    // One dish for both: it takes one pot.
    const stock = atHome([dinner], 4).map((lot) => ({ ...lot, useBy: '2027-01-02' }));
    const input = lastDay({ stock });
    const slots = ['breakfast', 'lunch', 'snack', 'dinner'] as const;
    const search = (given: WeekInput) => ({
      plan: {
        id: given.id,
        weekStart: given.weekStart,
        shoppingDay: given.shoppingDay,
        batches: [],
        guests: [],
        meals: [
          ...given.keep.meals.filter((m) => m.date < given.today),
          ...people().flatMap(({ id }) =>
            slots.map((slot) => ({
              personId: id,
              date: given.today,
              slot,
              kind: 'eatenOut' as const,
              share: 0,
            })),
          ),
        ],
      },
    });
    const result = planWhileClosed(input, search);
    if (!('plan' in result)) throw new Error('no week');
    const today = on(result.plan, '2026-12-26');
    expect(today.filter((m) => m.slot === 'dinner').map((m) => m.kind)).toEqual(['batch', 'batch']);
    expect(errors(check(result.plan, input)).filter((p) => p.code === 'shopsClosed')).toEqual([]);
  });

  it('takes another dish from home if the dish of every day is not there', () => {
    const [usual, other] = [...recipes.values()].filter((r) => r.slots.includes('breakfast'));
    const household = people().map((p) => ({
      ...p,
      usual: { breakfast: { recipeId: usual!.id, servings: 1 } },
    }));
    const plan = found(sunday({ people: household, stock: atHome([other!], 4) }));
    const morning = on(plan, '2027-01-10').filter((m) => m.slot === 'breakfast');
    expect(morning.map((m) => m.kind)).toEqual(['batch', 'batch']);
    expect(cooked(plan, '2027-01-10').map((b) => b.recipeId)).not.toContain(usual!.id);
  });

  it('offers no dish that would have to be bought', () => {
    const offered = (input: WeekInput, day: number) => openKitchen(input).choices('dinner', [0, 1], day);
    expect(offered(sunday(), 0)).toEqual([]);
    expect(offered(sunday({ stock: atHome([dinner], 6) }), 0).map((d) => d.recipe.id)).toContain(dinner.id);
    expect(offered(sunday(), 1).length).toBeGreaterThan(10);
    // Also for the dinner of the last day, which is otherwise bought on the trip of that day.
    expect(offered(lastDay(), 6)).toEqual([]);
    expect(proveImpossible(openKitchen(sunday()))).toEqual([]);
  });

  it('knows at once what cannot be cooked, and searches once', () => {
    const search = vi.fn((input: WeekInput) => searchWeek(input).result);
    expect(planWhileClosed(sunday(), search)).toHaveProperty('plan');
    expect(search).toHaveBeenCalledOnce();
  });

  it('never shows a dish with food that nobody can buy, however the search ends', () => {
    // Two servings are at home and more is needed; without closed.ts nothing is eaten out.
    const input = sunday({ stock: atHome([dinner], 1) });
    const { result } = searchWeek(input);
    const plan = 'closest' in result ? result.closest : result.plan;
    expect(errors(check(plan, input)).filter((p) => p.code === 'shopsClosed')).toEqual([]);
  });

  it('cooks a small pot from what is there, if it is still a proper meal', () => {
    // Less than two servings, but enough for one portion each.
    const plan = found(sunday({ stock: atHome([dinner], 0.8) }));
    const [pot, ...others] = cooked(plan, '2027-01-10');
    expect(others).toEqual([]);
    expect(pot!.recipeId).toBe(dinner.id);
    expect(pot!.scale).toBeLessThanOrEqual(0.8);
    const eating = plan.meals.filter((meal) => meal.batchId === pot!.id);
    expect(eating.length).toBeGreaterThan(0);
    const { kcal } = nutrition(dinner, pot!.scale, ingredients);
    for (const meal of eating) {
      const { dailyKcal, slotShares } = people().find((one) => one.id === meal.personId)!;
      const part = (kcal * meal.share!) / (dailyKcal * slotShares[meal.slot]);
      expect(part).toBeGreaterThan(0.5);
    }
  });

  describe('beside the plan of the next week', () => {
    /** Its first day is closed as well, and its dinner of that day is `dinner`. */
    const next = (cookDate: DateStr, scale = 1): WeekPlan => ({
      id: 'next',
      weekStart: '2026-12-27',
      shoppingDay: '2026-12-26',
      batches: [{ id: 'next-dinner', recipeId: dinner.id, scale, cookDate }],
      meals: people().map(({ id }) => ({
        personId: id,
        date: cookDate,
        slot: 'dinner',
        kind: 'batch',
        batchId: 'next-dinner',
        share: 0.5,
      })),
      guests: [],
    });
    const lasting = (times: number) =>
      atHome([dinner], times).map((lot) => ({ ...lot, useBy: '2027-01-02' }));
    const shut = (plan: WeekPlan, input: WeekInput) =>
      errors(check(plan, input)).filter((p) => p.code === 'shopsClosed');

    it('leaves the food that the other plan needs before the shops open', () => {
      const plan = found(lastDay({ stock: lasting(1), open: [next('2026-12-27')] }));
      expect(cooked(plan, '2026-12-26')).toEqual([]);
      const more = found(lastDay({ stock: lasting(4), open: [next('2026-12-27')] }));
      expect(cooked(more, '2026-12-26').map((b) => b.recipeId)).toContain(dinner.id);
    });

    it('takes what the other plan can still buy', () => {
      const plan = found(lastDay({ stock: lasting(1.5), open: [next('2026-12-29', 1.5)] }));
      expect(cooked(plan, '2026-12-26').map((b) => b.recipeId)).toContain(dinner.id);
    });

    it('is checked on its own: a dish that takes this food is an error', () => {
      const alone = lastDay({ stock: lasting(1.5) });
      const plan = found(alone);
      const pots = cooked(plan, '2026-12-26').map((b) => b.id);
      expect(pots).not.toEqual([]);
      const named = shut(plan, { ...alone, open: [next('2026-12-27', 1.5)] });
      expect(named.length).toBeGreaterThan(0);
      for (const { batchId } of named) expect(pots).toContain(batchId);
      // There is enough for both, or the other plan can buy it, or it lacks its food anyway.
      const roomy = { ...alone, stock: lasting(4), open: [next('2026-12-27', 1.5)] };
      expect(shut(plan, roomy)).toEqual([]);
      expect(shut(plan, { ...alone, open: [next('2026-12-29', 1.5)] })).toEqual([]);
    });
  });
});

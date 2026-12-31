// privacy: sample-data. Robin and Kim and all their numbers are invented.
// Planning while the shops are closed, as the page does it: only food at home, and what the planner
// marks as eaten out is nobody's choice.
import { describe, expect, it } from 'vitest';
import { rng } from '../../domain/random.ts';
import type { Recipe, StockItem, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { validateWeek } from '../../logic/validate.ts';
import { createFakePort } from '../fake/port.ts';
import { mealsOut, withChoices } from '../model/buildChoices.ts';
import { isByPlanner, mealKey } from '../model/logic.ts';
import type { Snapshot } from '../port.ts';
import { weekInput } from './weekInput.ts';

/** A Sunday, the first day of the week. */
const SUNDAY = '2027-01-10';
const port = createFakePort('real', { today: SUNDAY });
const s = port.getSnapshot();
const none = { out: new Set<string>(), stay: new Set<string>(), freezerFull: false };

const atHome = (dishes: readonly Recipe[], times: number): StockItem[] =>
  dishes
    .flatMap((recipe) => recipe.items)
    .map(({ ingredientId, grams }, n) => ({
      id: `lot-${n}`,
      ingredientId,
      grams: (times * grams) / s.ingredients.get(ingredientId)!.edibleShare,
      opened: false,
      useBy: '2027-01-15',
      place: 'cupboard',
      level: 'exact',
    }));

/** As the sheet builds: what is gathered, and the choices with the usual dishes. */
function planned(data: Snapshot, plan: WeekPlan | null = null) {
  const input = withChoices(weekInput(data, SUNDAY, SUNDAY, { plan }), plan, SUNDAY, {
    ...none,
    out: mealsOut(undefined, plan, SUNDAY),
  });
  const result = buildWeek(input);
  return { input, plan: 'plan' in result ? result.plan : result.closest };
}
const sunday = (plan: WeekPlan) => plan.meals.filter((m) => m.date === SUNDAY);

describe('the usual breakfast on a closed day', () => {
  it('is planned only from food at home, in many random weeks', { timeout: 120_000 }, () => {
    const breakfasts = [...s.recipes.values()].filter((r) => r.slots.includes('breakfast'));
    let cookedUsual = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const random = rng(seed);
      const pick = () => breakfasts[Math.floor(random() * breakfasts.length)]!;
      const usual = pick();
      const people = s.planningPeople.map((p, n): typeof p => ({
        ...p,
        usual:
          n === 0 || random() < 0.7
            ? { breakfast: { recipeId: random() < 0.8 ? usual.id : pick().id, servings: 1 } }
            : {},
      }));
      // Sometimes nothing, sometimes too little, sometimes plenty.
      const stock =
        random() < 0.3 ? [] : atHome([usual, pick()], [0.3, 0.6, 1.2, 4][Math.floor(random() * 4)]!);
      const { input, plan } = planned({ ...s, planningPeople: people, stock });
      const problems = validateWeek(plan, input.people, input.recipes, input.ingredients, input);
      expect(
        problems.filter((p) => p.code === 'shopsClosed'),
        `seed ${seed}`,
      ).toEqual([]);
      cookedUsual += plan.batches.some((b) => b.cookDate === SUNDAY && b.recipeId === usual.id) ? 1 : 0;
    }
    expect(cookedUsual).toBeGreaterThan(5);
  });
});

describe('a meal that the planner gave up on', () => {
  const first = () => planned(s).plan;

  it('is nobody’s choice for the next week', () => {
    const plan = first();
    expect(sunday(plan).every(isByPlanner)).toBe(true);
    expect(mealsOut(plan, null, SUNDAY)).toEqual(new Set());
    expect(mealsOut(undefined, plan, SUNDAY)).toEqual(new Set());
    // What a person chose is carried on.
    const meals = plan.meals.map((m) => (m.date === SUNDAY ? { ...m, share: undefined } : m));
    expect(mealsOut({ ...plan, meals } as WeekPlan, null, SUNDAY).size).toBe(sunday(plan).length);
  });

  it('is planned as soon as planning again finds food', () => {
    const plan = first();
    const dinners = [...s.recipes.values()].filter((r) => r.slots.includes('dinner')).slice(0, 12);
    const again = planned({ ...s, plans: [plan], stock: atHome(dinners, 6) }, plan).plan;
    expect(
      sunday(again)
        .filter((m) => m.slot === 'dinner')
        .map((m) => m.kind),
    ).toEqual(['batch', 'batch']);
  });

  it('is a choice once somebody says so, and survives saving as what it is', async () => {
    const plan = first();
    const [mine, other] = sunday(plan);
    const input = withChoices(weekInput(s, SUNDAY, SUNDAY, { plan }), plan, SUNDAY, {
      ...none,
      out: new Set([mealKey(mine!)]),
    });
    const kept = input.keep.meals.find((m) => mealKey(m) === mealKey(mine!))!;
    expect(kept.kind).toBe('eatenOut');
    expect(isByPlanner(kept)).toBe(false);
    await port.dispatch({ opId: 'save', kind: 'savePlan', plan, chains: [] });
    const stored = port.getSnapshot().plans.find((p) => p.id === plan.id)!;
    expect(isByPlanner(stored.meals.find((m) => mealKey(m) === mealKey(other!))!)).toBe(true);
  });
});

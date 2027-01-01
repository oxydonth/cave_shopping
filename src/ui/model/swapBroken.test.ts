// The dishes offered on broken weeks: meals whose pot is gone, as after both phones changed a
// week, and dishes that this phone does not know.
import { describe, expect, it } from 'vitest';
import { rng } from '../../domain/random.ts';
import type { Meal, WeekPlan } from '../../domain/types.ts';
import { runs } from '../../logic/test/random-week.ts';
import { createFakePort, FAKE_TODAY } from '../fake/port.ts';
import { addDays, mealKey } from './logic.ts';
import { planAt } from './plans.ts';
import { swapCandidates } from './swapCandidates.ts';

const snapshot = createFakePort('week').getSnapshot();
const week = planAt(snapshot, FAKE_TODAY)!;

const offer = (plan: WeekPlan, meal: Meal, only: boolean) =>
  swapCandidates({
    snapshot: { ...snapshot, plans: [plan] },
    plan,
    mealKey: mealKey(meal),
    today: FAKE_TODAY,
    ...(only && { only: meal.personId }),
  });

describe('a broken week', { timeout: 120_000 }, () => {
  // One of the two shares tonight's dish tomorrow, and what they had tonight is lost.
  const sharedTomorrow = (tonightOfTheOther: string) => {
    const tonight = week.meals.filter((m) => m.date === FAKE_TODAY && m.slot === 'dinner');
    const tapped = tonight.find((m) => m.personId === 'person-a')!;
    const meals = week.meals.map((m) => {
      if (m.personId === 'person-a' || m.slot !== 'dinner') return m;
      if (m.date === FAKE_TODAY) return { ...m, batchId: tonightOfTheOther };
      return m.date === addDays(FAKE_TODAY, 1) ? { ...m, batchId: tapped.batchId! } : m;
    });
    return { meals, tapped };
  };
  const unknownPot = {
    id: 'unknown',
    recipeId: 'from-a-newer-app',
    scale: 1,
    cookDate: FAKE_TODAY,
  };

  it.each(['gone', unknownPot.id])(
    'is offered dishes where one who shares a dish has a %s pot at that meal',
    (pot) => {
      const { meals, tapped } = sharedTomorrow(pot);
      const plan = { ...week, batches: [...week.batches, unknownPot], meals };
      // For all who eat the dish, and for one of them, whose meal then gets a pot of its own.
      for (const only of [false, true]) {
        const { candidates } = offer(plan, tapped, only);
        expect(candidates.length).toBeGreaterThan(0);
        // The tapped meal is counted with the new dish, the lost one is not.
        for (const candidate of candidates) {
          expect(Object.keys(candidate.kcal)).toEqual(['person-a']);
          expect(candidate.kcal['person-a']).toBeGreaterThan(0);
        }
      }
    },
  );

  it('is offered dishes, or none, whatever is gone or unknown', () => {
    let offered = 0;
    for (let seed = 1; seed <= runs(30); seed++) {
      const random = rng(seed);
      const plan: WeekPlan = {
        ...week,
        batches: week.batches
          .filter(() => random() > 0.15)
          .map((b) => (random() < 0.1 ? { ...b, recipeId: 'from-a-newer-app' } : b)),
        meals: week.meals.map((m) => (random() < 0.1 ? { ...m, batchId: 'gone' } : m)),
      };
      const ahead = plan.meals.filter((m) => m.date >= FAKE_TODAY);
      for (let tap = 0; tap < 4; tap++) {
        const meal = ahead[Math.floor(random() * ahead.length)]!;
        offered += offer(plan, meal, random() < 0.3).candidates.length;
      }
    }
    expect(offered).toBeGreaterThan(0);
  });
});

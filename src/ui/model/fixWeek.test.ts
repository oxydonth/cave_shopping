// privacy: sample-data. Robin and Kim and all their numbers are invented.
import { describe, expect, it } from 'vitest';
import type { WeekPlan } from '../../domain/types.ts';
import { createFakePort, FAKE_TODAY } from '../fake/index.tsx';
import { affectedMeals } from './affected.ts';
import { fixInput, fixWeek, gapsOf } from './fixWeek.ts';
import { mealKey } from './logic.ts';

const signal = new AbortController().signal;

describe('what the planner gets to fix a week', () => {
  it('does not depend on the order of the rows, which each phone has its own of', () => {
    const s = createFakePort('brokenPlan').getSnapshot();
    const plan = s.plans[0]!;
    const turned: WeekPlan = {
      ...plan,
      batches: plan.batches.toReversed(),
      meals: plan.meals.toReversed(),
      guests: plan.guests.toReversed(),
    };
    const other = { ...s, plans: [turned], stock: s.stock.toReversed() };
    expect(fixInput(other, turned, FAKE_TODAY)).toEqual(fixInput(s, plan, FAKE_TODAY));
  });

  it('leaves off the plate what somebody must not eat, if the dish fits then', async () => {
    const port = createFakePort();
    const first = port.getSnapshot();
    const [plate] = first.plans[0]!.meals.flatMap((meal) => {
      const batch = first.plans[0]!.batches.find((b) => b.id === meal.batchId);
      const item = first.recipes.get(batch?.recipeId ?? '')?.items.find((i) => i.plate);
      return item && meal.date >= FAKE_TODAY && !meal.without?.length
        ? [{ meal, food: item.ingredientId }]
        : [];
    });
    const { meal, food } = plate!;
    const set = [{ what: { ingredientId: food }, when: 'always' as const }];
    await port.dispatch({ opId: 'x', kind: 'setAvoid', personId: meal.personId, set, clear: [] });
    const s = port.getSnapshot();
    const plan = s.plans[0]!;
    // Nobody needs another dish for that.
    expect(gapsOf(s, plan, FAKE_TODAY).filter((g) => g.key === mealKey(meal))).toEqual([]);

    const input = fixInput(s, plan, FAKE_TODAY);
    const result = await port.build(input, signal);
    const fixed = fixWeek(s, plan, FAKE_TODAY, input, 'plan' in result ? result.plan : result.closest);
    expect(fixed.changed).toBe(true);
    const after = fixed.plan.meals.find((m) => mealKey(m) === mealKey(meal))!;
    expect(after).toMatchObject({ batchId: meal.batchId, without: [food] });
    const hit = affectedMeals({ ...s, plans: [fixed.plan] }, FAKE_TODAY);
    expect(hit.filter((a) => a.leaveOut.length > 0)).toEqual([]);
  });

  it('gives a pot that lost an eater its amount anew, and no other', () => {
    const s = createFakePort().getSnapshot();
    const plan = s.plans[0]!;
    const gone = plan.meals.find((m) => m.date > FAKE_TODAY && m.slot === 'lunch')!;
    const alone: WeekPlan = {
      ...plan,
      meals: plan.meals.map((m) =>
        m === gone ? { personId: m.personId, date: m.date, slot: m.slot, kind: 'eatenOut' } : m,
      ),
    };
    const { keep } = fixInput({ ...s, plans: [alone] }, alone, FAKE_TODAY);
    expect(keep.batches.filter((b) => b.scale === 0).map((b) => b.id)).toEqual([gone.batchId]);
    expect(fixInput(s, plan, FAKE_TODAY).keep.batches.filter((b) => b.scale === 0)).toEqual([]);
  });
});

describe('what is taken over from the planner', () => {
  const broken = createFakePort('brokenPlan');
  const s = broken.getSnapshot();
  const isGap = (m: { date: string; slot: string }) => m.date === FAKE_TODAY && m.slot === 'dinner';
  const lost = 'gone';
  const guest = { date: FAKE_TODAY, slot: 'dinner' as const, batchId: lost, servings: 2 };
  const plan: WeekPlan = {
    ...s.plans[0]!,
    meals: s.plans[0]!.meals.map((m) => (isGap(m) ? { ...m, batchId: lost } : m)),
    guests: [guest],
  };
  const data = { ...s, plans: [plan] };
  const input = fixInput(data, plan, FAKE_TODAY);
  const build = async () => {
    const result = await broken.build(input, signal);
    return 'plan' in result ? result.plan : result.closest;
  };

  it('seats the guests of a pot that is gone at the new one', async () => {
    const fixed = fixWeek(data, plan, FAKE_TODAY, input, await build());
    expect(fixed.left).toEqual([]);
    const { batchId } = fixed.plan.meals.find(isGap)!;
    expect(batchId).not.toBe(lost);
    expect(fixed.plan.guests).toEqual([{ ...guest, batchId }]);
  });

  it('is no dish that the planner had to give up on', async () => {
    const built = await build();
    const { batchId } = built.meals.find(isGap)!;
    // Cooked only the day after: no answer for this meal.
    const late = {
      ...built,
      batches: built.batches.map((b) => (b.id === batchId ? { ...b, cookDate: '2027-01-07' } : b)),
    };
    const fixed = fixWeek(data, plan, FAKE_TODAY, input, late);
    expect(fixed.changed).toBe(false);
    expect(fixed.left.map((g) => [g.date, g.slot, g.guests])).toEqual([[FAKE_TODAY, 'dinner', 2]]);
    expect(fixed.plan.batches.some((b) => b.id === batchId)).toBe(false);
  });
});

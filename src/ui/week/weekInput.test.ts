// privacy: sample-data. Robin and Kim and all their numbers are invented.
// Starting in the middle of a week: the days that are over are neither planned nor asked
// about, and while the shops are closed only food at home is planned with.
import { describe, expect, it } from 'vitest';
import type { DateStr, WeekPlan } from '../../domain/types.ts';
import { buildWeek } from '../../logic/build.ts';
import { createFakePort } from '../fake/port.ts';
import { dayTotals } from '../model/weekView.ts';
import { weekInput } from './weekInput.ts';

const WEEK = '2027-01-10';
const s = createFakePort('real').getSnapshot();

describe('the first week, in the middle of a week', () => {
  // On Sunday the shops are closed, so it starts on Monday; Wednesday; Saturday is the last day.
  it.each([
    ['2027-01-10', '2027-01-11'],
    ['2027-01-13', '2027-01-13'],
    ['2027-01-16', '2027-01-16'],
  ] as [DateStr, DateStr][])('plans from %s on and shops on %s', (today, trip) => {
    const input = weekInput(s, today, WEEK);
    expect(input.shoppingDay).toBe(trip);
    const result = buildWeek(input);
    expect('problems' in result ? result.problems.filter((p) => p.severity === 'error') : []).toEqual([]);
    const { plan } = result as { plan: WeekPlan };
    expect(plan.batches.every((b) => b.cookDate >= trip)).toBe(true);
    expect(plan.meals.every((m) => (m.kind === 'skipped') === m.date < today)).toBe(true);
    // Nothing is at home here, so a closed day is eaten out.
    expect(plan.meals.every((m) => (m.kind === 'eatenOut') === (m.date >= today && m.date < trip))).toBe(
      true,
    );
    // Nobody has a snack in their day, and no target is missed by a day without a plan.
    expect(plan.meals.filter((m) => m.slot === 'snack')).toEqual([]);
    expect(dayTotals(s, plan, trip)).toHaveLength(2);
    if (today > WEEK) expect(dayTotals(s, plan, WEEK)).toEqual([]);
  });

  it('plans a closed first day from the food at home', () => {
    const { plan } = buildWeek(weekInput(s, '2027-01-11', WEEK)) as { plan: WeekPlan };
    const first = plan.batches.find((b) => b.cookDate === '2027-01-11')!;
    const stock = s.recipes.get(first.recipeId)!.items.map(({ ingredientId }, n) => ({
      id: `lot-${n}`,
      ingredientId,
      grams: 5000,
      opened: false,
      useBy: '2027-01-15',
      place: 'fridge' as const,
      level: 'exact' as const,
    }));
    const input = weekInput({ ...s, stock }, WEEK, WEEK);
    expect(input.nextOpenDay).toBe('2027-01-11');
    const sunday = buildWeek(input) as { plan: WeekPlan };
    expect(sunday.plan.batches.some((b) => b.cookDate === WEEK)).toBe(true);
  });

  it('shops before the week if that is still to come', () => {
    expect(weekInput(s, '2027-01-08', WEEK).shoppingDay).toBe('2027-01-09');
    expect(weekInput(s, '2027-01-08', WEEK).keep.meals).toEqual([]);
  });

  it('keeps the trip and the meals of a plan that is built again', () => {
    const { plan } = buildWeek(weekInput(s, '2027-01-09', WEEK)) as { plan: WeekPlan };
    const again = weekInput({ ...s, plans: [plan] }, '2027-01-13', WEEK, { plan });
    expect(again.shoppingDay).toBe('2027-01-09');
    const past = (meals: WeekPlan['meals']) => meals.filter((m) => m.date < '2027-01-13');
    expect(past(again.keep.meals).filter((m) => m.kind === 'batch')).toEqual(past(plan.meals));
  });

  it('names no meal of today as eaten, also not of a dish that is cooked', () => {
    const { plan } = buildWeek(weekInput(s, '2027-01-09', WEEK)) as { plan: WeekPlan };
    const cooked = {
      ...plan,
      batches: plan.batches.map((b) => ({ ...b, cooked: b.cookDate <= '2027-01-13' })),
    };
    const again = weekInput({ ...s, plans: [cooked] }, '2027-01-13', WEEK, { plan: cooked });
    expect(again.keep.meals.some((m) => m.date === '2027-01-13')).toBe(true);
    expect(again.eaten ?? []).toEqual([]);
  });
});

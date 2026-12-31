// privacy: sample-data. Robin and Kim and all their numbers are invented.
// Starting in the middle of a week: the days that are over, and
// those before the first trip, are neither planned nor asked about.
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
    expect(plan.meals.every((m) => (m.kind === 'skipped') === m.date < trip)).toBe(true);
    // Nobody has a snack in their day, and no target is missed by a day without a plan.
    expect(plan.meals.filter((m) => m.slot === 'snack')).toEqual([]);
    expect(dayTotals(s, plan, trip)).toHaveLength(2);
    if (trip > WEEK) expect(dayTotals(s, plan, WEEK)).toEqual([]);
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
});

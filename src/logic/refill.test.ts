// privacy: sample-data
import { describe, expect, it } from 'vitest';
import { ingredients } from '../data/ingredients/index.ts';
import { recipes } from '../data/recipes/index.ts';
import type { Person, Slot, WeekPlan } from '../domain/types.ts';
import { buildWeek } from './build.ts';
import { refill } from './eat-out/refill.ts';
import { look } from './eat-out/situation.ts';
import { guestShare } from './nutrition.ts';
import { createPortioner } from './portions.ts';
import { weekInput } from './test/inputs.ts';
import { couple, dayAt } from './test/outings.ts';

describe('guests who come to another pot', () => {
  const given = (plan: WeekPlan, batchId: string): number => {
    const { scale } = plan.batches.find((batch) => batch.id === batchId)!;
    return [
      ...plan.meals.filter((meal) => meal.batchId === batchId).map((meal) => meal.share!),
      ...plan.guests.filter((guest) => guest.batchId === batchId).map((guest) => guestShare(guest, scale)),
    ].reduce((sum, share) => sum + share, 0);
  };
  /** Somebody is out on the last day; guests are moved to a pot that this does not concern. */
  const moved = (people: Person[], slot: Slot) => {
    const input = weekInput(3, people, { recipes, ingredients });
    const built = buildWeek(input);
    const plan = 'plan' in built ? built.plan : built.closest;
    const host = plan.meals.find((meal) => meal.date === dayAt(2) && meal.slot === slot)!;
    const before = plan.batches.find((batch) => batch.id === host.batchId)!;
    const out = {
      who: ['person-a'],
      date: dayAt(6),
      slots: ['dinner' as const],
      as: 'eatenOut' as const,
      kcalAssumed: {},
    };
    const situation = look(plan, out, input);
    const variant = {
      batches: situation.batches,
      meals: situation.meals,
      gaps: [],
      guests: [{ date: dayAt(2), slot, batchId: before.id, servings: 2 }],
      gone: null,
    };
    const portioner = createPortioner(people, recipes, ingredients);
    const { plan: after } = refill(situation, variant, portioner, false, 'near');
    return { before, after, batch: after.batches.find((one) => one.id === before.id)! };
  };

  it('get a larger pot', () => {
    const { before, after, batch } = moved(couple(), 'dinner');
    expect(batch.scale).toBeGreaterThan(before.scale + 0.5);
    expect(given(after, batch.id)).toBeCloseTo(1, 2);
  });

  it('get a larger pot of a dish of every day too', () => {
    const usual = { breakfast: { recipeId: 'haferbrei-apfel-walnuss', servings: 1 } };
    const { before, after, batch } = moved(couple({ usual }, { usual }), 'breakfast');
    expect(batch.recipeId).toBe('haferbrei-apfel-walnuss');
    expect(batch.scale).toBeGreaterThan(before.scale + 0.5);
    expect(given(after, batch.id)).toBeCloseTo(1, 2);
  });
});

import { describe, expect, it } from 'vitest';
import type { WeekPlan } from '../domain/types.ts';
import { guestShare } from '../logic/nutrition.ts';
import { cookingOf, withCooking } from './cooking.ts';

const meal = (personId: string, date: string, share: number) => ({
  personId,
  date,
  slot: 'dinner' as const,
  kind: 'batch' as const,
  batchId: 'pot',
  share,
});
const plan = (shares: number[], servings = 0, scale = 2): WeekPlan => ({
  id: 'plan',
  weekStart: '2027-01-04',
  shoppingDay: '2027-01-04',
  batches: [{ id: 'pot', recipeId: 'dish', scale, cookDate: '2027-01-04' }],
  meals: shares.map((share, at) => meal(`person-${at}`, '2027-01-04', share)),
  guests: servings ? [{ date: '2027-01-04', slot: 'dinner', batchId: 'pot', servings }] : [],
});
const shares = (of: WeekPlan) => of.meals.map((m) => Math.round(m.share! * 1000) / 1000);
const handedOut = (of: WeekPlan) =>
  of.meals.reduce((sum, m) => sum + (m.kind === 'batch' ? m.share! : 0), 0) +
  of.guests.reduce((sum, g) => sum + guestShare(g, of.batches[0]!.scale), 0);
const recorded = (of: WeekPlan) => cookingOf(of, 'pot')!;
const shown = (of: WeekPlan, cooking = recorded(of)) => withCooking(of, 'pot', cooking);

describe('the record of a cooking', () => {
  it('holds all that the plan shows of the pot', () => {
    const one = plan([0.3, 0.4], 1);
    const products = { swaps: { mince: 'tofu' }, swapsFor: '1:ab', ordinary: ['yoghurt'] };
    one.batches[0] = { ...one.batches[0]!, ...products };
    one.meals[1] = { ...one.meals[1]!, without: ['feta'] } as never;
    expect(cookingOf(one, 'pot', ['person-2|2027-01-03|dinner'])).toEqual({
      recipe: 'dish',
      date: '2027-01-04',
      scale: 2,
      swaps: { mince: 'tofu' },
      swapsFor: '1:ab',
      ordinary: ['yoghurt'],
      meals: { 'person-0|2027-01-04|dinner': 0.3, 'person-1|2027-01-04|dinner': 0.4 },
      without: { 'person-1|2027-01-04|dinner': ['feta'] },
      guests: { '2027-01-04|dinner': 1 },
      skipped: ['person-2|2027-01-03|dinner'],
    });
  });

  it('gives guests first and the household what is left', () => {
    // Two guests are half of a pot for four servings.
    const over = shown(plan([0.5, 0.25], 2));
    expect(shares(over)).toEqual([0.333, 0.167]);
    expect(over.guests[0]!.servings).toBe(2);
    expect(handedOut(over)).toBeCloseTo(1, 9);
  });

  it('gives a newcomer nothing where only a rounding error of the pot is left', () => {
    // 0.7 + 0.2 + 0.1 is a hair under 1.
    const cooking = recorded(plan([0.7, 0.2, 0.1]));
    expect(shown(plan([0.7, 0.2, 0.1, 0.25]), cooking).meals[3]!.share).toBe(0);
  });

  it('gives the household nothing of a pot that the guests eat up', () => {
    const over = shown(plan([0.5], 6));
    expect(shares(over)).toEqual([0]);
    expect(over.guests[0]!.servings).toBe(4);
  });

  it('is what the plan shows later, whatever the rows say', () => {
    const cooking = recorded(plan([0.3, 0.4], 1));
    const other = plan([0.5, 0.5], 3, 3);
    other.batches[0] = { id: 'pot', recipeId: 'soup', scale: 3, cookDate: '2027-01-06', swaps: { a: 'b' } };
    other.meals[0] = { ...other.meals[0]!, without: ['leek'] } as never;
    const later = shown(other, cooking);
    expect(later.batches[0]).toEqual({
      id: 'pot',
      recipeId: 'dish',
      scale: 2,
      cookDate: '2027-01-04',
      cooked: true,
      marked: Object.keys(cooking.meals),
    });
    expect(shares(later)).toEqual([0.3, 0.4]);
    expect(later.meals[0]).not.toHaveProperty('without');
    expect(later.guests[0]!.servings).toBe(1);
  });

  it('keeps the products as they were cooked, the ordinary ones too', () => {
    const one = plan([0.5]);
    one.batches[0] = { ...one.batches[0]!, ordinary: ['yoghurt'] };
    const cooking = recorded(one);
    expect(shown(plan([0.5]), cooking).batches[0]!.ordinary).toEqual(['yoghurt']);
    const versioned = plan([0.5]);
    versioned.batches[0] = { ...versioned.batches[0]!, ordinary: ['cream'], swaps: { a: 'b' } };
    expect(shown(versioned, cooking).batches[0]!.ordinary).toEqual(['yoghurt']);
    expect(shown(versioned, recorded(plan([0.5]))).batches[0]).not.toHaveProperty('ordinary');
  });

  it('leaves it to the meal row who eats of the pot', () => {
    const cooking = recorded(plan([0.3, 0.4]));
    const now = plan([0.3, 0.4]);
    now.meals[1] = { ...now.meals[1]!, kind: 'eatenOut' as never };
    const later = shown(now, cooking);
    expect(later.meals[1]).toEqual(now.meals[1]);
    expect(later.meals[0]!.share).toBe(0.3);
  });

  it('gives who it does not know what is left, at most what they ask', () => {
    const cooking = recorded(plan([0.3, 0.4]));
    // One more than the record knows: 0.3 are left.
    expect(shares(shown(plan([0.3, 0.4, 0.2]), cooking))).toEqual([0.3, 0.4, 0.2]);
    expect(shares(shown(plan([0.3, 0.4, 0.6]), cooking))).toEqual([0.3, 0.4, 0.3]);
    const guests = shown(plan([0.3, 0.4], 4), cooking);
    expect(guests.guests[0]!.servings).toBeCloseTo(1.2, 9);
    expect(handedOut(guests)).toBeCloseTo(1, 9);
  });

  it('gives what somebody no longer eats to who comes new', () => {
    const cooking = recorded(plan([0.5, 0.5]));
    const now = plan([0.5, 0.5, 0.5]);
    now.meals.splice(1, 1);
    expect(shares(shown(now, cooking))).toEqual([0.5, 0.5]);
  });
});

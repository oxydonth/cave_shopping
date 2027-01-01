import { describe, expect, it } from 'vitest';
import type { WeekPlan } from '../domain/types.ts';
import { buildWeek } from '../logic/build.ts';
import { randomInput } from '../logic/test/households.ts';
import { runs } from '../logic/test/random-week.ts';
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
    expect(cookingOf(one, 'pot')).toEqual({
      recipe: 'dish',
      date: '2027-01-04',
      scale: 2,
      swaps: { mince: 'tofu' },
      swapsFor: '1:ab',
      ordinary: ['yoghurt'],
      meals: { 'person-0|2027-01-04|dinner': 0.3, 'person-1|2027-01-04|dinner': 0.4 },
      without: { 'person-1|2027-01-04|dinner': ['feta'] },
      guests: { '2027-01-04|dinner': 1 },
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
      // One guest was cooked for and three are entered. The meal rows are of another dish.
      short: ['2027-01-04|dinner'],
      invited: { '2027-01-04|dinner': 3 },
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

  it('names who gets clearly less than was planned, guests and household alike', () => {
    const cooking = recorded(plan([0.3, 0.4]));
    const short = (rows: WeekPlan) => shown(rows, cooking).batches[0]!.short;
    // 0.3 of the pot are left for six guests: 1.2 of 6 servings.
    expect(short(plan([0.3, 0.4], 6))).toEqual(['2027-01-04|dinner']);
    expect(shown(plan([0.3, 0.4], 6), cooking).batches[0]!.invited).toEqual({ '2027-01-04|dinner': 6 });
    // Somebody new who was to get 1.6 servings and gets 1.2 has a quarter less.
    expect(short(plan([0.3, 0.4, 0.4]))).toEqual(['person-2|2027-01-04|dinner']);
    // A sixth less is not worth a word, and neither is a pot that holds all.
    expect(short(plan([0.3, 0.4, 0.36]))).toBeUndefined();
    expect(short(plan([0.3, 0.4], 1))).toBeUndefined();
    // Nor what a solver's sum misses by.
    expect(short(plan([0.3, 0.4, 0.2000001, 0.1]))).toBeUndefined();
  });

  it('says nothing where what nobody takes of the pot makes up for it', () => {
    const cooking = recorded(plan([0.2, 0.2, 0.6]));
    // The third eats out after all, and another phone planned their part for the others.
    expect(shown(plan([0.5, 0.5]), cooking).batches[0]).not.toHaveProperty('short');
    // Planned for more than the pot holds: half of it is missing, and a quarter each is too much.
    expect(shown(plan([0.8, 0.8]), cooking).batches[0]!.short).toEqual([
      'person-0|2027-01-04|dinner',
      'person-1|2027-01-04|dinner',
    ]);
  });

  it('does not hold what was planned of another dish against the pot that was cooked', () => {
    const cooking = recorded(plan([0.3, 0.4]));
    // Without knowing of the cooking, another dish of more servings each was planned for them.
    const swapped = plan([0.4, 0.5], 0, 3);
    swapped.batches[0] = { ...swapped.batches[0]!, recipeId: 'soup' };
    expect(shown(swapped, cooking).batches[0]).not.toHaveProperty('short');
    // Of the same dish that is more than they were cooked.
    expect(shown(plan([0.4, 0.5], 0, 3), cooking).batches[0]!.short).toHaveLength(2);
  });

  it('says it too where the cooking itself had to cut', () => {
    // Six servings for guests and two for the household of a pot for four.
    expect(shown(plan([0.5], 6)).batches[0]!.short).toEqual([
      'person-0|2027-01-04|dinner',
      '2027-01-04|dinner',
    ]);
  });

  it('lets guests be fewer after the cooking, which leaves their part to others', () => {
    // Six were planned for a pot for four: the record has four servings for them.
    const cooking = recorded(plan([], 6));
    const five = shown(plan([], 5), cooking);
    expect(five.guests[0]!.servings).toBe(4);
    expect(five.batches[0]!.invited).toEqual({ '2027-01-04|dinner': 5 });
    // Four of five is a fifth less, and no less than that.
    expect(five.batches[0]).not.toHaveProperty('short');
    const two = shown(plan([0.5], 2), cooking);
    expect(two.guests[0]!.servings).toBe(2);
    expect(two.meals[0]!.share).toBe(0.5);
    expect(two.batches[0]).not.toHaveProperty('invited');
  });

  it('says nothing of a short pot for rounding, over random weeks with guests', () => {
    let pots = 0;
    for (let seed = 1; seed <= runs(20); seed++) {
      const built = buildWeek(randomInput(seed));
      if (!('plan' in built)) continue;
      // Shares as a store with four places would give them back, and a sum that misses by that.
      const meals = built.plan.meals.map((m) =>
        m.share === undefined ? m : { ...m, share: Math.round(m.share * 1e4) / 1e4 },
      );
      for (const { id } of built.plan.batches) {
        const cooked = withCooking({ ...built.plan, meals }, id, cookingOf(built.plan, id)!);
        const pot = cooked.batches.find((b) => b.id === id)!;
        expect(pot, `seed ${seed}`).not.toHaveProperty('short');
        pots++;
      }
    }
    expect(pots).toBeGreaterThan(50);
  });

  it('gives what somebody no longer eats to who comes new', () => {
    const cooking = recorded(plan([0.5, 0.5]));
    const now = plan([0.5, 0.5, 0.5]);
    now.meals.splice(1, 1);
    expect(shares(shown(now, cooking))).toEqual([0.5, 0.5]);
  });
});

import { describe, expect, it } from 'vitest';
import type { Lot, Move } from '../../domain/types.ts';
import { createFakePort, FAKE_TODAY } from '../fake/index.tsx';
import { weekInput } from '../week/index.ts';
import { boughtActions, frozenThisWeek, planningStock, searchItems } from './inventory.ts';
import { mealKey } from './logic.ts';
import { planAt } from './plans.ts';
import { swapCandidates } from './swapCandidates.ts';

const s = createFakePort().getSnapshot();
const plan = planAt(s, FAKE_TODAY)!;

describe('the shared stand-ins', () => {
  it('leaves for new dishes only what the week does not need', () => {
    const free = planningStock(plan, [], s.stock, s.recipes, s.ingredients, FAKE_TODAY);
    const grams = (list: typeof s.stock) => list.reduce((a, i) => a + i.grams, 0);
    expect(grams(free)).toBeLessThan(grams(s.stock));
  });

  it('enters one lot per bought pack', () => {
    const item = { ...s.list[0]!, checked: true, checkedPacks: [{ grams: 500, count: 2 }] };
    expect(boughtActions([item], s.ingredients, FAKE_TODAY)).toHaveLength(2);
  });

  it('counts the room in the freezer, three times the weight for bread', () => {
    const fixed = { gotOn: FAKE_TODAY, place: 'freezer' as const, movedOn: null };
    const lot = { id: 'l', ingredientId: 'bread', ...fixed } as Lot;
    const move = { lotId: 'l', kind: 'add', ref: 'r', op: 'o', grams: 100, stamp: '1' } as Move;
    expect(frozenThisWeek([lot], [move], [], s.ingredients, FAKE_TODAY)).toBe(300);
  });

  it('counts the room of a pack again whose taking out was undone', () => {
    const fixed = { gotOn: FAKE_TODAY, place: 'freezer' as const, movedOn: null };
    const lot = { id: 'l', ingredientId: 'bread', ...fixed } as Lot;
    const move = { lotId: 'l', kind: 'add', ref: 'r', op: 'o', grams: 100, stamp: '1' } as Move;
    const out = { ...move, kind: 'use', ref: `thawed|${FAKE_TODAY}|l`, grams: 0, stamp: '2' } as Move;
    const room = (taken: Move) => frozenThisWeek([lot], [move, taken], [], s.ingredients, FAKE_TODAY);
    expect(room(out)).toBe(0);
    expect(room({ ...out, deleted: true })).toBe(300);
  });

  it('finds a food by its German name', () => {
    expect(searchItems('möhre', s.ingredients, {}, [])).toEqual([{ ingredientId: 'carrot' }]);
  });

  it('keeps past days when the week is built again', () => {
    const input = weekInput(s, FAKE_TODAY, plan.weekStart, { plan });
    expect(input.keep.meals.some((m) => m.date < FAKE_TODAY)).toBe(true);
    // The whole stock, and every kept meal has its batch, cooked or not.
    expect(input.stock).toBe(s.stock);
    const unmarked = createFakePort('yesterday').getSnapshot();
    const again = weekInput(unmarked, FAKE_TODAY, plan.weekStart, { plan: unmarked.plans[0]! });
    const ids = new Set(again.keep.batches.map((b) => b.id));
    expect(again.keep.meals.every((m) => m.kind !== 'batch' || ids.has(m.batchId!))).toBe(true);
    expect(ids.size).toBeGreaterThan(0);
    expect(input.id).toBe(plan.id);
  });

  it('swaps the dish of one batch for dishes that fit', () => {
    const meal = plan.meals.find((m) => m.date === FAKE_TODAY && m.slot === 'dinner')!;
    const old = plan.batches.find((b) => b.id === meal.batchId)!.recipeId;
    const { candidates } = swapCandidates({ snapshot: s, plan, mealKey: mealKey(meal), today: FAKE_TODAY });
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.recipeId).not.toBe(old);
      expect(c.plan.batches.find((b) => b.id === meal.batchId)!.recipeId).toBe(c.recipeId);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { LACTOSE_GROUPS, MILK_ANSWERS, MILK_CHOICE, milkRules } from './milk.ts';

describe('the answer about milk', () => {
  it('is not asked for yet, so an empty one means everything and blocks nothing', () => {
    expect(MILK_CHOICE).toBe(false);
    for (const empty of [null, undefined]) expect(milkRules(empty, null)).toEqual({ answered: true });
  });

  it('is read carefully while it is empty, once it is asked for', () => {
    expect(milkRules(null, null, true)).toEqual({ lactoseFree: { fine: [] }, answered: false });
    // Ticks without an answer count for nothing.
    expect(milkRules(null, ['butter'], true).lactoseFree).toEqual({ fine: [] });
  });

  it.each([true, false])('means the same whether the question shows or not (%s)', (asked) => {
    expect(milkRules('all', null, asked)).toEqual({ answered: true });
    expect(milkRules('none', null, asked)).toEqual({ noMilk: true, answered: true });
    expect(milkRules('lactoseFree', [], asked)).toEqual({ lactoseFree: { fine: [] }, answered: true });
    expect(milkRules('lactoseFree', null, asked)).toEqual({ lactoseFree: { fine: [] }, answered: true });
  });

  it('keeps the ticks in one order, each once, and only the known ones', () => {
    expect(milkRules('lactoseFree', ['hidden', 'new', 'butter', 'hidden']).lactoseFree).toEqual({
      fine: ['butter', 'hidden'],
    });
  });

  it('takes ticks only with "Lactose-free is fine"', () => {
    for (const milk of ['all', 'none']) expect(milkRules(milk, ['butter']).lactoseFree).toBeUndefined();
  });

  it('reads a word it does not know as the strictest answer', () => {
    expect(milkRules('something-new', null)).toEqual({ noMilk: true, answered: true });
  });

  it('has the words that the database allows', () => {
    expect(MILK_ANSWERS).toEqual(['all', 'lactoseFree', 'none']);
    expect(LACTOSE_GROUPS).toEqual(['butter', 'ripened', 'hidden']);
  });
});

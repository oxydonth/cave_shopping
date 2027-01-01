import { describe, expect, it } from 'vitest';
import { ingredients } from '../../data/ingredients/index.ts';
import assumed from './assumed.json' with { type: 'json' };

describe('the starting estimates', () => {
  it('hold one marked estimate for every food, and no other', () => {
    expect(assumed.map((p) => p.ingredientId).sort()).toEqual([...ingredients.keys()].sort());
    expect(assumed.filter((p) => p.quality !== 'assumed' || p.count !== 0)).toEqual([]);
    expect(assumed.filter((p) => !Number.isInteger(p.centsPerKg) || p.centsPerKg <= 0)).toEqual([]);
  });
});

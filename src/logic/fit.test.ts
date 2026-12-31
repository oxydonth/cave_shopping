import { describe, expect, it } from 'vitest';
import type { Avoid, Ingredient, Person } from '../domain/types.ts';
import { allowedFor, fitFor, recipeLabels } from './fit.ts';
import { FOODS, dish, food, person } from './test/mini.ts';

const never = (ingredientId: string): Avoid => ({ what: { ingredientId }, when: 'always' });
const notRaw = (ingredientId: string): Avoid => ({ what: { ingredientId }, when: 'raw' });
const notCooked = (ingredientId: string): Avoid => ({ what: { ingredientId }, when: 'cooked' });
const who = (more: Partial<Person>) => person('person-a', more);

const stew = dish(
  'stew',
  ['dinner'],
  [
    ['mince', 200],
    ['rice', 150],
    ['onion', 100],
    ['carrot', 100],
    ['carrot', 80, 'rp'],
    ['yoghurt', 100, 'rp'],
  ],
);

describe('fitFor', () => {
  it.each([
    ['nothing avoided', [], true, []],
    ['raw carrot: the sticks go, the sauce stays', [notRaw('carrot')], true, ['carrot']],
    ['cooked carrot: it is in the sauce', [notCooked('carrot')], false, []],
    ['any carrot', [never('carrot')], false, []],
    ['raw onion: here it is cooked', [notRaw('onion')], true, []],
    ['two items on the plate', [notRaw('carrot'), never('yoghurt')], true, ['carrot', 'yoghurt']],
    ['a food that is not in it', [never('fish')], true, []],
  ] as [string, Avoid[], boolean, string[]][])('%s', (_name, avoids, fits, without) => {
    const fit = fitFor(stew, who({ avoids }), FOODS);
    expect(fit.fits).toBe(fits);
    expect(fit.without).toEqual(without);
    expect(allowedFor(stew, who({ avoids }), FOODS)).toBe(fits);
  });

  it('says which food is in the way', () => {
    expect(fitFor(stew, who({ avoids: [never('onion'), notRaw('carrot')] }), FOODS)).toEqual({
      fits: false,
      without: [],
      because: [{ ingredientId: 'onion' }],
    });
  });

  it('avoids a family, also a variety added later', () => {
    const avoids: Avoid[] = [{ what: { family: 'onion' }, when: 'always' }];
    const salad = dish(
      'salad',
      ['lunch'],
      [
        ['rice', 100],
        ['red-onion', 20, 'rp'],
        ['shallot', 20, 'rp'],
      ],
    );
    const more = new Map<string, Ingredient>([
      ...FOODS,
      ['shallot', food('shallot', 'produce', [40, 1], [30, 7], [100], { family: 'onion' })],
    ]);
    expect(fitFor(salad, who({ avoids }), more).without).toEqual(['red-onion', 'shallot']);
    expect(fitFor(stew, who({ avoids }), more).fits).toBe(false);
  });

  it('does not mistake a food without a family for one', () => {
    const avoids: Avoid[] = [{ what: { family: 'beef' }, when: 'always' }];
    expect(fitFor(dish('d', ['lunch'], [['rice', 100]]), who({ avoids }), FOODS).fits).toBe(true);
  });

  it('excludes the whole dish for a label, also when it is only on the plate', () => {
    expect(recipeLabels(stew, FOODS)).toEqual(['meat', 'lactose']);
    expect(fitFor(stew, who({ excludedLabels: ['lactose'] }), FOODS)).toEqual({
      fits: false,
      without: [],
      because: [{ label: 'lactose' }],
    });
  });

  it('excludes a dish by its root, without a reason', () => {
    const version = { ...stew, id: 'stew-v2', rootId: 'stew' };
    const fit = fitFor(version, who({ excludedRecipes: ['stew'] }), FOODS);
    expect(fit).toEqual({ fits: false, without: [], because: [] });
  });

  it('gives up a dish that would lose more than half of its calories', () => {
    // Bread 100 g: 250 kcal. Yoghurt 400 g: 240 kcal, 49%; 420 g: 252 kcal, 50.2%.
    const bowl = (grams: number) =>
      dish(
        'bowl',
        ['breakfast'],
        [
          ['bread', 100],
          ['yoghurt', grams, 'rp'],
        ],
      );
    expect(fitFor(bowl(400), who({ avoids: [never('yoghurt')] }), FOODS).without).toEqual(['yoghurt']);
    expect(fitFor(bowl(420), who({ avoids: [never('yoghurt')] }), FOODS)).toEqual({
      fits: false,
      without: [],
      because: [{ ingredientId: 'yoghurt' }],
    });
  });
});

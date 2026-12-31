// The exported data against the contract types.
import { describe, expect, it } from 'vitest';
import type { Ingredient } from '../../domain/types.ts';
import { recipes } from '../recipes/index.ts';
import { checkIngredient, checkVersion } from './check.ts';
import data from './ingredients.json' with { type: 'json' };
import { AISLES, attribution, FAMILIES, INGREDIENT_IDS, ingredients } from './index.ts';

// A JSON file has no literal types, so widen them before the compiler compares.
type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends readonly (infer Item)[]
        ? Widen<Item>[]
        : { [Key in keyof T]: Widen<T[Key]> };
const typed: Widen<Ingredient>[] = data.ingredients;

describe('the generated ingredients', () => {
  it('are one per id, under their own id', () => {
    expect([...ingredients.keys()].sort()).toEqual([...INGREDIENT_IDS].sort());
    expect(typed).toHaveLength(INGREDIENT_IDS.length);
    for (const [id, ingredient] of ingredients) expect(ingredient.id).toBe(id);
  });

  it('keep to the closed lists and pass the check', () => {
    const aisles: string[] = AISLES.map((aisle) => aisle.id);
    const families: string[] = FAMILIES.map((family) => family.id);
    for (const ingredient of ingredients.values()) {
      const { id, aisle, family, source } = ingredient;
      expect(aisles, id).toContain(aisle);
      if (family !== undefined) expect(families, id).toContain(family);
      expect(['bls', 'label', 'other'], id).toContain(source.kind);
      expect(
        checkIngredient(ingredient, { quality: 'published' }).filter((f) => f.rule === 'shape'),
        id,
      ).toEqual([]);
    }
  });

  it('hold the lactose-free versions with the values of the ordinary food', () => {
    const versions = [...ingredients.values()].filter((i) => i.versionOf);
    expect(versions).toHaveLength(12);
    for (const version of versions) {
      const ordinary = ingredients.get(version.versionOf!)!;
      const { id, name, per100g, labels, family } = version;
      expect(checkVersion(version, ingredients), id).toEqual([]);
      expect(name).not.toEqual(ordinary.name);
      expect({ per100g, labels, family }, id).toEqual({
        per100g: ordinary.per100g,
        labels: ordinary.labels,
        family: ordinary.family,
      });
      expect(version.lactose, id).toBe('free');
    }
  });

  it('keep versions out of the built-in dishes: only a pot is given one', () => {
    for (const recipe of recipes.values())
      for (const { ingredientId } of recipe.items)
        expect(ingredients.get(ingredientId)?.versionOf, recipe.id).toBeUndefined();
  });

  it('name the publisher of the values', () => {
    expect(data.attribution).toBe(attribution);
    expect(attribution).toContain('Max Rubner-Institut');
    expect(attribution).toContain('https://creativecommons.org/licenses/by/4.0/');
  });
});

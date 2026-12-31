import { describe, expect, it } from 'vitest';
import { expected } from '../test/expected.ts';
import { renderRecipe } from './render.ts';

describe('renderRecipe', () => {
  it('writes titles, items with marks, minutes and leftovers, and no steps', () => {
    const text = renderRecipe('kartoffelsuppe', expected['kartoffelsuppe']!);
    const recipe = JSON.parse(
      text.slice(text.indexOf('{', text.indexOf('default')), text.lastIndexOf('}') + 1),
    );
    expect(recipe).toMatchObject({ id: 'kartoffelsuppe', steps: [], minutes: { active: 20, total: 45 } });
    expect(recipe.items).toContainEqual({ ingredientId: 'sour-cream', grams: 60, raw: true, plate: true });
    expect(recipe.leftovers).toEqual({ days: 3, freezable: false });
    expect(recipe).not.toHaveProperty('band');
  });
});

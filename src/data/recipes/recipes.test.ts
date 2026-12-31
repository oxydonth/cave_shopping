// The recipe files against the rules and the table.
import { describe, expect, it } from 'vitest';
import { checkRecipe, CLASSES, RULES, WORDS_EN } from './check.ts';
import type { RecipeRuleName } from './check.ts';
import { recipes } from './index.ts';
import { allowed, expected } from './test/expected.ts';
import { foods } from './test/foods.ts';

/** Need nutrition values, which come with step 5 of WP-3. */
const NEEDS_VALUES: RecipeRuleName[] = ['band', 'pieces', 'plateWeight', 'plateCore'];
const only = (Object.keys(RULES) as RecipeRuleName[]).filter((rule) => !NEEDS_VALUES.includes(rule));
const ctx = { ingredients: foods, words: WORDS_EN, classes: CLASSES, expected };
const all = [...recipes.values()];

describe('recipes', () => {
  it.skip(`skipped, not passed, until there are nutrition values: ${NEEDS_VALUES.join(', ')}`);

  it('pass every rule, or have the reason in the table', () => {
    const wrong = all.flatMap((recipe) =>
      checkRecipe(recipe, ctx, { only }).filter(
        (f) =>
          !(
            (f.level === 'warning' || f.rule === 'rawMissing') &&
            allowed[f.recipeId]?.some((a) => a.rule === f.rule)
          ),
      ),
    );
    expect(wrong).toEqual([]);
  });

  it('have no reason in the table that nothing needs', () => {
    const stale = Object.entries(allowed).flatMap(([id, list]) => {
      const recipe = recipes.get(id);
      const found = recipe ? checkRecipe(recipe, ctx, { only }).map((f) => f.rule) : [];
      return list
        .filter((a) => !NEEDS_VALUES.includes(a.rule) && (!a.reason || !found.includes(a.rule)))
        .map((a) => `${id} ${a.rule}`);
    });
    expect(stale).toEqual([]);
  });

  it('hold the foods of their row and lie in its folder', () => {
    const files = Object.keys(import.meta.glob(['./german/*.ts', './persian/*.ts', './quick/*.ts']));
    for (const path of files) {
      const [, folder, id] = path.split(/[/]/);
      expect(expected[id!.slice(0, -3)]?.folder, path).toBe(folder);
    }
    for (const recipe of all) {
      const row = expected[recipe.id]!;
      expect(recipe.items.map((i) => i.ingredientId).sort(), recipe.id).toEqual(
        row.items.map(([id]) => id).sort(),
      );
      expect(recipe.cuisine, recipe.id).toBe(row.cuisine);
      expect(recipe.cookEarly, recipe.id).toBe(row.cookEarly);
      expect(recipe.prepAhead?.hours, recipe.id).toBe(row.prepAheadHours);
      if (recipe.prepAhead) expect(recipe.prepAhead.text, recipe.id).not.toBe('');
    }
  });
});

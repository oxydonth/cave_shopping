// Which dishes a person can eat, and what they go without.
import type { Avoid, Id, Ingredient, Label, Person, Recipe } from '../domain/types.ts';
import { LABELS, WITHOUT_MAX } from './limits.ts';
import { batchItems, dishId, getIngredient } from './nutrition.ts';

type Ingredients = ReadonlyMap<Id, Ingredient>;
type Row = Recipe['items'][number];

export interface Fit {
  fits: boolean;
  /** Items added on the plate that this person leaves out. Empty if the dish does not fit. */
  without: Id[];
  /** Why the dish does not fit. Empty if it fits, or if only the recipe itself is excluded. */
  because: { ingredientId?: Id; label?: Label }[];
}

export function recipeLabels(recipe: Recipe, ingredients: Ingredients): Label[] {
  const found = new Set(recipe.items.flatMap((row) => getIngredient(ingredients, row.ingredientId).labels));
  return LABELS.filter((label) => found.has(label));
}

function isAvoided(row: Row, ingredient: Ingredient, avoids: readonly Avoid[]): boolean {
  return avoids.some(({ what, when }) => {
    const matches =
      'family' in what ? what.family === ingredient.family : what.ingredientId === row.ingredientId;
    return matches && (when === 'always' || (when === 'raw') === !!row.raw);
  });
}

export function fitFor(
  recipe: Recipe,
  person: Pick<Person, 'excludedLabels' | 'excludedRecipes' | 'avoids'>,
  ingredients: Ingredients,
): Fit {
  // An exclusion is stored for the dish; one stored for a single version counts as well.
  const excluded =
    person.excludedRecipes.includes(dishId(recipe)) || person.excludedRecipes.includes(recipe.id);
  const labels = recipeLabels(recipe, ingredients).filter((label) => person.excludedLabels.includes(label));

  const without = new Set<Id>();
  const cookedIn = new Set<Id>();
  let kcal = 0;
  let kcalWithout = 0;
  for (const item of batchItems(recipe, 1, ingredients)) {
    const ingredient = getIngredient(ingredients, item.ingredientId);
    const itemKcal = (ingredient.per100g.kcal * item.grams) / 100;
    kcal += itemKcal;
    if (!isAvoided(item, ingredient, person.avoids)) continue;
    if (item.plate) {
      without.add(item.ingredientId);
      kcalWithout += itemKcal;
    } else cookedIn.add(item.ingredientId);
  }
  const tooMuch = kcalWithout > WITHOUT_MAX * kcal;
  if (!excluded && labels.length === 0 && cookedIn.size === 0 && !tooMuch)
    return { fits: true, without: [...without], because: [] };

  const foods = tooMuch ? new Set([...cookedIn, ...without]) : cookedIn;
  return {
    fits: false,
    without: [],
    because: [...labels.map((label) => ({ label })), ...[...foods].map((ingredientId) => ({ ingredientId }))],
  };
}

export function allowedFor(
  recipe: Recipe,
  person: Pick<Person, 'excludedLabels' | 'excludedRecipes' | 'avoids'>,
  ingredients: Ingredients,
): boolean {
  return fitFor(recipe, person, ingredients).fits;
}

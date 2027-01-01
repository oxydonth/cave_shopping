// Which dishes a person can eat, and what they go without.
import type { Avoid, Id, Ingredient, Label, Person, Recipe, Swaps } from '../domain/types.ts';
import { LABELS, WITHOUT_MAX } from './limits.ts';
import { batchItems, dishId, getIngredient } from './nutrition.ts';
import { potRecipe, recipeFood, type PotRow } from './pot.ts';

type Ingredients = ReadonlyMap<Id, Ingredient>;
type Row = Pick<PotRow, 'ingredientId' | 'insteadOf' | 'raw' | 'plate'>;
export type Eater = Pick<Person, 'excludedLabels' | 'excludedRecipes' | 'avoids' | 'lactoseFree'>;

export interface Fit {
  fits: boolean;
  /**
   * Items added on the plate that this person leaves out, named as in the recipe. Empty if the dish does
   * not fit.
   */
  without: Id[];
  /** Why the dish does not fit. Empty if it fits, or if only the recipe itself is excluded. */
  because: { ingredientId?: Id; label?: Label }[];
  /** Foods with little lactose that the person has not ticked: "Check the pack". Missing if there are none. */
  checkPack?: Id[];
}

/** Of the foods that this phone knows; whether it knows all of them says `isKnown`. */
export function recipeLabels(recipe: Recipe, ingredients: Ingredients, swaps?: Swaps): Label[] {
  const { items } = potRecipe(recipe, swaps);
  const found = new Set(items.flatMap((row) => ingredients.get(row.ingredientId)?.labels ?? []));
  return LABELS.filter((label) => found.has(label));
}

/** A food avoided by its id includes its versions. */
export function isAvoided(row: Pick<Row, 'raw'>, food: Ingredient, avoids: readonly Avoid[]): boolean {
  return avoids.some(({ what, when }) => {
    const matches =
      'family' in what
        ? what.family === food.family
        : what.ingredientId === food.id || what.ingredientId === food.versionOf;
    return matches && (when === 'always' || (when === 'raw') === !!row.raw);
  });
}

// ---------------------------------------------------------------- lactose

const NO_ROWS: PotRow[] = [];
const versions = new WeakMap<Ingredients, ReadonlyMap<Id, Ingredient>>();

/** The lactose-free product that takes the place of this food. */
export function versionFor({ id }: Ingredient, ingredients: Ingredients): Ingredient | undefined {
  let known = versions.get(ingredients);
  if (!known) {
    const found = new Map<Id, Ingredient>();
    for (const food of ingredients.values()) {
      const { versionOf } = food;
      if (versionOf === undefined || food.lactose !== 'free' || food.retired) continue;
      const other = found.get(versionOf)?.id;
      const builtIn = `${versionOf}-lactose-free`;
      // Of several the built-in one, else the first by id, so that all phones take the same.
      if (other === undefined || food.id === builtIn || (other !== builtIn && food.id < other))
        found.set(versionOf, food);
    }
    versions.set(ingredients, (known = found));
  }
  return known.get(id);
}

/** Holds lactose, perhaps little, and this person has not said that it is fine. */
export function needsLactoseFree(food: Ingredient, { lactoseFree }: Pick<Person, 'lactoseFree'>): boolean {
  if (!lactoseFree || !food.labels.includes('lactose') || food.lactose === 'free') return false;
  return food.lactose === undefined || !lactoseFree.fine.includes(food.lactose);
}

/**
 * The rows of a pot, as it is, that somebody who needs lactose-free food must not get. Food with little
 * lactose of which there is no version is only one to check, see `Fit.checkPack`. Of food that this phone
 * does not know nobody can say that it is fine.
 */
export function lactoseRows(
  pot: Recipe,
  person: Pick<Person, 'lactoseFree'>,
  ingredients: Ingredients,
): PotRow[] {
  if (!person.lactoseFree) return NO_ROWS;
  return pot.items.filter((row) => {
    const food = ingredients.get(row.ingredientId);
    if (!food) return true;
    if (!needsLactoseFree(food, person)) return false;
    return food.lactose === undefined || versionFor(food, ingredients) !== undefined;
  });
}

// ---------------------------------------------------------------- the dish

/**
 * Whether a person can have the dish. Food that a lactose-free version can replace fits: the pot gets
 * that one. What a certain pot really holds is `notFor`. Food that this phone does not know fits nobody.
 */
export function fitFor(recipe: Recipe, person: Eater, ingredients: Ingredients, swaps?: Swaps): Fit {
  // An exclusion is stored for the dish; one stored for a single version counts as well.
  const excluded =
    person.excludedRecipes.includes(dishId(recipe)) || person.excludedRecipes.includes(recipe.id);
  const labels = recipeLabels(recipe, ingredients, swaps).filter((label) =>
    person.excludedLabels.includes(label),
  );

  const unknown = potRecipe(recipe, swaps).items.filter((row) => !ingredients.has(row.ingredientId));
  if (unknown.length > 0) {
    const foods = [...new Set(unknown.map((row) => row.ingredientId))];
    const because = [
      ...labels.map((label) => ({ label })),
      ...foods.map((ingredientId) => ({ ingredientId })),
    ];
    return { fits: false, without: [], because };
  }

  /** What is in the pot, by what the recipe calls it. */
  const without = new Map<Id, Id>();
  const cookedIn = new Set<Id>();
  const checkPack = new Set<Id>();
  let kcal = 0;
  let kcalWithout = 0;
  for (const item of batchItems(recipe, 1, ingredients, swaps)) {
    const ingredient = getIngredient(ingredients, item.ingredientId);
    const itemKcal = (ingredient.per100g.kcal * item.grams) / 100;
    kcal += itemKcal;
    const isToReplace = needsLactoseFree(ingredient, person);
    const hasVersion = isToReplace && versionFor(ingredient, ingredients) !== undefined;
    const isLactose = isToReplace && !hasVersion && ingredient.lactose === undefined;
    if (!isLactose && !isAvoided(item, ingredient, person.avoids)) {
      if (isToReplace && !hasVersion) checkPack.add(item.ingredientId);
      continue;
    }
    if (item.plate) {
      without.set(recipeFood(item), item.ingredientId);
      kcalWithout += itemKcal;
    } else cookedIn.add(item.ingredientId);
  }
  const tooMuch = kcalWithout > WITHOUT_MAX * kcal;
  if (!excluded && labels.length === 0 && cookedIn.size === 0 && !tooMuch)
    return {
      fits: true,
      without: [...without.keys()],
      because: [],
      ...(checkPack.size > 0 && { checkPack: [...checkPack] }),
    };

  const foods = tooMuch ? new Set([...cookedIn, ...without.values()]) : cookedIn;
  return {
    fits: false,
    without: [],
    because: [...labels.map((label) => ({ label })), ...[...foods].map((ingredientId) => ({ ingredientId }))],
  };
}

/** Whether a label or the dish itself is excluded: never served, not even from a pot that is ready. */
export function isExcluded(
  recipe: Recipe,
  { excludedLabels, excludedRecipes }: Pick<Person, 'excludedLabels' | 'excludedRecipes'>,
  ingredients: Ingredients,
): boolean {
  return !fitFor(recipe, { excludedLabels, excludedRecipes, avoids: [] }, ingredients).fits;
}

/**
 * What stays off the plate of somebody who eats from a pot that is ready, even if it holds avoided food;
 * named as in the recipe.
 */
export function leftOffPlate(
  pot: Recipe,
  person: Pick<Person, 'avoids' | 'lactoseFree'>,
  ingredients: Ingredients,
): Id[] {
  const lactose = lactoseRows(pot, person, ingredients);
  const rows = pot.items.filter(
    (row) =>
      row.plate &&
      (isAvoided(row, getIngredient(ingredients, row.ingredientId), person.avoids) || lactose.includes(row)),
  );
  return [...new Set(rows.map(recipeFood))];
}

/** What a person goes without at a meal from this pot. `isReady`: nothing in it can be changed any more. */
export function withoutFrom(
  pot: Recipe,
  person: Eater,
  ingredients: Ingredients,
  isReady: boolean,
  fit: Fit = fitFor(pot, person, ingredients),
): Id[] {
  if (!fit.fits && isReady) return leftOffPlate(pot, person, ingredients);
  if (!person.lactoseFree) return fit.without;
  const lactose = lactoseRows(pot, person, ingredients).filter((row) => row.plate);
  return lactose.length === 0 ? fit.without : [...new Set([...fit.without, ...lactose.map(recipeFood)])];
}

/** Whether a person can eat from a pot whose food is chosen already. */
export const canEatFrom = (pot: Recipe, person: Eater, ingredients: Ingredients): boolean =>
  fitFor(pot, person, ingredients).fits && lactoseRows(pot, person, ingredients).every((row) => row.plate);

/**
 * The foods really in this pot, or kept portion, that the person must not get; `[]` = fine. Of food added
 * on the plate only what holds lactose or an excluded label: what is merely avoided is left off. Food that
 * this phone does not know is named too, for everybody.
 */
export function notFor(
  recipe: Recipe,
  swaps: Swaps | undefined,
  person: Eater,
  ingredients: Ingredients,
): Id[] {
  const pot = potRecipe(recipe, swaps);
  const lactose = lactoseRows(pot, person, ingredients);
  const rows = pot.items.filter((row) => {
    const food = ingredients.get(row.ingredientId);
    return (
      !food ||
      lactose.includes(row) ||
      food.labels.some((label) => person.excludedLabels.includes(label)) ||
      (!row.plate && isAvoided(row, food, person.avoids))
    );
  });
  return [...new Set(rows.map((row) => row.ingredientId))];
}

export function allowedFor(recipe: Recipe, person: Eater, ingredients: Ingredients): boolean {
  return fitFor(recipe, person, ingredients).fits;
}

// How amounts are written, in the list of foods and inside the steps.
import type { Id, Ingredient, Recipe } from '../../domain/types.ts';
import { formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import type { CookItem } from '../model/logic.ts';
import { stepNames, stepParts } from '../model/recipeView.ts';
import styles from './recipe.module.css';

/** `formatWeight` rounds to whole grams, which would make a pinch of saffron "0 g". */
export const amountText = (grams: number): string =>
  grams >= 4.95
    ? formatWeight(grams)
    : t('ui.recipe.grams', { g: Math.max(0.1, Math.round(grams * 10) / 10) });

export const pieceText = (pieces: number): string =>
  tn('ui.recipe.pieces', pieces, { count: Math.round(pieces * 100) / 100 });

const nameOf = (ingredient: Ingredient | undefined, id: Id) =>
  ingredient ? (getLang() === 'de' ? ingredient.name.de : ingredient.name.en) : id;

/** A swapped food (a lactose-free version) still answers to the recipe's placeholder. */
const ownId = (item: CookItem & { insteadOf?: Id }) => item.insteadOf ?? item.ingredientId;

/** The steps of a dish, each with its amounts written where the food is named. */
export function stepsOf(
  recipe: Recipe | undefined,
  items: readonly CookItem[],
  ingredients: ReadonlyMap<Id, Ingredient>,
) {
  if (!recipe) return [];
  const names = stepNames(
    new Map(
      recipe.items.map(({ ingredientId }) => {
        const used = items.find((item) => ownId(item) === ingredientId)?.ingredientId ?? ingredientId;
        return [ingredientId, nameOf(ingredients.get(used), used)];
      }),
    ),
  );
  const lang = getLang() === 'de' ? 'de' : 'en';
  return recipe.steps.map((step) =>
    stepParts(step).map((part, n) => {
      if (typeof part === 'string') return part;
      const same = items.filter((item) => ownId(item) === part.ingredientId);
      const grams = same.reduce((sum, item) => sum + item.grams, 0) * part.factor;
      const pieces = same.reduce((sum, item) => sum + (item.pieces ?? 0), 0) * part.factor;
      return (
        <span key={n}>
          <bdi lang={lang}>{names.get(part.ingredientId) ?? part.ingredientId}</bdi>{' '}
          <strong className={styles.amount}>
            {!same.length
              ? t('ui.recipe.leftOut')
              : pieces
                ? `(${pieceText(pieces)}, ${amountText(grams)})`
                : `(${amountText(grams)})`}
          </strong>
        </span>
      );
    }),
  );
}

// Example only (step 2c): amounts always from `itemsForBatch`.
import { useLocation, useParams } from 'react-router';
import { formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { DishName, LinkButton, ProductName, Row, Rows, Screen, StateView } from '../base/index.ts';
import { batchItems, itemsForBatch } from '../model/logic.ts';
import { cookPath } from '../paths.ts';
import { useSnapshot } from '../port.ts';

export function RecipeScreen() {
  const { id } = useParams();
  const batchId = new URLSearchParams(useLocation().search).get('batch');
  const s = useSnapshot((snapshot) => snapshot);
  const recipe = s.recipes.get(id ?? '');
  const plan = s.plans.find((p) => p.batches.some((b) => b.id === batchId));
  if (!recipe) {
    return (
      <Screen title={t('ui.recipe.title')} back="/week">
        <StateView text={t('ui.recipe.unknown')} />
      </Screen>
    );
  }
  const items =
    plan && batchId
      ? itemsForBatch(plan, batchId, s.recipes, s.ingredients)
      : batchItems(recipe, 1, s.ingredients);
  return (
    <Screen
      title={<DishName recipe={recipe} />}
      back="/week"
      actions={
        batchId && (
          <LinkButton variant="main" to={cookPath(batchId)}>
            {t('ui.recipe.start')}
          </LinkButton>
        )
      }
    >
      <Rows>
        {items.map((item) => (
          <Row
            key={`${item.ingredientId}-${item.group}`}
            title={<ProductName ingredient={s.ingredients.get(item.ingredientId)} translate />}
            value={formatWeight(item.grams)}
          />
        ))}
      </Rows>
    </Screen>
  );
}

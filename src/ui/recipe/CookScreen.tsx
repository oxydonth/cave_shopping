// Example only (step 2c).
import { useParams } from 'react-router';
import { t } from '../../i18n/index.ts';
import { LinkButton, Screen } from '../base/index.ts';
import { weighPath } from '../paths.ts';
import { useSnapshot } from '../port.ts';
import { MarkCooked } from './MarkCooked.tsx';

export function CookScreen() {
  const { batchId = '' } = useParams();
  const recipe = useSnapshot((s) =>
    s.recipes.get(s.plans.flatMap((p) => p.batches).find((b) => b.id === batchId)?.recipeId ?? ''),
  );
  return (
    <Screen
      title={t('ui.recipe.cooking')}
      back="/week"
      actions={
        <LinkButton variant="main" to={weighPath(batchId)}>
          {t('ui.recipe.weigh')}
        </LinkButton>
      }
    >
      <ol>
        {recipe?.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <MarkCooked batchId={batchId} />
    </Screen>
  );
}

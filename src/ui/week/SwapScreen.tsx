// Example only (step 2b): reading what `swapPath` put into the address.
import { useLocation } from 'react-router';
import { t } from '../../i18n/index.ts';
import { DishName, Row, Rows, Screen } from '../base/index.ts';
import { useSnapshot } from '../port.ts';

export function SwapScreen() {
  // Not `useSearchParams`: it puts a web address into the release, which the build check refuses.
  const params = new URLSearchParams(useLocation().search);
  const recipes = useSnapshot((s) => [...s.recipes.values()]);
  return (
    <Screen title={t('ui.week.swap')} back="/week">
      <p>{params.get('meal')}</p>
      <Rows>
        {recipes.map((recipe) => (
          <Row key={recipe.id} title={<DishName recipe={recipe} />} />
        ))}
      </Rows>
    </Screen>
  );
}

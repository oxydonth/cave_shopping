// Dishes a person never wants planned; they are hidden on the page of the dish.
import type { Person } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Button, Row, Rows, StateView } from '../base/index.ts';
import { dishId } from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import { useSnapshot } from '../port.ts';
import type { Step } from './save.tsx';

export function HiddenDishes({ person, onSave }: { person: Person; onSave: (step: Step) => void }) {
  const recipes = useSnapshot((s) => s.recipes);
  if (person.excludedRecipes.length === 0) return <StateView text={t('ui.settings.hiddenNone')} />;
  return (
    <Rows>
      {person.excludedRecipes.map((id) => {
        const recipe = [...recipes.values()].findLast((r) => dishId(r) === id);
        const title = recipe ? dishTitle(recipe) : t('ui.settings.dishGone');
        const rest = person.excludedRecipes.filter((other) => other !== id);
        return (
          <Row
            key={id}
            title={title}
            end={
              <Button
                aria-label={t('ui.settings.hiddenShow', { dish: title })}
                onClick={() =>
                  onSave({ kind: 'savePerson', id: person.id, patch: { excludedRecipes: rest } })
                }
              >
                {t('ui.settings.hiddenShowShort')}
              </Button>
            }
          />
        );
      })}
    </Rows>
  );
}

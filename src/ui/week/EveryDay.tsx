// "Every day" in the sheet of a breakfast, lunch or snack, and "Stop".
import type { Person } from '../../domain/types.ts';
import { formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button } from '../base/index.ts';
import { dishId } from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import { isUsualSlot, leftForOthers } from '../model/usual.ts';
import type { DayRow, Portion } from '../model/weekView.ts';
import { usePort, useSnapshot } from '../port.ts';
import { save as store } from './savePlan.ts';
import styles from './week.module.css';

export function EveryDay({ row }: { row: DayRow }) {
  const port = usePort();
  const s = useSnapshot((snapshot) => snapshot);
  const { slot, recipe, batch } = row;
  if (!recipe || !batch || !isUsualSlot(slot)) return null;
  const root = dishId(recipe);

  const set = async (person: Person, portion: Portion, on: boolean) => {
    const usual = { ...person.usual };
    if (on) {
      // The portion shown, in servings of the recipe.
      const servings = Math.round((portion.meal.share ?? 0) * batch.scale * 200) / 100;
      usual[slot] = { recipeId: root, servings };
    } else delete usual[slot];
    const message = on ? 'ui.week.everyDaySet' : 'ui.week.everyDayStopped';
    const said = t(message, { name: portion.name, dish: dishTitle(recipe) });
    await store(port, { kind: 'savePerson', id: person.id, patch: { usual } }, said);
  };

  return row.people.map((portion) => {
    const person = s.people.find((p) => p.id === portion.id)!;
    const on = person.usual[slot]?.recipeId === root;
    const left = on ? leftForOthers(s.recipes, s.ingredients, person) : null;
    return (
      <div key={person.id} className={styles.stack}>
        <Button onClick={() => void set(person, portion, !on)}>
          {t(on ? 'ui.week.everyDayStop' : 'ui.week.everyDay', { name: portion.name })}
        </Button>
        {left !== null && (
          <p className={styles.muted}>
            {t('ui.week.everyDayLeft', { name: portion.name, kcal: formatKcal(left) })}
          </p>
        )}
      </div>
    );
  });
}

// A dish with its amounts and steps: opened from a meal for that pot, else for 2 servings.
import { useLocation, useParams } from 'react-router';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { formatDate, formatMinutes } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Card, DishName, LinkButton, Screen, StateView } from '../base/index.ts';
import { CheckPack, NotFor, TookOrdinary } from '../foods/index.ts';
import { personName } from '../model/names.ts';
import { cookPath, weighPath } from '../paths.ts';
import { stepsOf } from './Amounts.tsx';
import { Ingredients, nameList } from './Ingredients.tsx';
import styles from './recipe.module.css';
import { useDish } from './useDish.ts';

export function RecipeScreen() {
  const { id = '' } = useParams();
  const batchId = new URLSearchParams(useLocation().search).get('batch');
  const { s, recipe, items, batch, meals, guests, check } = useDish(id, batchId);
  const steps = stepsOf(recipe, items, s.ingredients);
  if (!recipe) {
    return (
      <Screen title={t('ui.recipe.title')} back="/week">
        <StateView text={t('ui.recipe.unknown')} />
      </Screen>
    );
  }
  const eaters = [...new Set(meals.map((m) => m.personId))].map((who) => personName(s.profiles, who));
  const servings = guests.reduce((sum, g) => sum + g.servings, 0);

  return (
    <Screen
      title={<DishName recipe={recipe} />}
      back="/week"
      actions={
        batch && (
          <LinkButton variant="main" to={batch.cooked ? weighPath(batch.id) : cookPath(batch.id)}>
            {batch.cooked ? t('ui.recipe.portions') : t('ui.recipe.start')}
          </LinkButton>
        )
      }
    >
      <NotFor batchId={batch?.id} />
      <TookOrdinary batchId={batch?.id} />
      <CheckPack foods={check} />
      <div className={styles.facts}>
        <p>
          {t('ui.recipe.times', {
            active: formatMinutes(recipe.minutes.active),
            total: formatMinutes(recipe.minutes.total),
          })}
        </p>
        <p>
          {batch && meals.length === 0
            ? t('ui.recipe.forDay', { day: formatDate(batch.cookDate, 'weekday') })
            : batch
              ? t('ui.recipe.forPlan', {
                  day: formatDate(batch.cookDate, 'weekday'),
                  who: nameList(eaters),
                  plates: tn('ui.recipe.plates', meals.length),
                })
              : t('ui.recipe.forTwo')}
        </p>
        {servings > 0 && <p>{tn('ui.recipe.guests', servings)}</p>}
        {batchId && !batch && <p>{t('ui.recipe.notPlanned')}</p>}
      </div>
      {recipe.prepAhead && (
        <Card title={tn('ui.recipe.ahead', recipe.prepAhead.hours)}>
          <p>{recipe.prepAhead.text}</p>
        </Card>
      )}
      <Ingredients items={items} meals={meals} profiles={s.profiles} ingredients={s.ingredients} />
      <section className={styles.section}>
        <h2>{t('ui.recipe.steps')}</h2>
        <ol className={styles.plainSteps} lang="en">
          {steps.map((step, n) => (
            <li key={n}>{step}</li>
          ))}
        </ol>
      </section>
      <SlotPanels place="RecipeActions" props={{ recipeId: recipe.id }} />
    </Screen>
  );
}

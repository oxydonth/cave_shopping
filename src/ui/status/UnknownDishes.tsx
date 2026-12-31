// A dish that this phone does not know: which one, what may be missing, and that nobody
// can say here whether somebody must not eat it.
import { formatDate } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Card, DishName, Row, Rows } from '../base/index.ts';
import type { UnknownMeal } from '../model/unknown.ts';
import { swapPath } from '../paths.ts';
import { inSentence } from '../week/names.ts';
import styles from './status.module.css';

/** "Allergens unknown", wherever the dish is shown; `food`: also what may be missing. */
export function UnknownNote({ food = false }: { food?: boolean }) {
  return (
    <>
      <strong className={styles.careful}>{t('ui.status.unknownAllergens')}</strong>
      {food && <span className={styles.block}>{t('ui.status.unknownFood')}</span>}
    </>
  );
}

const when = ({ date, slot }: UnknownMeal) =>
  t('ui.week.mealWhen', { day: formatDate(date, 'weekday'), slot: inSentence(t(`ui.week.${slot}`)) });

/** `swap`: each leads to other dishes for its meals. */
export function UnknownDishes({ meals, swap }: { meals: readonly UnknownMeal[]; swap?: boolean }) {
  if (meals.length === 0) return null;
  return (
    <Card title={tn('ui.status.unknown', meals.length)}>
      <Rows>
        {meals.map((meal) => (
          <Row
            key={meal.batchId}
            title={when(meal)}
            detail={
              <>
                {meal.recipe && <DishName recipe={meal.recipe} />}
                {swap && <span className={styles.block}>{t('ui.week.swap')}</span>}
              </>
            }
            {...(swap && { to: swapPath({ mealKey: meal.mealKey }) })}
          />
        ))}
      </Rows>
      <p>
        <UnknownNote food />
      </p>
      <p>{t('ui.status.unknownHelp')}</p>
    </Card>
  );
}

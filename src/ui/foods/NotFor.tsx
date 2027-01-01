// "Careful: not for Robin (Gluten)": wherever a planned dish is shown that a person must
// not eat, until it is swapped, planned again or the rule is gone.
import type { Id } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { DishName, Row, Rows } from '../base/index.ts';
import { useAffected, type AffectedMeal } from '../model/affected.ts';
import { diffDays } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { swapPath } from '../paths.ts';
import { useSnapshot, useToday, type Snapshot } from '../port.ts';
import styles from './foods.module.css';
import { labelName } from './rules.ts';

function sentencesFor(s: Snapshot, { meal, because, leaveOut, otherRecipe }: AffectedMeal): string[] {
  const name = personName(s.profiles, meal.personId);
  const food = (id: Id) => s.ingredients.get(id)?.name[getLang() === 'de' ? 'de' : 'en'] ?? id;
  const other = otherRecipe ? [t('ui.foods.otherRecipe')] : [];
  if (leaveOut.length)
    return [...other, t('ui.foods.leaveOut', { name, what: leaveOut.map(food).join(', ') })];
  const what = because.map((b) => (b.label ? labelName(b.label) : food(b.ingredientId!)));
  if (what.length) return [...other, t('ui.foods.notFor', { name, what: [...new Set(what)].join(', ') })];
  return otherRecipe ? other : [t('ui.foods.hiddenBy', { name })];
}

const sentences = (s: Snapshot, affected: AffectedMeal[]) => [
  ...new Set(affected.flatMap((a) => sentencesFor(s, a))),
];

/** For one pot, or for the meals of one row. Nothing while everybody may eat it. */
export function NotFor({ batchId, meals }: { batchId?: Id | undefined; meals?: readonly string[] }) {
  const s = useSnapshot((snapshot) => snapshot);
  const affected = useAffected(true).filter((a) => a.batch.id === batchId || meals?.includes(a.key));
  return sentences(s, affected).map((text) => (
    <strong key={text} className={styles.careful}>
      {text}
    </strong>
  ));
}

/** The dishes to change, each with its meals. A cooked one can no longer be swapped. */
export function AffectedDishes({ affected }: { affected: AffectedMeal[] }) {
  const s = useSnapshot((snapshot) => snapshot);
  const today = useToday();
  const pots = [...new Set(affected.map((a) => a.batch.id))];
  const when = ({ meal: { date, slot } }: AffectedMeal) =>
    `${formatDate(date, diffDays(today, date) < 7 ? 'weekday' : 'day')} (${t(`ui.settings.slot.${slot}`)})`;
  return (
    <Rows label={t('ui.foods.affected')}>
      {pots.map((id) => {
        const meals = affected.filter((a) => a.batch.id === id);
        const { batch, recipe, key } = meals[0]!;
        return (
          <Row
            key={batch.id}
            title={<DishName recipe={recipe} />}
            detail={
              <>
                <span className={styles.line}>{[...new Set(meals.map(when))].join(', ')}</span>
                {sentences(s, meals).map((text) => (
                  <strong key={text} className={styles.careful}>
                    {text}
                  </strong>
                ))}
                <span className={styles.line}>
                  {batch.cooked ? t('ui.foods.affectedCooked') : t('ui.foods.affectedSwap')}
                </span>
              </>
            }
            {...(!batch.cooked && { to: swapPath({ mealKey: key }) })}
          />
        );
      })}
    </Rows>
  );
}

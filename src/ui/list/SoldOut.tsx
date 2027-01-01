// "Only the ordinary one there?": first what that would mean, in plain sentences, then the choices.
// None is chosen beforehand, and only the last one changes a pot (docs/plans/lactose-free.md).
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import type { DateStr, Id, Meal } from '../../domain/types.ts';
import { Button, LinkButton } from '../base/index.ts';
import { diffDays, mealKey } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import { consequences } from '../model/ordinary.ts';
import { swapPath } from '../paths.ts';
import { useSnapshot, useToday } from '../port.ts';
import styles from './list.module.css';

export function SoldOut({
  version,
  onLeave,
  onTake,
}: {
  version: Id;
  onLeave: () => void;
  onTake: () => void;
}) {
  const s = useSnapshot((snapshot) => snapshot);
  const today = useToday();
  const found = consequences(s, version, today);
  const named = s.ingredients.get(s.ingredients.get(version)?.versionOf ?? '')?.name;
  // Within the sentence: English writes food small, German large.
  const food = getLang() === 'de' ? named?.de : named?.en.toLowerCase();
  const dayName = (date: DateStr) => formatDate(date, diffDays(today, date) < 7 ? 'weekday' : 'day');
  const name = (person: Id) => personName(s.profiles, person);
  const names = (meals: Meal[]) => meals.map((m) => name(m.personId)).join(', ');
  return (
    <>
      {found.map(({ pot, days, notFor, leftOff }) => (
        <p key={pot.batch.id}>
          {t('ui.list.thenHas', {
            dish: dishTitle(pot.recipe),
            day: days.map(dayName).join(', '),
            food: food ?? '',
          })}
          {notFor.length > 0 && (
            <>
              {' '}
              <strong>{t('ui.list.thenNotFor', { names: names(notFor) })}</strong>
            </>
          )}
          {leftOff.length > 0 && (
            <>
              {' '}
              <strong>{t('ui.list.thenLeftOff', { names: names(leftOff) })}</strong>
            </>
          )}
        </p>
      ))}
      <p>{t('ui.list.thenAll')}</p>
      <div className={styles.choices}>
        <Button onClick={onLeave}>{t('ui.list.lookElsewhere')}</Button>
        {found.map(
          ({ pot, days, meal }) =>
            meal && (
              <LinkButton key={pot.batch.id} to={swapPath({ mealKey: mealKey(meal) })}>
                {t('ui.list.otherDish', { day: dayName(days[0]!), dish: dishTitle(pot.recipe) })}
              </LinkButton>
            ),
        )}
        {found.flatMap(({ notFor }) =>
          notFor.map((meal) => (
            <LinkButton
              key={mealKey(meal)}
              to={swapPath({ mealKey: mealKey(meal), eaters: [meal.personId] })}
            >
              {t('ui.list.otherForOne', { name: name(meal.personId), day: dayName(meal.date) })}
            </LinkButton>
          )),
        )}
        <Button onClick={onTake}>{t('ui.list.takeOrdinary')}</Button>
      </div>
    </>
  );
}

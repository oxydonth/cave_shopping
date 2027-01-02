// "Only the ordinary one there?": first what that would mean, in plain sentences, then the choices.
// None is chosen beforehand, and only "take the ordinary one" changes a pot (docs/plans/lactose-free.md).
import { Link } from 'react-router';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import type { DateStr, Id, Meal } from '../../domain/types.ts';
import { Button } from '../base/index.ts';
import { mealKey } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import { consequences, sentenceDay } from '../model/ordinary.ts';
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
  const dayName = (date: DateStr) => sentenceDay(date, today);
  const name = (person: Id) => personName(s.profiles, person);
  const names = (meals: Meal[]) => meals.map((m) => name(m.personId)).join(', ');
  const swap = (meal: Meal, eaters?: Id[]) =>
    swapPath({ mealKey: mealKey(meal), soldOut: version, ...(eaters && { eaters }) });
  return (
    <>
      <p>{t('ui.list.ifTaken')}</p>
      {found.map(({ pot, days, meal, notFor, leftOff }) => (
        <div key={pot.batch.id} className={styles.consequence}>
          <p>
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
          {meal && (
            <Link to={swap(meal)}>
              {t('ui.list.otherDish', { day: dayName(days[0]!), dish: dishTitle(pot.recipe) })}
            </Link>
          )}
          {notFor.map((one) => (
            <Link key={mealKey(one)} to={swap(one, [one.personId])}>
              {t('ui.list.otherForOne', { name: name(one.personId), day: dayName(one.date) })}
            </Link>
          ))}
        </div>
      ))}
      <p>{t('ui.list.thenAll')}</p>
      <div className={styles.choices}>
        <Button onClick={onLeave}>{t('ui.list.lookElsewhere')}</Button>
        <Button onClick={onTake}>{t('ui.list.takeOrdinary')}</Button>
      </div>
    </>
  );
}

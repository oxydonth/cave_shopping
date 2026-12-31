// Each plate of the day, large; what else comes out of the pots as a list below.
import type { Id, Ingredient, Meal, PersonProfile, Slot } from '../../domain/types.ts';
import { formatDate, formatPercent, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { ProductName, Row, Rows } from '../base/index.ts';
import { mealKey, type CookItem } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { round5, type GuestPlates } from '../model/recipeView.ts';
import { amountText, groupName } from '../recipe/index.ts';
import styles from './weigh.module.css';

export interface Weighed {
  group: string | null;
  /** `null`: not on the scale, so the plates show percentages. */
  net: number | null;
}

const slotName = (slot: Slot) => t(`ui.weigh.slot.${slot}`);

/** What a share is of each pot, and of all of them together if all were weighed. */
function portion(share: number, pots: readonly Weighed[]) {
  const parts = pots.map(({ group, net }) => ({
    group,
    text: net === null ? formatPercent(share) : formatWeight(round5(net * share)),
  }));
  // The sum of the parts as shown, so that the plate adds up.
  const total = pots.every((p) => p.net !== null)
    ? formatWeight(pots.reduce((sum, p) => sum + round5(p.net! * share), 0))
    : null;
  const short =
    total ??
    (pots.length === 1 ? parts[0]!.text : parts.map((p) => `${groupName(p.group)} ${p.text}`).join(' · '));
  return { parts, total, short };
}

export function Plates({
  meals,
  guests,
  day,
  pots,
  items,
  me,
  profiles,
  ingredients,
}: {
  meals: readonly Meal[];
  guests: readonly GuestPlates[];
  day: string | null;
  pots: readonly Weighed[];
  items: readonly CookItem[];
  me: Id | null;
  profiles: readonly PersonProfile[];
  ingredients: ReadonlyMap<Id, Ingredient>;
}) {
  // The signed-in person first.
  const today = meals
    .filter((m) => m.date === day)
    .sort((a, b) => Number(b.personId === me) - Number(a.personId === me));
  const later = meals.filter((m) => m.date !== day);
  const garnishes = items.filter((i) => i.plate);
  // Guests added on both phones can ask for more than the pot until the week is solved again.
  const all = [...meals.map((m) => m.share ?? 0), ...guests.map((g) => g.share)].reduce((a, b) => a + b, 0);
  const fit = all > 1 ? 1 / all : 1;
  const rest = 1 - all * fit;

  return (
    <>
      {!day && <p>{t('ui.weigh.noPlates')}</p>}
      {day && (
        <section className={styles.section}>
          <h2>{t('ui.weigh.plates', { day: formatDate(day, 'weekday') })}</h2>
          <ul className={styles.plates}>
            {today.map((meal) => {
              const { parts, total, short } = portion((meal.share ?? 0) * fit, pots);
              const own = today.filter((m) => m.personId === meal.personId).length > 1;
              const key = mealKey(meal);
              return (
                <li key={key} className={`${styles.plate} ${meal.personId === me ? styles.mine : ''}`}>
                  <h3>
                    {personName(profiles, meal.personId)}
                    {own && <span className={styles.slot}> · {slotName(meal.slot)}</span>}
                  </h3>
                  {(total !== null || pots.length === 1) && <p className={styles.big}>{short}</p>}
                  {pots.length > 1 && (
                    <ul className={styles.parts}>
                      {parts.map((part) => (
                        <li key={part.group}>
                          <span>{groupName(part.group)}</span> <span>{part.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {garnishes.length > 0 && (
                    <ul className={styles.parts}>
                      {garnishes.map((item) => {
                        const grams = item.plate?.find((p) => p.mealKey === key)?.grams;
                        return (
                          <li key={item.ingredientId}>
                            <span>
                              + <ProductName ingredient={ingredients.get(item.ingredientId)} />
                            </span>{' '}
                            <span>{grams === undefined ? t('ui.weigh.without') : amountText(grams)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {(later.length > 0 || guests.length > 0 || rest > 0.005) && (
        <section className={styles.section}>
          <h2>{t('ui.weigh.later')}</h2>
          <Rows>
            {guests.map((guest) => (
              <Row
                key={`${guest.date}-${guest.slot}`}
                title={tn('ui.weigh.guests', guest.servings, {
                  day: `${formatDate(guest.date, 'weekday')} ${slotName(guest.slot)}`,
                })}
                value={portion(guest.share * fit, pots).short}
              />
            ))}
            {later.map((meal) => (
              <Row
                key={mealKey(meal)}
                title={t('ui.weigh.meal', {
                  who: personName(profiles, meal.personId),
                  day: formatDate(meal.date, 'weekday'),
                  slot: slotName(meal.slot),
                })}
                value={portion((meal.share ?? 0) * fit, pots).short}
              />
            ))}
            {rest > 0.005 && <Row title={t('ui.weigh.rest')} value={portion(rest, pots).short} />}
          </Rows>
        </section>
      )}
    </>
  );
}

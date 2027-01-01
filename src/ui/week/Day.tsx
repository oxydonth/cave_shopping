// One day of the week: closed, its dinner and both calorie sums; open, every meal.
import { useId } from 'react';
import type { DateStr, WeekPlan } from '../../domain/types.ts';
import { formatDate, formatKcal, formatNumber, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Badge, DishName, Row, Rows } from '../base/index.ts';
import { EatOutButton } from '../eating-out/index.ts';
import { NotFor } from '../foods/index.ts';
import { addDays, mealKey } from '../model/logic.ts';
import { dayRows, dayTotals, mainDish, type DayRow, type DayTotal } from '../model/weekView.ts';
import { useSnapshot } from '../port.ts';
import { UnknownNote } from '../status/index.ts';
import { foodNames } from './names.ts';
import styles from './week.module.css';

/** The first person of the household in one colour, the second in the other; always with the name. */
export function useColour(): (personId: string) => string {
  const first = useSnapshot((s) => s.people[0]?.id);
  return (personId) => (personId === first ? styles.personA! : styles.personB!);
}

export function Totals({ totals }: { totals: DayTotal[] }) {
  const colour = useColour();
  return (
    <ul className={styles.totals}>
      {totals.map((total) => (
        <li key={total.id} className={`${colour(total.id)} ${total.me ? styles.me : ''}`}>
          {total.more
            ? t('ui.week.moreThan', { name: total.name, kcal: formatKcal(total.kcal) })
            : t(total.off > 0 ? 'ui.week.over' : total.off < 0 ? 'ui.week.under' : 'ui.week.onTarget', {
                name: total.name,
                kcal: formatKcal(total.kcal),
                off: formatNumber(Math.round(Math.abs(total.off))),
              })}
        </li>
      ))}
    </ul>
  );
}

export function dishOrState(row: DayRow) {
  if (row.recipe) return <DishName recipe={row.recipe} />;
  if (row.unknown)
    return row.unknown.name ? <DishName recipe={row.unknown.name} /> : t('ui.status.unknownDish');
  if (row.missing) return t('ui.week.chooseOrOut');
  if (row.kind === 'eatenOut') return t('ui.week.eatingOut');
  return t(row.kind === 'skipped' ? 'ui.week.skipped' : 'ui.week.noDish');
}

/** What is said where a cooked pot is too small for a meal. */
export const potShortWords = (row: DayRow) =>
  t(row.guests > 0 ? 'ui.week.potShortGuests' : 'ui.week.potShort');

/** `coming`: its day is not over, so something can still be done where a pot is short. */
function MealRow({ row, coming, onClick }: { row: DayRow; coming: boolean; onClick: () => void }) {
  const ingredients = useSnapshot((s) => s.ingredients);
  const colour = useColour();
  const without = row.people.filter((p) => p.without.length > 0);
  const badges = [
    row.cooked && t('ui.week.cooked'),
    row.leftovers && t('ui.week.leftovers'),
    row.guests > 0 && tn('ui.week.guests', row.guests),
  ].filter((b) => typeof b === 'string');
  return (
    <Row
      onClick={onClick}
      title={
        // `data-meals`: where the focus returns to after a swap.
        <span data-meals={row.people.map((p) => mealKey(p.meal)).join(' ')}>
          <span className={styles.slot}>
            {t(`ui.week.${row.slot}`)}
            {!row.all && row.people.map((p) => ` · ${p.name}`).join('')}
          </span>
          {dishOrState(row)}
        </span>
      }
      detail={
        row.kind !== 'skipped' &&
        !row.missing && (
          <>
            <NotFor meals={row.people.map((p) => mealKey(p.meal))} />
            {row.unknown && <UnknownNote food={!row.cooked && !row.leftovers} />}
            <span className={styles.portions}>
              {row.people.map((p) => (
                <span key={p.id} className={p.me ? styles.me : undefined}>
                  {row.all && <span className={colour(p.id)}>{p.name} </span>}
                  {row.unknown ? t('ui.week.kcalUnknown') : formatKcal(p.kcal)}
                  {p.grams !== undefined && ` · ${formatWeight(p.grams)}`}
                </span>
              ))}
            </span>
            {row.short && coming && <span className={styles.line}>{potShortWords(row)}</span>}
            {without.map((p) => (
              <span key={p.id} className={styles.line}>
                {t(row.all ? 'ui.week.personWithout' : 'ui.week.without', {
                  name: p.name,
                  food: foodNames(ingredients, p.without),
                })}
              </span>
            ))}
          </>
        )
      }
      badges={badges.length > 0 && badges.map((b) => <Badge key={b}>{b}</Badge>)}
    />
  );
}

export function Day({
  plan,
  date,
  today,
  open,
  onToggle,
  onMeal,
}: {
  plan: WeekPlan;
  date: DateStr;
  today: DateStr;
  open: boolean;
  onToggle: () => void;
  onMeal: (mealKey: string) => void;
}) {
  const s = useSnapshot((snapshot) => snapshot);
  const colour = useColour();
  const id = useId();
  const rows = dayRows(s, plan, date);
  const totals = dayTotals(s, plan, date);
  const weekday = formatDate(date, 'weekday');
  // What to do the evening before: soaking and the like.
  const prep =
    date < today
      ? []
      : plan.batches
          .filter((b) => b.cookDate === addDays(date, 1) && !b.cooked)
          .flatMap((b) => s.recipes.get(b.recipeId)?.prepAhead?.text ?? []);
  return (
    <section className={styles.day} aria-labelledby={id} data-date={date}>
      <div className={styles.dayHead}>
        <h2 id={id}>
          <button type="button" className={styles.dayButton} aria-expanded={open} onClick={onToggle}>
            <span className={styles.dayName}>
              <span aria-hidden="true" className={styles.mark}>
                {open ? '▾' : '▸'}
              </span>
              {date === today ? t('ui.week.today', { day: weekday }) : weekday}{' '}
              <span className={styles.date}>{formatDate(date, 'day')}</span>
            </span>
            {!open && (
              <>
                <span className={styles.line}>
                  {mainDish(rows).map((row, n) => (
                    <span key={row.key}>
                      {n > 0 && ' · '}
                      {dishOrState(row)}
                    </span>
                  ))}
                </span>
                <span className={styles.summary}>
                  {totals.map((total) => (
                    <span key={total.id} className={total.me ? styles.me : undefined}>
                      <span className={colour(total.id)}>{total.name}</span>{' '}
                      {total.more
                        ? t('ui.week.kcalMore', { kcal: formatKcal(total.kcal) })
                        : formatKcal(total.kcal)}
                    </span>
                  ))}
                </span>
              </>
            )}
          </button>
        </h2>
        {date >= today && <EatOutButton date={date} dayId={id} onMeal={onMeal} />}
      </div>
      {open && (
        <>
          <Rows>
            {rows.map((row) => (
              <MealRow key={row.key} row={row} coming={date >= today} onClick={() => onMeal(row.key)} />
            ))}
          </Rows>
          <Totals totals={totals} />
          {prep.map((text) => (
            <p key={text} className={styles.prep}>
              {t('ui.week.prep', { text })}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

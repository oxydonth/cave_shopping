// The sheet of one dish of one day (WP-6, "Week"): the recipe, swap, guests, eat
// out or skip, mark as cooked. Past days are locked.
import { useRef, useState } from 'react';
import type { WeekPlan } from '../../domain/types.ts';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { rowId } from '../../sync/ids.ts';
import { formatDate, formatKcal, formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { LinkButton, Sheet, Stepper } from '../base/index.ts';
import { EatOutMealActions } from '../eating-out/index.ts';
import { NotFor } from '../foods/index.ts';
import { addDays, createPortioner, mealKey } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { dayRows, type DayRow } from '../model/weekView.ts';
import { recipePath, swapPath } from '../paths.ts';
import { usePort, useSnapshot, useToday, type AppPort } from '../port.ts';
import { MarkCooked } from '../recipe/index.ts';
import { UnknownNote } from '../status/index.ts';
import { dishOrState, potShortWords, useColour } from './Day.tsx';
import { EveryDay } from './EveryDay.tsx';
import { foodNames, inSentence } from './names.ts';
import { savePlan } from './savePlan.ts';
import styles from './week.module.css';

/** Guests eat of the dish of one meal, on top of the household. No bar: "minus" takes it back. */
function setGuests(port: AppPort, plan: WeekPlan, row: DayRow, today: string, servings: number) {
  const { date, slot } = row.people[0]!.meal;
  const batchId = row.batch!.id;
  const others = plan.guests.filter((g) => !(g.date === date && g.slot === slot && g.batchId === batchId));
  const next = { ...plan, guests: servings ? [...others, { date, slot, batchId, servings }] : others };
  const s = port.getSnapshot();
  const solved = createPortioner(s.planningPeople, s.recipes, s.ingredients).solve(next, { from: today });
  // Saving a week writes what differs from what is shown, and a cooked pot that is short shows less
  // than was entered: the number is written itself.
  const at = { planId: plan.id, date, slot, batchId };
  const entered = { table: 'guest_meals' as const, id: rowId('guest_meals', at), patch: { ...at, servings } };
  return savePlan(port, solved.plan, undefined, servings ? [entered] : undefined);
}

export function MealSheet({ mealKey: key, onClose }: { mealKey: string | null; onClose: () => void }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const colour = useColour();
  // Tapped and not stored yet: every tap counts, however slow the store is.
  const [wanted, setWanted] = useState<{ key: string; servings: number } | null>(null);
  const queue = useRef({ last: Promise.resolve(), open: 0 });
  // The row whose guests were changed: its stepper stays, also once a short pot is enough for them.
  const [changing, setChanging] = useState<string | null>(null);
  const date = key?.split('|')[1] ?? '';
  const plan = key ? planAt(s, date) : undefined;
  const row = plan && dayRows(s, plan, date).find((r) => r.people.some((p) => mealKey(p.meal) === key));
  if (!plan || !row) return null;

  const { recipe, batch } = row;
  const past = date < today;
  const open = !past && !row.cooked;
  // Also on a cooked pot that is too small for the guests: "fewer guests" has to be possible.
  const guestsOpen = open || (!past && ((row.short === true && row.guests > 0) || changing === row.key));
  const slot = inSentence(t(`ui.week.${row.slot}`));
  // "How was it?" stays here for three days.
  const extras = recipe && row.cooked && date <= today && date >= addDays(today, -3);
  const guests = wanted?.key === row.key ? wanted.servings : row.guests;
  const addGuests = (servings: number) => {
    setWanted({ key: row.key, servings });
    setChanging(row.key);
    const writes = queue.current;
    writes.open++;
    // One after the other, each on the plan the one before has stored.
    writes.last = writes.last.then(async () => {
      const now = port.getSnapshot();
      const latest = planAt(now, date);
      const found = latest && dayRows(now, latest, date).find((r) => r.key === row.key);
      if (latest && found?.batch) await setGuests(port, latest, found, today, servings);
      if (--writes.open === 0) setWanted(null);
    });
  };

  return (
    <Sheet
      open
      title={dishOrState(row)}
      onClose={onClose}
      footer={
        recipe &&
        batch &&
        !row.cooked &&
        batch.cookDate <= today && (
          <div className={styles.primary}>
            <MarkCooked batchId={batch.id} />
          </div>
        )
      }
    >
      <p className={styles.muted}>{t('ui.week.mealWhen', { day: formatDate(date, 'weekday'), slot })}</p>
      <NotFor meals={row.people.map((p) => mealKey(p.meal))} />
      {/* "Cooked on Monday.", with the way back. */}
      {row.cooked && batch && <MarkCooked batchId={batch.id} ask={false} />}
      {row.unknown && (
        <>
          <p>
            <UnknownNote food={!row.cooked && !past} />
          </p>
          <p className={styles.muted}>{t('ui.status.unknownHelp')}</p>
        </>
      )}
      {row.kind !== 'skipped' && !row.missing && !row.unknown && (
        <ul className={styles.totals}>
          {row.people.map((p) => (
            <li key={p.id} className={colour(p.id)}>
              {p.name}: {formatKcal(p.kcal)}
              {p.grams !== undefined && ` · ${formatWeight(p.grams)}`}
              {p.without.length > 0 &&
                `, ${t('ui.week.without', { food: foodNames(s.ingredients, p.without) })}`}
            </li>
          ))}
        </ul>
      )}
      {recipe && batch && (
        <div className={styles.pair}>
          <LinkButton to={recipePath(recipe.id, batch.id)}>{t('ui.week.recipe')}</LinkButton>
          {open && <LinkButton to={swapPath({ mealKey: row.key })}>{t('ui.week.swap')}</LinkButton>}
        </div>
      )}
      {/* Said here too: this is where the guests can be made fewer. */}
      {row.short && !past && <p>{potShortWords(row)}</p>}
      {guestsOpen && recipe && (
        <div className={styles.narrow}>
          <Stepper label={t('ui.week.guests')} value={guests} max={12} onChange={addGuests} />
        </div>
      )}
      {open && <EveryDay row={row} />}
      {open && !recipe && row.kind === 'batch' && (
        <LinkButton to={swapPath({ mealKey: row.key })}>{t('ui.week.choose')}</LinkButton>
      )}
      {extras && <SlotPanels place="MealExtras" props={{ recipeId: recipe.id, date }} />}
      {!past && <EatOutMealActions planId={plan.id} mealKey={row.key} onDone={onClose} />}
    </Sheet>
  );
}

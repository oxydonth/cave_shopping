// Swapping one dish (WP-6, "Swap"): the meals that change are named first, then
// one tap takes another dish.
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Id, WeekPlan } from '../../domain/types.ts';
import { formatDate, formatKcal, formatMinutes } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Button, DishName, Row, Rows, Screen, StateView } from '../base/index.ts';
import { diffDays, mealKey, SLOTS } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { swapCandidates, type SwapCandidate, type Swaps } from '../model/swapCandidates.ts';
import { batchById, members } from '../model/weekView.ts';
import { usePort, useSnapshot, useToday, type Snapshot } from '../port.ts';
import { foodName, foodNames, inSentence } from './names.ts';
import { rememberWeek } from './remember.ts';
import { savePlan } from './savePlan.ts';
import styles from './week.module.css';

/** "Wednesday dinner", one per meal of the dish, however many eat it. */
function mealsOf(plan: WeekPlan, batchId: Id, only: Id | undefined): string {
  const meals = plan.meals
    .filter((m) => m.batchId === batchId && (!only || m.personId === only))
    .sort((a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  return [
    ...new Set(meals.map((m) => `${formatDate(m.date, 'weekday')} ${inSentence(t(`ui.week.${m.slot}`))}`)),
  ].join(', ');
}

function Others({ others, snapshot: s }: { others: Swaps['others']; snapshot: Snapshot }) {
  const [open, setOpen] = useState(false);
  if (!others.length) return null;
  const reason = (because: Swaps['others'][number]['because']) =>
    [
      ...new Set(
        because.map((b) =>
          b.label ? t(`ui.week.label.${b.label}`) : foodName(s.ingredients, b.ingredientId!),
        ),
      ),
    ].join(', ');
  return (
    <>
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('ui.week.others')}
      </Button>
      {open && (
        <Rows label={t('ui.week.others')}>
          {others.map(({ recipeId, because, overTime }) => (
            <Row
              key={recipeId}
              title={<DishName recipe={s.recipes.get(recipeId)!} />}
              detail={
                overTime === undefined
                  ? reason(because)
                  : t('ui.week.tooLong', { time: formatMinutes(overTime) })
              }
            />
          ))}
        </Rows>
      )}
    </>
  );
}

export function SwapScreen() {
  const port = usePort();
  const today = useToday();
  const navigate = useNavigate();
  const s = useSnapshot((snapshot) => snapshot);
  // Not `useSearchParams`: it puts a web address into the release, which the build check refuses.
  const params = new URLSearchParams(useLocation().search);
  const key = params.get('meal');
  const chosen = s.recipes.get(params.get('recipe') ?? '');
  const eaters = params.get('eaters')?.split(',');
  const until = params.get('until') ?? undefined;
  const [picked, setPicked] = useState(false);

  const date = key?.split('|')[1];
  const plan = planAt(s, date ?? today);
  const meal = plan?.meals.find((m) => mealKey(m) === key);
  const batch = plan && meal?.batchId ? batchById(plan, meal.batchId) : undefined;
  // "Only for me": one person of several who eat the dish.
  const eating = plan?.meals.filter((m) => m.batchId === batch?.id) ?? [];
  const only = eaters?.length === 1 && eating.some((m) => m.personId !== eaters[0]) ? eaters[0] : undefined;

  const take = async (plan: WeekPlan, recipeId: Id, date: string) => {
    // Once only, also if tapped twice.
    if (picked) return;
    setPicked(true);
    const next = diffDays(today, plan.weekStart) > 0;
    rememberWeek(port, { next, day: date, earlier: false });
    await savePlan(port, plan, t('ui.week.swapped', { dish: dishTitle(s.recipes.get(recipeId)!) }));
    void navigate('/week', { replace: true });
  };

  const frame = (children: React.ReactNode) => (
    <Screen title={t('ui.week.swap')} back="/week">
      {children}
    </Screen>
  );

  const detail = (c: SwapCandidate) => (
    <>
      <span className={styles.line}>
        {t('ui.week.minutes', { time: formatMinutes(c.minutes) })} ·{' '}
        {c.missing ? tn('ui.week.missing', c.missing) : t('ui.week.allAtHome')}
      </span>
      <span className={styles.summary}>
        {members(s)
          .filter((m) => m.id in c.kcalChange)
          .map((m) => {
            const change = Math.round(c.kcalChange[m.id]!);
            return (
              <span key={m.id}>
                {change
                  ? t('ui.week.kcalChange', {
                      name: m.name,
                      change: `${change > 0 ? '+' : '−'}${formatKcal(Math.abs(change))}`,
                    })
                  : t('ui.week.kcalSame', { name: m.name })}
              </span>
            );
          })}
      </span>
      {c.without.map((w) => (
        <span key={w.personId} className={styles.line}>
          {t('ui.week.personWithout', {
            name: personName(s.profiles, w.personId),
            food: foodNames(s.ingredients, w.ingredientIds),
          })}
        </span>
      ))}
    </>
  );

  // Opened with a dish: which meal should it replace?
  if (!key && chosen) {
    const targets = s.plans
      .flatMap((p) => (planAt(s, p.weekStart) === p ? [p] : []))
      .flatMap((p) =>
        p.batches
          .filter((b) => !b.cooked && b.cookDate >= today && (!until || b.cookDate <= until))
          .flatMap((b) => {
            const first = p.meals.find((m) => m.batchId === b.id && (!eaters || eaters.includes(m.personId)));
            if (!first) return [];
            const found = swapCandidates({
              snapshot: s,
              recipeId: chosen.id,
              plan: p,
              mealKey: mealKey(first),
              today,
              ...(eaters?.length === 1 && { only: eaters[0]! }),
            }).candidates[0];
            return found ? [{ plan: p, batch: b, found }] : [];
          }),
      )
      .sort((a, b) => a.batch.cookDate.localeCompare(b.batch.cookDate));
    return frame(
      <>
        <h2>{t('ui.week.whichMeal', { dish: dishTitle(chosen) })}</h2>
        {!targets.length && <StateView text={t('ui.week.noSwaps')} />}
        <Rows>
          {targets.map(({ plan, batch, found }) => {
            const old = s.recipes.get(batch.recipeId);
            return (
              <Row
                key={batch.id}
                title={old ? <DishName recipe={old} /> : t('ui.week.noDish')}
                detail={mealsOf(plan, batch.id, eaters?.length === 1 ? eaters[0] : undefined)}
                onClick={() => void take(found.plan, chosen.id, batch.cookDate)}
              />
            );
          })}
        </Rows>
      </>,
    );
  }

  if (!plan || !meal) return frame(<StateView text={t('ui.week.tapDish')} />);
  const old = batch && s.recipes.get(batch.recipeId);
  if (!batch || !old || batch.cooked || meal.date < today)
    return frame(<StateView text={t('ui.week.locked')} />);
  const { candidates, others } = swapCandidates({
    snapshot: s,
    plan,
    mealKey: key!,
    today,
    ...(only && { only }),
    ...(until && { until }),
  });
  return frame(
    <>
      <div>
        <h2 className={styles.instead}>{t('ui.week.instead', { dish: dishTitle(old) })}</h2>
        <p className={styles.muted}>{t('ui.week.changes', { meals: mealsOf(plan, batch.id, only) })}</p>
      </div>
      {!candidates.length && <StateView text={t('ui.week.noSwaps')} />}
      <Rows>
        {candidates.map((c) => (
          <Row
            key={c.recipeId}
            title={<DishName recipe={s.recipes.get(c.recipeId)!} />}
            detail={detail(c)}
            onClick={() => void take(c.plan, c.recipeId, meal.date)}
          />
        ))}
      </Rows>
      <Others others={others} snapshot={s} />
    </>,
  );
}

// Swapping one dish (WP-6, "Swap"): the meals that change are named first, then
// one tap takes another dish.
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Id, Meal, WeekPlan } from '../../domain/types.ts';
import { formatDate, formatKcal, formatMinutes, formatNumber } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Badge, Button, DishName, Row, Rows, Screen, StateView } from '../base/index.ts';
import { diffDays, isKnown, mealKey, SLOTS } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { swapCandidates, swapTarget, type SwapCandidate, type Swaps } from '../model/swapCandidates.ts';
import { swapReasons, type Reason } from '../model/swapReason.ts';
import { members } from '../model/weekView.ts';
import { usePort, useSnapshot, useToday, type Snapshot } from '../port.ts';
import { UnknownNote } from '../status/index.ts';
import { foodName, foodNames, inSentence } from './names.ts';
import { problemText } from './problemText.ts';
import { openDay, rememberWeek } from './remember.ts';
import { savePlan } from './savePlan.ts';
import styles from './week.module.css';

/** How many stand on top, with a reason each. */
const BEST = 3;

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
          {others.map(({ recipeId, because, overTime, keeps, problem }) => (
            <Row
              key={recipeId}
              title={<DishName recipe={s.recipes.get(recipeId)!} />}
              detail={
                problem
                  ? problemText(problem, s)
                  : overTime !== undefined
                    ? t('ui.week.tooLong', { time: formatMinutes(overTime) })
                    : keeps !== undefined
                      ? t('ui.week.keepsShort')
                      : reason(because)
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
  const soldOut = params.get('soldout') ?? undefined;
  const [picked, setPicked] = useState(false);

  const date = key?.split('|')[1];
  const plan = planAt(s, date ?? today);
  // "Only for me": one person of several who eat the dish.
  const all = plan && key ? swapTarget({ snapshot: s, plan, mealKey: key }) : null;
  const only =
    eaters?.length === 1 && all?.eating.some((m) => m.personId !== eaters[0]) ? eaters[0] : undefined;

  const take = async (plan: WeekPlan, recipeId: Id, date: string, meal: string) => {
    // Once only, also if tapped twice.
    if (picked) return;
    setPicked(true);
    const said = t('ui.week.swapped', { dish: dishTitle(s.recipes.get(recipeId)!) });
    // Stays here if it failed, to be tried again.
    if (!(await savePlan(port, plan, said))) return setPicked(false);
    const next = diffDays(today, plan.weekStart) > 0;
    openDay(port, { next, day: date, today });
    rememberWeek(port, { earlier: false, focus: meal });
    void navigate('/week', { replace: true });
  };

  const frame = (children: React.ReactNode) => (
    <Screen title={t('ui.week.swap')} back="/week">
      {children}
    </Screen>
  );

  // Nobody here knows the calories of an unknown dish, so not what a swap changes either.
  const unknown = all !== null && !all.open && !isKnown(s, all.batch);

  const colour = (id: Id) => (id === s.people[0]?.id ? styles.personA : styles.personB);
  const detail = (c: SwapCandidate) => (
    <>
      {/* The new calories as in the day view, the difference behind. */}
      <span className={styles.portions}>
        {members(s)
          .filter((m) => m.id in c.kcal)
          .map((m) => {
            const change = Math.round(c.kcalChange[m.id]!);
            return (
              <span key={m.id} className={m.me ? styles.me : undefined}>
                <span className={colour(m.id)}>{m.name}</span> {formatKcal(c.kcal[m.id]!)}{' '}
                {!unknown && (
                  <span className={styles.change}>
                    ({change ? formatNumber(change, { signed: true }) : t('ui.week.same')})
                  </span>
                )}
              </span>
            );
          })}
      </span>
      <span className={styles.line}>
        {t('ui.week.minutes', { time: formatMinutes(c.minutes) })} ·{' '}
        {c.missing ? tn('ui.week.missing', c.missing) : t('ui.week.allAtHome')}
      </span>
      {c.atHome.length > 0 && (
        <span className={styles.line}>
          {t('ui.week.atHome', { food: foodNames(s.ingredients, c.atHome.slice(0, 3)) })}
        </span>
      )}
      {c.off[0] && <span className={styles.line}>{problemText(c.off[0], s)}</span>}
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
  const why = (reason: Reason) =>
    'food' in reason
      ? t(`ui.week.why.${reason.why}`, { food: inSentence(foodName(s.ingredients, reason.food)) })
      : t(`ui.week.why.${reason.why}`);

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
                title={old ? <DishName recipe={old} /> : t('ui.status.unknownDish')}
                detail={mealsOf(plan, batch.id, eaters?.length === 1 ? eaters[0] : undefined)}
                onClick={() => {
                  const meal = plan.meals.find((m) => m.batchId === batch.id)!;
                  void take(found.plan, chosen.id, batch.cookDate, mealKey(meal));
                }}
              />
            );
          })}
        </Rows>
      </>,
    );
  }

  if (!plan || !key || !all) return frame(<StateView text={t('ui.week.tapDish')} />);
  const { batch, open } = all;
  const old = s.recipes.get(batch.recipeId);
  if (batch.cooked || date! < today) return frame(<StateView text={t('ui.week.locked')} />);
  const slot = key.split('|')[2] as Meal['slot'];
  const { candidates, others } = swapCandidates({
    snapshot: s,
    plan,
    mealKey: key,
    today,
    ...(only && { only }),
    ...(until && { until }),
    ...(soldOut && { soldOut }),
  });
  return frame(
    <>
      <div>
        <h2 className={styles.instead}>
          {old || unknown
            ? t('ui.week.instead', { dish: old ? dishTitle(old) : t('ui.status.unknownDish') })
            : t('ui.week.choose')}
        </h2>
        <p className={styles.muted}>
          {open
            ? t('ui.week.mealWhen', {
                day: formatDate(date!, 'weekday'),
                slot: inSentence(t(`ui.week.${slot}`)),
              })
            : t('ui.week.changes', { meals: mealsOf(plan, batch.id, only) })}
        </p>
        {unknown && (
          <p>
            <UnknownNote food />
          </p>
        )}
      </div>
      {!candidates.length && <StateView text={t('ui.week.noSwaps')} />}
      {!!candidates.find((c) => !c.joins)?.off.length && (
        <p className={styles.muted}>{t('ui.week.closestSwaps')}</p>
      )}
      {[candidates.slice(0, BEST), candidates.slice(BEST)].map((group, n) => {
        const reasons = n === 0 ? swapReasons(group) : [];
        const badge = (c: SwapCandidate, i: number) => {
          const name = c.joins && members(s).find((m) => m.id === c.joins)?.name;
          if (name) return <Badge>{t('ui.week.theirs', { name })}</Badge>;
          return reasons[i] && <Badge>{why(reasons[i])}</Badge>;
        };
        const label = t(n === 0 ? 'ui.week.top' : 'ui.week.more');
        return (
          group.length > 0 && (
            <section key={label} className={styles.stack}>
              <h3 className={styles.group}>{label}</h3>
              <Rows label={label}>
                {group.map((c, i) => (
                  <Row
                    key={c.recipeId}
                    title={<DishName recipe={s.recipes.get(c.recipeId)!} />}
                    detail={detail(c)}
                    badges={badge(c, i)}
                    onClick={() => void take(c.plan, c.recipeId, date!, key)}
                  />
                ))}
              </Rows>
            </section>
          )
        );
      })}
      <Others others={others} snapshot={s} />
    </>,
  );
}

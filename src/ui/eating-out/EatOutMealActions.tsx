// In the meal sheet: "Eat out" or "Skip" for one dish; for a meal that is out already, what else
// there is to do (WP-6, "Eating out and skipping").
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import type { Id, Slot } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Button } from '../base/index.ts';
import { mealKey } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { swapPath } from '../paths.ts';
import { prepareEatOut } from '../planner/client.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { Effects } from './Effects.tsx';
import { Estimate } from './Estimate.tsx';
import {
  eatOutNow,
  estimatesOf,
  isCurrent,
  setChanging,
  useLastMealOut,
  useRenewed,
  type Request,
} from './meals.ts';
import styles from './eating-out.module.css';

export function EatOutMealActions({
  planId,
  mealKey: key,
  onDone,
}: {
  planId: Id;
  mealKey: string;
  /** Close the meal sheet. */
  onDone: () => void;
}) {
  const port = usePort();
  const today = useToday();
  const navigate = useNavigate();
  const s = useSnapshot((snapshot) => snapshot);
  const done = useLastMealOut();
  useEffect(prepareEatOut, []);
  useRenewed(port, today, s, done);
  const plan = s.plans.find((p) => p.id === planId);
  if (!plan) return null;
  const [, date, slot] = key.split('|') as [Id, string, Slot];
  const meal = plan.meals.find((m) => mealKey(m) === key);

  const run = (who: Id[], as: Request['as'], kcalAssumed: Record<string, number>) => {
    onDone();
    void eatOutNow(port, today, { who, date, slots: [slot], as, kcalAssumed });
  };

  if (meal && meal.kind !== 'batch') {
    // Everybody whose meal this row of the day is.
    const meals = plan.meals.filter((m) => m.date === date && m.slot === slot && m.kind === meal.kind);
    const who = meals.map((m) => m.personId);
    const isLast =
      done &&
      isCurrent(s, done) &&
      done.request.date === date &&
      done.request.slots.includes(slot) &&
      done.request.who.some((id) => who.includes(id));
    return (
      <>
        {isLast && (
          <>
            <p>
              <Effects done={done} option={done.options[done.chosen]!} />
            </p>
            <Button
              onClick={() => {
                onDone();
                setChanging(true);
              }}
            >
              {t('ui.eatingOut.change')}
            </Button>
          </>
        )}
        {meal.kind === 'eatenOut' && (
          <Estimate
            meals={meals}
            current={estimatesOf(plan, who, date, [slot])}
            onPick={(kcal) => run(who, 'eatenOut', kcal)}
          />
        )}
        <Button
          onClick={() => {
            onDone();
            void navigate(swapPath({ mealKey: key, ...(who.length === 1 && { eaters: who }) }));
          }}
        >
          {t('ui.eatingOut.atHomeAfterAll')}
        </Button>
      </>
    );
  }

  const ids = s.profiles.map((p) => p.personId);
  const choices = [
    ...ids.map((id) => ({ name: personName(s.profiles, id), who: [id] })),
    ...(ids.length > 1 ? [{ name: t('ui.eatingOut.both'), who: ids }] : []),
  ];
  return (
    <>
      {(['eatenOut', 'skipped'] as const).map((as) => {
        const out = as === 'eatenOut';
        const label = t(out ? 'ui.eatingOut.button' : 'ui.eatingOut.skipRow');
        return (
          <div key={as} className={styles.row} role="group" aria-label={label}>
            <span className={styles.label} aria-hidden="true">
              {label}
            </span>
            {choices.map(({ name, who }) => (
              <Button
                key={who.join()}
                className={styles.choice}
                aria-label={t(out ? 'ui.eatingOut.out' : 'ui.eatingOut.skip', { name })}
                onClick={() => run(who, as, estimatesOf(plan, who, date, [slot]))}
              >
                {name}
              </Button>
            ))}
          </div>
        );
      })}
    </>
  );
}

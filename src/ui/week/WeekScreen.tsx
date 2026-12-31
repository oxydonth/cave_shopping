// The week: two weeks to switch between, the days down the page with today open,
// and at most one main button (WP-6, "Week").
import { useEffect, useRef, useState } from 'react';
import { usePanels } from '../../app/SlotPanels.tsx';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, hideBar, LinkButton, Screen, Segments } from '../base/index.ts';
import { mainAction } from '../model/mainAction.ts';
import { addDays, weekStartOf } from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { weekDates } from '../model/weekView.ts';
import { cookPath, weighPath } from '../paths.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { StatusArea } from '../status/index.ts';
import { BuildForm, initialChoices, type Choices } from './BuildForm.tsx';
import { BuildSheet } from './BuildSheet.tsx';
import { Day } from './Day.tsx';
import { MealSheet } from './MealSheet.tsx';
import { useWeekShown } from './remember.ts';
import styles from './week.module.css';
import { PlanNextCard, UsualCards } from './WeekCards.tsx';
import { YesterdayCard } from './YesterdayCard.tsx';

export function WeekScreen() {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const [shown, show] = useWeekShown(port);
  const [meal, setMeal] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  // What is chosen on the page of an empty week, by its first day.
  const [draft, setDraft] = useState<{ week: string; choices: Choices } | null>(null);

  const thisStart = planAt(s, today)?.weekStart ?? weekStartOf(today, s.settings.shoppingWeekday);
  const weekStart = shown.next ? addDays(thisStart, 7) : thisStart;
  const plan = planAt(s, shown.next ? weekStart : today);
  const cards = usePanels('WeekCard', { weekStart });

  const days = weekDates(weekStart);
  const past = plan ? days.filter((d) => d < today) : [];
  const ahead = days.filter((d) => d >= today);
  // Today is open at first; next week starts closed, as an overview.
  const openDay = shown.day === undefined ? (shown.next ? null : today) : shown.day;

  const action = mainAction(s, plan, today);
  const dish = action?.kind === 'cook' ? s.recipes.get(action.recipeId) : undefined;

  const choices =
    draft?.week === weekStart ? draft.choices : initialChoices(s, today, weekStart, plan ?? null);

  // Back from a recipe or the swap screen: the open day is in view again.
  const atStart = useRef(shown.day);
  useEffect(() => {
    const day = atStart.current;
    if (day) page.current?.querySelector(`[data-date="${day}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const build = () => {
    // An older "Undo" would only be in the way of the sheet.
    hideBar();
    setBuilding(true);
  };
  const planNext = () => {
    show({ next: true, day: undefined, earlier: false });
  };
  const toggle = (date: string) => {
    show({ day: openDay === date ? null : date });
    // After the other day has closed, the opened one may be out of sight.
    requestAnimationFrame(() =>
      page.current?.querySelector(`[data-date="${date}"]`)?.scrollIntoView?.({ block: 'nearest' }),
    );
  };
  const day = (date: string) =>
    plan && (
      <Day
        key={date}
        plan={plan}
        date={date}
        today={today}
        open={openDay === date}
        onToggle={() => toggle(date)}
        onMeal={setMeal}
      />
    );

  return (
    <Screen
      title={t('ui.week')}
      end={
        <div className={styles.weekSwitch}>
          <Segments
            label={t('ui.week.which')}
            hideLabel
            options={[
              { value: 'this', label: t('ui.week.this') },
              { value: 'next', label: t('ui.week.next') },
            ]}
            value={shown.next ? 'next' : 'this'}
            onChange={(value) => show({ next: value === 'next', day: undefined, earlier: false })}
          />
        </div>
      }
      actions={
        action?.kind === 'build' ? (
          <Button variant="main" onClick={build}>
            {t('ui.week.build')}
          </Button>
        ) : action?.kind === 'shop' ? (
          <LinkButton variant="main" to="/list">
            {t('ui.week.shop')}
          </LinkButton>
        ) : action?.kind === 'cook' && dish ? (
          <LinkButton variant="main" to={cookPath(action.batchId)}>
            {t('ui.week.cook', { dish: dishTitle(dish) })}
          </LinkButton>
        ) : (
          action?.kind === 'portions' && (
            <LinkButton variant="main" to={weighPath(action.batchId)}>
              {t('ui.week.portions')}
            </LinkButton>
          )
        )
      }
    >
      <div ref={page} className={styles.stack}>
        <StatusArea />
        <YesterdayCard />
        {!shown.next && <PlanNextCard thisStart={thisStart} onPlan={planNext} />}
        {plan && <UsualCards plan={plan} onUpdate={build} />}
        {cards.slice(0, 2)}
        {cards.length > 2 && (
          <details className={styles.details}>
            <summary>{t('ui.week.moreCards')}</summary>
            {cards.slice(2)}
          </details>
        )}
        {!plan && (
          <>
            <div>
              <p>{t(shown.next ? 'ui.week.noneNext' : 'ui.week.none')}</p>
              <p className={styles.muted}>{t('ui.week.buildDoes')}</p>
            </div>
            <BuildForm
              weekStart={weekStart}
              plan={null}
              choices={choices}
              change={(patch) => setDraft({ week: weekStart, choices: { ...choices, ...patch } })}
            />
          </>
        )}
        {past.length > 0 && (
          <button
            type="button"
            className={styles.fold}
            aria-expanded={shown.earlier}
            onClick={() => show({ earlier: !shown.earlier })}
          >
            <span>
              <span aria-hidden="true" className={styles.mark}>
                {shown.earlier ? '▾' : '▸'}
              </span>
              {t(past.length > 1 ? 'ui.week.earlier' : 'ui.week.earlierOne', {
                from: formatDate(past[0]!, 'weekday'),
                to: formatDate(past.at(-1)!, 'weekday'),
              })}
            </span>
          </button>
        )}
        {shown.earlier && past.map(day)}
        {ahead.map(day)}
        {plan && <Button onClick={build}>{t('ui.week.again')}</Button>}
      </div>
      <MealSheet mealKey={meal} onClose={() => setMeal(null)} />
      {building && (
        <BuildSheet
          weekStart={weekStart}
          plan={plan ?? null}
          start={plan ? undefined : choices}
          onClose={() => setBuilding(false)}
        />
      )}
    </Screen>
  );
}

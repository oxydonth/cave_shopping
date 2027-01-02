// The week: two weeks to switch between, the days down the page with today open,
// and at most one main button (WP-6, "Week").
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePanels } from '../../app/SlotPanels.tsx';
import { formatDate } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { useBar } from '../base/bar.ts';
import { Button, hideBar, LinkButton, Screen, Segments } from '../base/index.ts';
import { useKeepPlace } from '../base/keepPlace.ts';
import { NotForCard } from '../foods/index.ts';
import { mainAction } from '../model/mainAction.ts';
import { addDays, weekStartOf } from '../model/logic.ts';
import { dishTitle } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { weekDates } from '../model/weekView.ts';
import { cookPath, weighPath } from '../paths.ts';
import { PortProvider, usePort, useSnapshot, useToday } from '../port.ts';
import { AnswerFirst, AnswerFirstSheet, openQuestion, rulesOpen } from '../start/index.ts';
import { gapsOf } from '../model/fixWeek.ts';
import { unknownMeals } from '../model/unknown.ts';
import { Notices, SyncStatus, TwoPlans, UnknownDishes, useStatusLine } from '../status/index.ts';
import { BuildForm, initialChoices, type Choices } from './BuildForm.tsx';
import { BuildSheet } from './BuildSheet.tsx';
import { Day } from './Day.tsx';
import { FixButton, FixCards } from './FixCard.tsx';
import { useHeldWeek } from './held.ts';
import { MealSheet } from './MealSheet.tsx';
import { Missed } from './Missed.tsx';
import { newDay, rememberWeek, useWeekShown } from './remember.ts';
import { NoTarget, TargetFirst, TargetFirstSheet, withoutTarget } from './TargetFirst.tsx';
import styles from './week.module.css';
import { PlanNextCard, UsualCards } from './WeekCards.tsx';
import { YesterdayCard } from './YesterdayCard.tsx';

export function WeekScreen() {
  const port = usePort();
  const today = useToday();
  // What the page shows: the other phone's changes wait behind "Show".
  const held = useHeldWeek(port);
  const s = held.shown;
  const [shown, show] = useWeekShown(port);
  const [meal, setMeal] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  // Rules are not answered yet, or only somebody's daily target is missing: no week is built.
  const unset = useSnapshot((s) => (rulesOpen(s) ? null : withoutTarget(s)));
  const asking = useSnapshot(openQuestion) !== null;
  const page = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  // What is chosen on the page of an empty week, by its first day.
  const [draft, setDraft] = useState<{ week: string; choices: Choices } | null>(null);

  const thisStart = planAt(s, today)?.weekStart ?? weekStartOf(today, s.settings.shoppingWeekday);
  const turned = newDay(shown, today, thisStart);
  if (turned) show(turned);
  const weekStart = shown.next ? addDays(thisStart, 7) : thisStart;
  const plan = planAt(s, shown.next ? weekStart : today);
  const gaps = plan ? gapsOf(s, plan, today, false) : [];
  const cards = usePanels('WeekCard', { weekStart });

  const days = weekDates(weekStart);
  const past = plan ? days.filter((d) => d < today) : [];
  const ahead = days.filter((d) => d >= today);
  // Today is open at first; next week starts closed, as an overview.
  const openDays = shown.open ?? (shown.next ? [] : [today]);

  // No day moves when the bar or the label about the connection goes.
  const bar = useBar();
  const line = `${useStatusLine('week')} ${useSnapshot((x) => x.sync.notices.length)}`;
  const spare = useKeepPlace(bar, JSON.stringify([weekStart, openDays, shown.earlier, plan?.id]), line);

  const action = mainAction(s, plan, today);
  const dish = action?.kind === 'cook' ? s.recipes.get(action.recipeId) : undefined;

  const choices =
    draft?.week === weekStart ? draft.choices : initialChoices(s, today, weekStart, plan ?? null);

  // Back from a recipe or the swap screen: the day used last is in view again, and after
  // a swap the focus is on that meal, for the keyboard.
  const atStart = useRef(shown);
  useEffect(() => {
    const { day, focus } = atStart.current;
    const find = (selector: string) => page.current?.querySelector<HTMLElement>(selector);
    if (day) find(`[data-date="${day}"]`)?.scrollIntoView?.({ block: 'nearest' });
    if (!focus) return;
    find(`[data-meals~="${focus}"]`)?.closest('button')?.focus();
    rememberWeek(port, { focus: undefined });
  }, [port]);

  /** What plans works on the newest data: show the same. */
  const newest = () => {
    // An older "Undo" would only be in the way.
    hideBar();
    held.show();
  };
  const build = () => {
    newest();
    setBuilding(true);
  };
  const planNext = () => {
    show({ next: true, open: undefined, day: undefined, earlier: false });
  };
  // The tapped header stays where it is: other days stay open, and if closing a day near
  // the end would pull the page down, room is left below.
  const toggle = (date: string) => {
    const header = page.current?.querySelector(`[data-date="${date}"] h2`);
    const main = page.current?.closest('main');
    const before = header?.getBoundingClientRect().top ?? 0;
    const space = room.current!;
    space.style.blockSize = '';
    flushSync(() =>
      show({
        day: date,
        open: openDays.includes(date) ? openDays.filter((d) => d !== date) : [...openDays, date],
      }),
    );
    const moved = (header?.getBoundingClientRect().top ?? 0) - before;
    if (main && moved > 0) {
      space.style.blockSize = `${moved}px`;
      main.scrollTop += moved;
    }
  };
  const day = (date: string) =>
    plan && (
      <Day
        key={date}
        plan={plan}
        date={date}
        today={today}
        open={openDays.includes(date)}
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
            onChange={(value) =>
              show({ next: value === 'next', open: undefined, day: undefined, earlier: false })
            }
          />
        </div>
      }
      actions={
        <>
          <SyncStatus from="week" />
          {held.waiting > 0 && <Button onClick={held.show}>{tn('ui.week.waiting', held.waiting)}</Button>}
          {action?.kind === 'build' && unset ? (
            <TargetFirst person={unset} />
          ) : action?.kind === 'build' && asking ? (
            <AnswerFirst />
          ) : action?.kind === 'build' ? (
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
          )}
        </>
      }
    >
      <PortProvider port={port} today={today} view={held.view}>
        <div ref={page} className={styles.stack}>
          <TwoPlans />
          {plan && <UnknownDishes meals={unknownMeals(s, [plan], today)} swap />}
          <FixCards gaps={gaps} onStart={newest} />
          {plan && <NotForCard planId={plan.id} fix={<FixButton planId={plan.id} onStart={newest} />} />}
          {/* A meal without a dish leaves its day short: first that is fixed. */}
          {plan && gaps.length === 0 && <Missed plan={plan} />}
          <YesterdayCard onStore={held.show} />
          {!shown.next && <PlanNextCard thisStart={thisStart} onPlan={planNext} />}
          {plan && <UsualCards plan={plan} onUpdate={build} />}
          {cards.slice(0, 2)}
          {cards.length > 2 && (
            <details className={styles.details}>
              <summary>{t('ui.week.moreCards')}</summary>
              {cards.slice(2)}
            </details>
          )}
          {!plan && unset && <NoTarget person={unset} />}
          {!plan && !unset && asking && <p>{t('ui.start.notReadyText')}</p>}
          {!plan && !unset && !asking && (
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
          {/* Below the days: coming and going, they move none. */}
          <Notices />
          <div ref={room} />
          <div ref={spare} className={styles.spare} />
        </div>
      </PortProvider>
      <MealSheet mealKey={meal} onClose={() => setMeal(null)} />
      {building && unset && <TargetFirstSheet person={unset} onClose={() => setBuilding(false)} />}
      {building && !unset && asking && <AnswerFirstSheet onClose={() => setBuilding(false)} />}
      {building && !unset && !asking && (
        <BuildSheet
          weekStart={weekStart}
          // Built at once with what the empty page had, if there is still no plan.
          start={planAt(port.getSnapshot(), shown.next ? weekStart : today) ? undefined : choices}
          onClose={() => setBuilding(false)}
          onNext={() => {
            setBuilding(false);
            planNext();
          }}
        />
      )}
    </Screen>
  );
}

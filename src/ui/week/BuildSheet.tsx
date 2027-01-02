// "Build a week" (WP-6): one sheet with a default for everything, then a preview;
// the old plan stays until "Use this week".
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { DateStr, GuestMeal, Problem, WeekInput, WeekPlan, Write } from '../../domain/types.ts';
import { rowId } from '../../sync/ids.ts';
import { formatDate, formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, LinkButton, Sheet, StateView } from '../base/index.ts';
import { withChoices } from '../model/buildChoices.ts';
import { addDays, isByPlanner, mealKey, potOf, shopOpen, weekStartOf } from '../model/logic.ts';
import { batchById, dayRows, dayTotals, members, weekDates } from '../model/weekView.ts';
import { planAt } from '../model/plans.ts';
import { preparePlanner } from '../planner/client.ts';
import { FOODS_PATH, swapPath } from '../paths.ts';
import { getBuilder, usePort, useSnapshot, useToday, type BuildResult, type Snapshot } from '../port.ts';
import { BuildForm, initialChoices, latest, type Choices } from './BuildForm.tsx';
import { dishOrState, useColour } from './Day.tsx';
import { problemText } from './problemText.ts';
import { rememberWeek } from './remember.ts';
import { savePlan } from './savePlan.ts';
import styles from './week.module.css';
import { weekInput } from './weekInput.ts';

interface Preview {
  input: WeekInput;
  result: BuildResult;
  choices: Choices;
  /** The data it was built from, to see whether the other phone changed it since. */
  stamp: string;
  /** Which build it is: each preview is new on the page. */
  run: number;
}

const stampOf = (plan: WeekPlan | null, input: WeekInput): string => {
  const known = new Set(plan?.batches.map((batch) => batch.id));
  // Without a plan the input has a new id each time, and so have the pots named after it.
  const made = input.keep.batches.map((batch) => batch.id).filter((id) => !known.has(id));
  return [input.id, ...made].reduce(
    (text, id, at) => text.replaceAll(id, `#${at}`),
    JSON.stringify([plan, input]),
  );
};

/** Every day of the new week with its dishes and both calorie sums. */
export function PreviewDays({ plan, days }: { plan: WeekPlan; days: DateStr[] }) {
  const s = useSnapshot((snapshot) => snapshot);
  const colour = useColour();
  return days.map((date) => (
    <section key={date} className={styles.previewDay}>
      <h3>
        {formatDate(date, 'weekday')} <span className={styles.date}>{formatDate(date, 'day')}</span>
      </h3>
      {dayRows(s, plan, date).map((row) => (
        <p key={row.key}>
          <span className={styles.date}>
            {t(`ui.week.${row.slot}`)}
            {!row.all && row.people.map((p) => ` · ${p.name}`).join('')}:{' '}
          </span>
          {dishOrState(row)}
        </p>
      ))}
      <p className={styles.summary}>
        {dayTotals(s, plan, date).map((total) => (
          <span key={total.id} className={total.me ? styles.me : undefined}>
            <span className={colour(total.id)}>{total.name}</span> {formatKcal(total.kcal)}
          </span>
        ))}
      </p>
    </section>
  ));
}

interface Step {
  label: string;
  run?: () => void;
  to?: string;
}

/** The meal a problem of the preview is about. */
function mealOf(plan: WeekPlan, { date, slot, recipeId, personId, ingredientId }: Problem, s: Snapshot) {
  return plan.meals.find((m) => {
    const batch = batchById(plan, m.batchId);
    const pot = batch && potOf(s.recipes, batch);
    if (m.date !== date || (slot && m.slot !== slot) || (personId && m.personId !== personId)) return false;
    if (recipeId) return pot?.id === recipeId;
    return !ingredientId || !!pot?.items.some((i) => i.ingredientId === ingredientId);
  });
}

/** One sentence and the next steps, WP-6, section 4. */
function ProblemCard({ text, steps }: { text: string; steps: Step[] }) {
  return (
    <Card>
      <p>{text}</p>
      {steps.length > 0 && (
        <div className={styles.pair}>
          {steps.map(({ label, run, to }) =>
            to ? (
              <LinkButton key={label} to={to}>
                {label}
              </LinkButton>
            ) : (
              <Button key={label} onClick={run}>
                {label}
              </Button>
            ),
          )}
        </div>
      )}
    </Card>
  );
}

export function BuildSheet({
  weekStart,
  start,
  onClose,
  onNext,
}: {
  weekStart: DateStr;
  /** Already chosen on the page: planning starts at once. */
  start?: Choices | undefined;
  onClose: () => void;
  /** Turns to next week instead, when nothing is left of this one. */
  onNext: () => void;
}) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  /** The plan of that week, if it is built again. */
  const plan = planAt(s, weekStart > today ? weekStart : today) ?? null;
  const freezer = s.settings.freezerWeek;
  const [choices, setChoices] = useState<Choices>(() => start ?? initialChoices(s, today, weekStart, plan));
  const change = (patch: Partial<Choices>) => setChoices((c) => ({ ...latest(c, plan, today), ...patch }));
  const [seed, setSeed] = useState(1);
  const [preview, setPreview] = useState<Preview | 'busy' | 'failed' | null>(null);
  const [asking, setAsking] = useState<false | { then: string | undefined }>(false);
  const [changed, setChanged] = useState(false);
  // A second tap while the first is being saved does nothing.
  const saving = useRef(false);
  const navigate = useNavigate();
  const running = useRef<AbortController | null>(null);
  const runs = useRef(0);
  /** What is being planned now, to see the data change meanwhile. */
  const planning = useRef<{ seed: number; choices: Choices; stamp: string } | null>(null);
  // Closing the sheet stops the planning.
  useEffect(() => () => running.current?.abort(), []);
  // Ready by the time "Build" is tapped.
  useEffect(preparePlanner, []);

  const ahead = weekDates(weekStart).filter((d) => d >= today);
  const people = members(s);

  /** What the builder gets, from the newest data. */
  const gather = (next: number, before: Choices): WeekInput => {
    const chosen = latest(before, plan, today);
    const guests: GuestMeal[] = [
      ...(plan?.guests ?? []).filter((g) => g.slot !== 'dinner'),
      ...Object.entries(chosen.guests).flatMap(([date, servings]) =>
        servings ? [{ date, slot: 'dinner' as const, batchId: '', servings }] : [],
      ),
    ];
    const gathered = weekInput(port.getSnapshot(), today, weekStart, {
      plan,
      seed: next,
      cookDays: chosen.cookDays,
      guests,
    });
    return withChoices(gathered, plan, today, chosen);
  };

  const build = async (next: number, chosen: Choices) => {
    setSeed(next);
    setAsking(false);
    setChanged(false);
    const input = gather(next, chosen);
    const stamp = stampOf(plan, input);
    // Offers, once there: their comparison takes over.
    const builder = getBuilder();
    if (builder) {
      builder(input);
      onClose();
      return;
    }
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setPreview('busy');
    planning.current = { seed: next, choices: chosen, stamp };
    try {
      const result = await port.build(input, controller.signal);
      if (controller.signal.aborted) return;
      planning.current = null;
      setPreview({ input, result, choices: chosen, stamp, run: ++runs.current });
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error(error);
      planning.current = null;
      setPreview('failed');
    }
  };

  // Planned from data that no longer holds: start again from the newest.
  useEffect(() => {
    const now = planning.current;
    if (now && stampOf(plan, gather(now.seed, now.choices)) !== now.stamp) void build(now.seed, now.choices);
    // Only when the data changes: `plan`, `gather` and `build` are those of that data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s]);

  // Once, with what the page already had.
  useEffect(() => {
    if (!start) return;
    const soon = setTimeout(() => void build(1, start));
    return () => clearTimeout(soon);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = preview !== null && typeof preview === 'object' ? preview : null;
  const built = ready && ('plan' in ready.result ? ready.result.plan : ready.result.closest);
  const problems: Problem[] = ready && 'closest' in ready.result ? ready.result.problems : [];
  const meals = built?.meals ?? [];
  const hasDish = (date: DateStr, slot?: string) =>
    meals.some((m) => m.kind === 'batch' && m.date === date && (!slot || m.slot === slot));
  /** From today until then the shops are closed. */
  const opens = ready?.input.nextOpenDay ?? today;
  const closed = (date: DateStr) => date >= today && date < opens;
  // The closed days with a meal that nothing at home gives, and guests nobody cooks for then.
  const without = [...new Set(meals.filter((m) => isByPlanner(m) && closed(m.date)).map((m) => m.date))];
  without.sort();
  const alone = (ready?.input.guests ?? []).filter((g) => closed(g.date) && !hasDish(g.date, g.slot));
  // The shops open only after this week, and nothing at home gives a meal for the rest of it.
  const over = !!ready && opens > weekDates(weekStart)[6]! && !ahead.some((date) => hasDish(date));
  // A week without a single dish is never offered.
  const usable = !over && meals.some((m) => m.kind === 'batch');

  /** `then`: the meal whose dish is chosen right after. */
  const apply = async (then?: string) => {
    if (!ready || !built || saving.current) return;
    // What the other phone cooked or entered meanwhile must not be replaced: show anew.
    if (stampOf(plan, gather(seed, ready.choices)) !== ready.stamp) {
      await build(seed, ready.choices);
      setChanged(true);
      return;
    }
    // Only replacing the week in use is asked about.
    if (plan && weekStart <= today && !asking) return setAsking({ then });
    const stored = freezer?.weekStart === weekStart && freezer.grams === 0;
    const full = ready.choices.freezerFull;
    const puts: Write[] =
      full === stored
        ? []
        : [
            {
              table: 'settings',
              id: rowId('settings', { key: 'freezerWeek' }),
              patch: { key: 'freezerWeek', value: full ? { weekStart, grams: 0 } : null },
            },
          ];
    saving.current = true;
    const ok = await savePlan(port, built, t('ui.week.used'), puts);
    saving.current = false;
    // The preview stays, to be tried again.
    if (!ok) return;
    rememberWeek(port, { open: undefined, day: undefined, earlier: false });
    onClose();
    if (then) void navigate(swapPath({ mealKey: then }));
  };

  const stepsFor = (problem: Problem): Step[] => {
    const { code, date, slot, personId } = problem;
    const meal = built ? mealOf(built, problem, s) : undefined;
    const swap: Step[] = meal
      ? [{ label: t('ui.week.useAndSwap'), run: () => void apply(mealKey(meal)) }]
      : [];
    if (code === 'missingMeal' && date && slot) {
      const who = personId ? [personId] : people.map((p) => p.id);
      const eatOut = () => {
        const out = new Set([...choices.out, ...who.map((id) => mealKey({ personId: id, date, slot }))]);
        change({ out });
        void build(seed, { ...choices, out });
      };
      return [...swap, { label: t('ui.week.eatOutThen'), run: eatOut }];
    }
    if (code === 'overTime') return [...swap, { label: t('ui.week.changeLimit'), to: '/settings' }];
    if (code === 'tooFewDishes' || code === 'noRecipeForSlot') {
      return [{ label: t('ui.week.changeFoods'), to: FOODS_PATH }];
    }
    if (/^(day|week)(Over|Under)$|^protein|^target/.test(code)) {
      return [{ label: t('ui.week.changeTargets'), to: '/settings' }];
    }
    // Food that will not keep: nothing has to be done, another dish can be chosen.
    return code === 'buyOnDay' ? swap : [];
  };
  // The same sentence once, such as bread that is eaten every day.
  const notes = new Map(problems.map((p) => [problemText(p, s), p]));

  // The shops are closed on the usual day: say why the trip moved.
  const usual = addDays(weekStartOf(weekStart, s.settings.shoppingWeekday), -1);
  // Not where the usual day is over: in the middle of a week the trip is the next open day.
  const moved =
    !plan &&
    usual >= today &&
    ready &&
    ready.input.shoppingDay !== usual &&
    !shopOpen(usual, s.settings.holidayRegion);

  return (
    <Sheet
      open
      title={t(ready ? 'ui.week.previewTitle' : 'ui.week.buildTitle')}
      onClose={onClose}
      footer={
        ready ? (
          // A new button for each preview, and deaf at first (tapGuard).
          over ? (
            <Button key={ready.run} data-late variant="main" onClick={onNext}>
              {t('ui.week.planNextDo')}
            </Button>
          ) : (
            usable && (
              <Button
                key={ready.run}
                data-late
                variant="main"
                onClick={() => void apply(asking ? asking.then : undefined)}
              >
                {t(asking ? 'ui.week.replace' : 'ui.week.use')}
              </Button>
            )
          )
        ) : (
          preview !== 'busy' && (
            <Button variant="main" onClick={() => void build(seed, choices)}>
              {t('ui.week.buildDo')}
            </Button>
          )
        )
      }
    >
      {preview === 'busy' && <p aria-live="polite">{t('ui.week.planning')}</p>}
      {preview === 'busy' && <StateView loading />}
      {preview === 'failed' && <p role="alert">{t('ui.week.buildFailed')}</p>}
      {over && <p>{t('ui.week.shopsClosedRest')}</p>}
      {ready && built && !over && (
        <div key={ready.run} data-late className={styles.contents}>
          {changed && <p role="alert">{t('ui.week.changedMeanwhile')}</p>}
          {asking && <p role="alert">{t('ui.week.replaces')}</p>}
          {without.length > 0 && (
            <p>
              {without.length === 1 && without[0] === today
                ? t('ui.week.shopsClosed')
                : t('ui.week.shopsClosedOn', {
                    days: without.map((date) => formatDate(date, 'weekday')).join(', '),
                  })}
            </p>
          )}
          {alone.map((g) => (
            <p key={`${g.date}-${g.slot}`}>
              {t('ui.week.guestsNothing', { day: formatDate(g.date, 'weekday') })}
            </p>
          ))}
          {problems.length > 0 && <p>{t('ui.week.closest')}</p>}
          {[...notes].map(([text, problem]) => (
            <ProblemCard key={text} text={text} steps={stepsFor(problem)} />
          ))}
          {moved && (
            <p>
              {t('ui.week.shopMoved', {
                day: formatDate(ready.input.shoppingDay, 'weekday'),
                closed: formatDate(usual, 'weekday'),
              })}
            </p>
          )}
          <PreviewDays plan={built} days={ahead} />
          <Button onClick={() => void build(seed + 1, choices)}>{t('ui.week.another')}</Button>
          <Button
            onClick={() => {
              setPreview(null);
              setAsking(false);
            }}
          >
            {t('ui.week.changeChoices')}
          </Button>
        </div>
      )}
      {(preview === null || preview === 'failed') && (
        <>
          <BuildForm
            weekStart={weekStart}
            plan={plan}
            choices={latest(choices, plan, today)}
            change={change}
          />
        </>
      )}
    </Sheet>
  );
}

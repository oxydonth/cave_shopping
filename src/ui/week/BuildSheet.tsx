// "Build a week" (WP-6): one sheet with a default for everything, then a preview;
// the old plan stays until "Use this week".
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type {
  DateStr,
  GuestMeal,
  Id,
  Problem,
  Slot,
  WeekInput,
  WeekPlan,
  Write,
} from '../../domain/types.ts';
import { rowId } from '../../sync/ids.ts';
import { formatDate, formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, Card, DishName, LinkButton, Segments, Sheet, StateView, Stepper } from '../base/index.ts';
import { mealsOut, withChoices } from '../model/buildChoices.ts';
import { addDays, mealKey, shopOpen, weekStartOf } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { batchById, dayRows, dayTotals, members, weekDates } from '../model/weekView.ts';
import { FOODS_PATH, swapPath } from '../paths.ts';
import { getBuilder, usePort, useSnapshot, useToday, type BuildResult, type Snapshot } from '../port.ts';
import { dishOrState, useColour } from './Day.tsx';
import { problemText } from './problemText.ts';
import { rememberWeek } from './remember.ts';
import { savePlan } from './savePlan.ts';
import styles from './week.module.css';
import { weekInput } from './weekInput.ts';

interface Choices {
  cookDays: number;
  out: Set<string>;
  /** Servings at dinner, by day. */
  guests: Record<DateStr, number>;
  stay: Set<Id>;
  freezerFull: boolean;
}

interface Preview {
  input: WeekInput;
  result: BuildResult;
}

const toggled = <T,>(set: ReadonlySet<T>, value: T): Set<T> => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

function Check({
  label,
  checked,
  onChange,
}: {
  label: React.ReactNode;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className={styles.check}>
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span>{label}</span>
    </label>
  );
}

/** Every day of the new week with its dishes and both calorie sums. */
function PreviewDays({ plan, days }: { plan: WeekPlan; days: DateStr[] }) {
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
    const recipe = s.recipes.get(batchById(plan, m.batchId)?.recipeId ?? '');
    if (m.date !== date || (slot && m.slot !== slot) || (personId && m.personId !== personId)) return false;
    if (recipeId) return recipe?.id === recipeId;
    return !ingredientId || !!recipe?.items.some((i) => i.ingredientId === ingredientId);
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
  plan,
  onClose,
}: {
  weekStart: DateStr;
  /** The plan of that week, if it is built again. */
  plan: WeekPlan | null;
  onClose: () => void;
}) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const freezer = s.settings.freezerWeek;
  const [choices, setChoices] = useState<Choices>(() => ({
    cookDays: 5,
    out: mealsOut(planAt(s, addDays(weekStart, -7)), plan, today),
    guests: Object.fromEntries(
      (plan?.guests ?? []).filter((g) => g.slot === 'dinner').map((g) => [g.date, g.servings]),
    ),
    stay: new Set(),
    freezerFull: freezer?.weekStart === weekStart && freezer.grams === 0,
  }));
  const change = (patch: Partial<Choices>) => setChoices((c) => ({ ...c, ...patch }));
  const [outSlot, setOutSlot] = useState<Slot>('dinner');
  const [seed, setSeed] = useState(1);
  const [preview, setPreview] = useState<Preview | 'busy' | 'failed' | null>(null);
  const [asking, setAsking] = useState<false | { then: string | undefined }>(false);
  const navigate = useNavigate();
  const running = useRef<AbortController | null>(null);
  // Closing the sheet stops the planning.
  useEffect(() => () => running.current?.abort(), []);

  const days = weekDates(weekStart);
  const ahead = days.filter((d) => d >= today);
  const people = members(s);
  const stayable = (plan?.batches ?? []).filter((b) => !b.cooked && b.cookDate >= today);

  const build = async (next: number, chosen: Choices) => {
    setSeed(next);
    setAsking(false);
    const guests: GuestMeal[] = [
      ...(plan?.guests ?? []).filter((g) => g.slot !== 'dinner'),
      ...Object.entries(chosen.guests).flatMap(([date, servings]) =>
        servings ? [{ date, slot: 'dinner' as const, batchId: '', servings }] : [],
      ),
    ];
    const input = withChoices(
      weekInput(port.getSnapshot(), today, weekStart, {
        plan,
        seed: next,
        cookDays: chosen.cookDays,
        guests,
      }),
      plan,
      today,
      chosen,
    );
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
    try {
      const result = await port.build(input, controller.signal);
      if (!controller.signal.aborted) setPreview({ input, result });
    } catch {
      if (!controller.signal.aborted) setPreview('failed');
    }
  };

  const ready = preview !== null && typeof preview === 'object' ? preview : null;
  const built = ready && ('plan' in ready.result ? ready.result.plan : ready.result.closest);
  const problems: Problem[] = ready && 'closest' in ready.result ? ready.result.problems : [];

  /** `then`: the meal whose dish is chosen right after. */
  const apply = async (then?: string) => {
    if (!ready || !built) return;
    // Only replacing the week in use is asked about.
    if (plan && weekStart <= today && !asking) return setAsking({ then });
    const stored = freezer?.weekStart === weekStart && freezer.grams === 0;
    const puts: Write[] =
      choices.freezerFull === stored
        ? []
        : [
            {
              table: 'settings',
              id: rowId('settings', { key: 'freezerWeek' }),
              patch: { key: 'freezerWeek', value: choices.freezerFull ? { weekStart, grams: 0 } : null },
            },
          ];
    onClose();
    rememberWeek(port, { day: undefined, earlier: false });
    await savePlan(port, built, t('ui.week.used'), puts);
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
  const moved =
    !plan && ready && ready.input.shoppingDay !== usual && !shopOpen(usual, s.settings.holidayRegion);

  return (
    <Sheet
      open
      title={t(ready ? 'ui.week.previewTitle' : 'ui.week.buildTitle')}
      onClose={onClose}
      footer={
        ready ? (
          <Button variant="main" onClick={() => void apply(asking ? asking.then : undefined)}>
            {t(asking ? 'ui.week.replace' : 'ui.week.use')}
          </Button>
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
      {ready && built && (
        <>
          {asking && <p role="alert">{t('ui.week.replaces')}</p>}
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
        </>
      )}
      {(preview === null || preview === 'failed') && (
        <>
          <p className={styles.muted}>{t('ui.week.weekFrom', { day: formatDate(weekStart, 'day') })}</p>
          <Stepper
            label={t('ui.week.cookDays')}
            value={choices.cookDays}
            min={3}
            max={7}
            onChange={(cookDays) => change({ cookDays })}
          />
          <details className={styles.details}>
            <summary>{t('ui.week.out', { count: choices.out.size })}</summary>
            <Segments
              label={t('ui.week.outMeal')}
              hideLabel
              options={(['dinner', 'lunch', 'breakfast'] as const).map((value) => ({
                value,
                label: t(`ui.week.${value}`),
              }))}
              value={outSlot}
              onChange={setOutSlot}
            />
            {ahead.map((date) => (
              <fieldset key={date} className={styles.checks}>
                <legend>{formatDate(date, 'weekday')}</legend>
                {people.map((p) => {
                  const key = mealKey({ personId: p.id, date, slot: outSlot });
                  return (
                    <Check
                      key={p.id}
                      label={p.name}
                      checked={choices.out.has(key)}
                      onChange={() => change({ out: toggled(choices.out, key) })}
                    />
                  );
                })}
              </fieldset>
            ))}
          </details>
          <details className={styles.details}>
            <summary>
              {t('ui.week.guestsAt', {
                count: Object.values(choices.guests).reduce((a, b) => a + b, 0),
              })}
            </summary>
            {ahead.map((date) => (
              <Stepper
                key={date}
                label={formatDate(date, 'weekday')}
                value={choices.guests[date] ?? 0}
                max={12}
                onChange={(n) => change({ guests: { ...choices.guests, [date]: n } })}
              />
            ))}
          </details>
          {stayable.length > 0 && (
            <details className={styles.details}>
              <summary>{t('ui.week.keep', { count: choices.stay.size })}</summary>
              {stayable.map((batch) => {
                const recipe = s.recipes.get(batch.recipeId);
                return (
                  recipe && (
                    <Check
                      key={batch.id}
                      label={
                        <>
                          {formatDate(batch.cookDate, 'weekday')}: <DishName recipe={recipe} />
                        </>
                      }
                      checked={choices.stay.has(batch.id)}
                      onChange={() => change({ stay: toggled(choices.stay, batch.id) })}
                    />
                  )
                );
              })}
            </details>
          )}
          <Check
            label={t('ui.week.freezerFull')}
            checked={choices.freezerFull}
            onChange={() => change({ freezerFull: !choices.freezerFull })}
          />
        </>
      )}
    </Sheet>
  );
}

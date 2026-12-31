// The choices of "Build a week", each with a default: in the sheet, and on the page
// of a week that has no plan yet.
import { useState } from 'react';
import type { DateStr, Id, Slot, WeekPlan } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { DishName, Segments, Stepper } from '../base/index.ts';
import { mealsOut } from '../model/buildChoices.ts';
import { addDays, mealKey } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { members, weekDates } from '../model/weekView.ts';
import { useSnapshot, useToday, type Snapshot } from '../port.ts';
import styles from './week.module.css';

export interface Choices {
  cookDays: number;
  out: Set<string>;
  /** Servings at dinner, by day. */
  guests: Record<DateStr, number>;
  stay: Set<Id>;
  freezerFull: boolean;
  /** Meals out and dinner guests the plan had when these choices were last touched. */
  seen: Pick<Choices, 'out' | 'guests'>;
}

/** What the plan of the week itself holds of the choices. */
function ofPlan(plan: WeekPlan | null, today: DateStr): Choices['seen'] {
  const dinners = (plan?.guests ?? []).filter((g) => g.slot === 'dinner');
  return {
    out: plan ? mealsOut(undefined, plan, today) : new Set(),
    guests: Object.fromEntries(dinners.map((g) => [g.date, g.servings])),
  };
}

/**
 * The choices with what the other phone entered or took back since they were made:
 * a new plan must not delete a meal out or guests that nobody here has seen.
 */
export function latest(choices: Choices, plan: WeekPlan | null, today: DateStr): Choices {
  const now = ofPlan(plan, today);
  const { seen } = choices;
  const out = new Set([...choices.out].filter((key) => now.out.has(key) || !seen.out.has(key)));
  for (const key of now.out) if (!seen.out.has(key)) out.add(key);
  const guests = { ...choices.guests };
  for (const date of new Set([...Object.keys(seen.guests), ...Object.keys(now.guests)])) {
    // Changed here: that counts.
    if ((choices.guests[date] ?? 0) === (seen.guests[date] ?? 0)) guests[date] = now.guests[date] ?? 0;
  }
  return { ...choices, out, guests, seen: now };
}

export function initialChoices(
  s: Snapshot,
  today: DateStr,
  weekStart: DateStr,
  plan: WeekPlan | null,
): Choices {
  const freezer = s.settings.freezerWeek;
  const seen = ofPlan(plan, today);
  return {
    cookDays: 5,
    out: mealsOut(planAt(s, addDays(weekStart, -7)), plan, today),
    guests: seen.guests,
    seen,
    stay: new Set(),
    freezerFull: freezer?.weekStart === weekStart && freezer.grams === 0,
  };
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

export function BuildForm({
  weekStart,
  plan,
  choices,
  change,
}: {
  weekStart: DateStr;
  plan: WeekPlan | null;
  choices: Choices;
  change: (patch: Partial<Choices>) => void;
}) {
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const [outSlot, setOutSlot] = useState<Slot>('dinner');
  const ahead = weekDates(weekStart).filter((d) => d >= today);
  const people = members(s);
  const stayable = (plan?.batches ?? []).filter((b) => !b.cooked && b.cookDate >= today);
  return (
    <div className={styles.stack}>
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
    </div>
  );
}

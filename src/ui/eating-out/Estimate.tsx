// "How much is eaten out": Light, Normal, Large, or a number (WP-6, "Eating out and skipping").
// Normal is that person's usual amount for the meal and is not stored as a number.
import { useState } from 'react';
import type { DateStr, Id, Slot } from '../../domain/types.ts';
import { formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Button, NumberField } from '../base/index.ts';
import { mealKey, outKcal } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { useSnapshot } from '../port.ts';
import styles from './eating-out.module.css';

const SIZES = [
  { name: 'light', factor: 0.75 },
  { name: 'normal', factor: null },
  { name: 'large', factor: 1.4 },
] as const;
const MOST_KCAL = 5000;

export interface Out {
  personId: Id;
  date: DateStr;
  slot: Slot;
}

export function Estimate({
  meals,
  current,
  onPick,
}: {
  meals: Out[];
  /** By meal key; a meal without a number counts as usual. */
  current: Record<string, number>;
  onPick: (kcalAssumed: Record<string, number>) => void;
}) {
  const people = useSnapshot((s) => s.people);
  const profiles = useSnapshot((s) => s.profiles);
  const [typed, setTyped] = useState<number | null>(null);
  /** What a meal out counts without an estimate. */
  const usual = ({ personId, slot }: Out) =>
    outKcal(
      { slot },
      people.find((p) => p.id === personId)!,
    );
  const sized = (factor: number | null): Record<string, number> =>
    factor === null ? {} : Object.fromEntries(meals.map((m) => [mealKey(m), Math.round(usual(m) * factor)]));
  const isChosen = (factor: number | null) => {
    const wanted = sized(factor);
    return meals.every((m) => current[mealKey(m)] === wanted[mealKey(m)]);
  };
  // One number for each person, shared between their meals as these usually are.
  const spread = (kcal: number): Record<string, number> =>
    Object.fromEntries(
      meals.map((m) => {
        const own = meals.filter((o) => o.personId === m.personId);
        const all = own.reduce((sum, o) => sum + usual(o), 0);
        return [mealKey(m), Math.round(all ? (kcal * usual(m)) / all : kcal / own.length)];
      }),
    );
  const bad = typed !== null && !(typed >= 1 && typed <= MOST_KCAL);
  const eaters = [...new Set(meals.map((m) => m.personId))];
  /** What each one then counts, all of their meals together. */
  const each = (kcal: Record<string, number>) =>
    eaters.map((id) => {
      const own = meals.filter((m) => m.personId === id);
      const sum = own.reduce((total, m) => total + (kcal[mealKey(m)] ?? usual(m)), 0);
      return (
        <span key={id}>
          {personName(profiles, id)} {formatKcal(sum)}
        </span>
      );
    });
  return (
    <div role="group" aria-label={t('ui.eatingOut.estimate')} className={styles.estimate}>
      <span aria-hidden="true">{t('ui.eatingOut.estimate')}</span>
      <div className={styles.row}>
        {SIZES.map(({ name, factor }) => {
          const chosen = isChosen(factor);
          return (
            <Button
              key={name}
              className={styles.size}
              aria-pressed={chosen}
              onClick={() => onPick(sized(factor))}
            >
              <span>
                {chosen && '✓ '}
                {t(`ui.eatingOut.${name}`)}
              </span>
              {each(sized(factor))}
            </Button>
          );
        })}
      </div>
      {!SIZES.some(({ factor }) => isChosen(factor)) && (
        <p className={styles.chosen}>
          {t('ui.eatingOut.now')}: {each(current)}
        </p>
      )}
      <NumberField
        label={t('ui.eatingOut.kcal')}
        value={typed}
        onChange={setTyped}
        {...(bad && { error: t('ui.eatingOut.kcalRange') })}
      />
      <Button disabled={typed === null || bad} onClick={() => onPick(spread(typed!))}>
        {t('ui.eatingOut.kcalSet')}
      </Button>
    </div>
  );
}

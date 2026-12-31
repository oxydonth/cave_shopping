// "How much is eaten out": Light, Normal, Large, or a number (WP-6, "Eating out and skipping").
// Normal is that person's usual amount for the meal and is not stored as a number.
import { useState } from 'react';
import type { DateStr, Id, Slot } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Button, NumberField } from '../base/index.ts';
import { mealKey } from '../model/logic.ts';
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
  const [typed, setTyped] = useState<number | null>(null);
  const usual = ({ personId, slot }: Out) => {
    const person = people.find((p) => p.id === personId)!;
    return (person.dailyKcal - person.bufferKcal) * person.slotShares[slot];
  };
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
  return (
    <div role="group" aria-label={t('ui.eatingOut.estimate')} className={styles.estimate}>
      <span aria-hidden="true">{t('ui.eatingOut.estimate')}</span>
      <div className={styles.row}>
        {SIZES.map(({ name, factor }) => (
          <Button
            key={name}
            className={styles.choice}
            aria-pressed={isChosen(factor)}
            onClick={() => onPick(sized(factor))}
          >
            {t(`ui.eatingOut.${name}`)}
          </Button>
        ))}
      </div>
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

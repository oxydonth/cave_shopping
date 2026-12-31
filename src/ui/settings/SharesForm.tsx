// How a person's day is divided among the meals. Dinner gets what the others leave, so
// that it always adds up.
import { useState } from 'react';
import type { Person } from '../../domain/types.ts';
import { formatKcal, formatPercent } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { Stepper } from '../base/index.ts';
import { plannedKcal } from '../model/logic.ts';
import { percentShares } from './people.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';

const OTHERS = ['breakfast', 'lunch', 'snack'] as const;

export function SharesForm({
  id,
  person,
  onSave,
}: {
  id: string;
  person: Person;
  onSave: (step: Step | null) => void;
}) {
  const stored = percentShares(person);
  const [draft, setDraft] = useState<typeof stored>();
  const shares = draft ?? stored;
  const kcal = (percent: number) => formatKcal((plannedKcal(person) * percent) / 100);
  const change = (slot: (typeof OTHERS)[number], percent: number) =>
    setDraft({ ...shares, [slot]: percent, dinner: shares.dinner + shares[slot] - percent });

  return (
    <form
      id={id}
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        if (!draft) return onSave(null);
        const slotShares = {
          breakfast: draft.breakfast / 100,
          lunch: draft.lunch / 100,
          dinner: draft.dinner / 100,
          snack: draft.snack / 100,
        };
        onSave({ kind: 'savePerson', id: person.id, patch: { slotShares } });
      }}
    >
      <p>{t('ui.settings.sharesText')}</p>
      {OTHERS.map((slot) => (
        <div key={slot}>
          <Stepper
            label={t(`ui.settings.slot.${slot}`)}
            value={shares[slot]}
            max={shares[slot] + shares.dinner}
            step={5}
            format={(percent) => formatPercent(percent / 100)}
            onChange={(percent) => change(slot, percent)}
          />
          <p className={styles.small}>{kcal(shares[slot])}</p>
        </div>
      ))}
      <p>
        {t('ui.settings.slot.dinner')}: <strong>{formatPercent(shares.dinner / 100)}</strong>
        <br />
        <span className={styles.small}>
          {kcal(shares.dinner)} · {t('ui.settings.dinnerRest')}
        </span>
      </p>
    </form>
  );
}

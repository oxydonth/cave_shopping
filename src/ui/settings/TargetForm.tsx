// "How many calories a day?" for one person: a page of the first start and of the settings.
import { useState } from 'react';
import type { Person } from '../../domain/types.ts';
import { formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { NumberField } from '../base/index.ts';
import { canPlanWith, lowTarget, sharesOf } from './people.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';
import { Unit } from './Unit.tsx';

export function TargetForm({
  id,
  person,
  onSave,
}: {
  /** For the button outside: `<Button type="submit" form={id}>`. */
  id: string;
  person: Person;
  /** `null`: nothing was changed. */
  onSave: (step: Step | null) => void;
}) {
  // `undefined`: not touched, so what the other phone sends is shown and never overwritten.
  const [kcal, setKcal] = useState<number | null>();
  const [protein, setProtein] = useState<number | null>();
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState(false);
  const [told, setTold] = useState<number | null>(null);

  const next: Person = {
    ...person,
    dailyKcal: (kcal === undefined ? person.dailyKcal : kcal) ?? 0,
    proteinMinG: (protein === undefined ? person.proteinMinG : protein) ?? 0,
  };
  const noKcal = !(next.dailyKcal > 0);
  const badProtein = !(next.proteinMinG >= 0);
  // Only the extras can be wrong then: they must stay below half of the target.
  const extras = !noKcal && !badProtein && !canPlanWith(next);
  const low = lowTarget(next);

  const submit = () => {
    setTried(true);
    if (noKcal || badProtein || extras) return;
    const patch: Partial<Person> = {
      ...(next.dailyKcal !== person.dailyKcal && { dailyKcal: next.dailyKcal }),
      ...(next.proteinMinG !== person.proteinMinG && { proteinMinG: next.proteinMinG }),
    };
    // Said once, never a block.
    if (low !== null && patch.dailyKcal !== undefined && told !== next.dailyKcal) {
      setTold(next.dailyKcal);
      return;
    }
    if (Object.keys(patch).length === 0) return onSave(null);
    onSave({
      kind: 'savePerson',
      id: person.id,
      patch: { ...patch, ...(!(person.dailyKcal > 0) && { slotShares: sharesOf(person) }) },
    });
  };

  const error = !tried
    ? undefined
    : noKcal
      ? t('ui.settings.kcalMissing')
      : extras
        ? t('ui.settings.extrasTooMuch', { kcal: formatKcal(person.bufferKcal) })
        : undefined;
  return (
    <form
      id={id}
      noValidate
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <NumberField
        label={t('ui.settings.kcalLabel')}
        hint={t('ui.settings.kcalHint')}
        suffix={<Unit of="kcal" />}
        autoComplete="off"
        value={next.dailyKcal || null}
        onChange={setKcal}
        onBlur={() => setLeft(true)}
        error={error}
      />
      {low !== null && (left || told !== null) && (
        <p role="status" className={styles.notice}>
          {t('ui.settings.kcalLow', { kcal: formatKcal(low) })}
        </p>
      )}
      <NumberField
        label={t('ui.settings.proteinLabel')}
        hint={t('ui.settings.proteinHint')}
        suffix={<Unit of="gram" />}
        autoComplete="off"
        value={next.proteinMinG || null}
        onChange={setProtein}
        error={tried && badProtein ? t('ui.common.notNumber') : undefined}
      />
    </form>
  );
}

// "Keep free for extras": calories a person eats beside the planned meals.
import { useState } from 'react';
import type { Person } from '../../domain/types.ts';
import { formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { NumberField } from '../base/index.ts';
import { plannedKcal } from '../model/logic.ts';
import { canPlanWith } from './people.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';
import { Unit } from './Unit.tsx';

export function ExtrasForm({
  id,
  person,
  onSave,
}: {
  id: string;
  person: Person;
  onSave: (step: Step | null) => void;
}) {
  const [draft, setDraft] = useState<number | null>();
  const [unread, setUnread] = useState(false);
  const [tried, setTried] = useState(false);
  const bufferKcal = (draft === undefined ? person.bufferKcal : draft) ?? 0;
  const next = { ...person, bufferKcal };
  const good = !unread && canPlanWith(next);
  return (
    <form
      id={id}
      noValidate
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (!good) return;
        onSave(
          bufferKcal === person.bufferKcal
            ? null
            : { kind: 'savePerson', id: person.id, patch: { bufferKcal } },
        );
      }}
    >
      <NumberField
        label={t('ui.settings.extrasLabel')}
        hint={t('ui.settings.extrasHint')}
        suffix={<Unit of="kcal" />}
        autoComplete="off"
        value={draft === undefined ? person.bufferKcal || null : draft}
        onChange={setDraft}
        onUnread={setUnread}
        error={
          tried && !unread && !good
            ? t('ui.settings.extrasTooMuch', { kcal: formatKcal(bufferKcal) })
            : undefined
        }
      />
      {good && <p role="status">{t('ui.settings.extrasAim', { kcal: formatKcal(plannedKcal(next)) })}</p>}
    </form>
  );
}

// "Allergies and rules" of one person. Every tick is stored at once. While the question
// is open, a rule or "None of these" must be tapped: silence is never taken for "none".
import { useState, type ReactNode } from 'react';
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { CheckRow, Rows } from '../base/index.ts';
import { RulesPicker } from '../foods/index.ts';
import { useSnapshot } from '../port.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';

export function RulesForm({
  id,
  personId,
  ask,
  onSave,
  onTicked,
  link,
}: {
  id: string;
  personId: Id;
  /** Shows "None of these". */
  ask: boolean;
  onSave: (step: Step | null) => void;
  /** A tick was stored as this step. */
  onTicked?: (opId: Id) => void;
  /** Where foods are chosen. */
  link?: ReactNode;
}) {
  const excluded = useSnapshot((s) => s.people.find((p) => p.id === personId)?.excludedLabels ?? []);
  const answered = useSnapshot(
    (s) => s.profiles.find((p) => p.personId === personId)?.rulesAnswered ?? false,
  );
  // Taking the last rule away here does not answer "none" by itself.
  const [touched, setTouched] = useState(false);
  const [draft, setDraft] = useState<boolean>();
  const [tried, setTried] = useState(false);
  const none = draft ?? (answered && !touched);
  const open = excluded.length === 0 && !none;

  return (
    <form
      id={id}
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (open) return;
        onSave(answered ? null : { kind: 'saveProfile', id: personId, patch: { rulesAnswered: true } });
      }}
    >
      <p>{t('ui.settings.rulesBoth')}</p>
      <RulesPicker
        personId={personId}
        onSaved={(opId) => {
          setTouched(true);
          setDraft(undefined);
          onTicked?.(opId);
        }}
      />
      {/* Gone while a rule is ticked: "None" must never take a rule away. */}
      {ask && excluded.length === 0 && (
        <Rows>
          <CheckRow title={t('ui.settings.rulesNone')} checked={none} struck={false} onChange={setDraft} />
        </Rows>
      )}
      {ask && tried && open && (
        <p role="alert" className={styles.error}>
          {t('ui.settings.rulesMissing')}
        </p>
      )}
      <p className={styles.muted}>{t('ui.settings.rulesOther')}</p>
      {link}
    </form>
  );
}

// How much a week may add to the freezer: None, Small, Normal, or an exact amount.
import { useState } from 'react';
import { formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { NumberField, Segments } from '../base/index.ts';
import { useSnapshot } from '../port.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';
import { Unit } from './Unit.tsx';

export const FREEZER = { none: 0, small: 1500, normal: 3000 } as const;
type Size = keyof typeof FREEZER;
const SIZES = ['none', 'small', 'normal'] as const satisfies readonly Size[];

export const freezerText = (grams: number): string => {
  const size = SIZES.find((s) => FREEZER[s] === grams);
  return size ? t(`ui.settings.freezer.${size}`) : formatWeight(grams, { kg: true });
};

export function FreezerForm({
  id,
  exact,
  onSave,
}: {
  id: string;
  /** Also a field for any amount, for a very small freezer. */
  exact?: boolean;
  onSave: (step: Step | null) => void;
}) {
  const stored = useSnapshot((s) => s.settings.freezerGrams);
  const [draft, setDraft] = useState<number | null>();
  const [unread, setUnread] = useState(false);
  const [tried, setTried] = useState(false);
  const grams = draft === undefined ? stored : draft;
  const size = SIZES.find((s) => FREEZER[s] === grams) ?? null;
  const good = grams !== null && grams >= 0;
  return (
    <form
      id={id}
      noValidate
      className={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (!good) return;
        onSave(grams === stored ? null : { kind: 'saveSettings', patch: { freezerGrams: grams } });
      }}
    >
      <p>{t('ui.settings.freezerText')}</p>
      <Segments
        label={t('ui.settings.freezer')}
        hideLabel
        value={size}
        onChange={(next) => {
          setDraft(FREEZER[next]);
          setUnread(false);
        }}
        options={SIZES.map((s) => ({ value: s, label: t(`ui.settings.freezer.${s}`) }))}
      />
      {size && <p role="status">{t(`ui.settings.freezerMeans.${size}`)}</p>}
      {exact && (
        <NumberField
          label={t('ui.settings.freezerExact')}
          hint={t('ui.settings.freezerExactHint')}
          suffix={<Unit of="gram" />}
          autoComplete="off"
          value={grams}
          onChange={setDraft}
          onUnread={setUnread}
          error={tried && !unread && !good ? t('ui.settings.freezerMissing') : undefined}
        />
      )}
    </form>
  );
}

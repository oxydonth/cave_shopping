// The longest cooking time per weekday; saved at each choice.
import type { Settings } from '../../domain/types.ts';
import { formatMinutes } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { SelectField } from '../base/index.ts';
import { useSnapshot } from '../port.ts';
import type { Step } from './save.tsx';
import styles from './settings.module.css';
import { weekdayName } from './ShoppingForm.tsx';

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const MINUTES = [20, 30, 45, 60, 90];

export function TimesForm({ onSave }: { onSave: (step: Step) => void }) {
  const limits = useSnapshot((s) => s.settings.timeLimits);
  const change = (day: (typeof DAYS)[number], value: string) => {
    const timeLimits: Settings['timeLimits'] = { ...limits };
    if (value === '') delete timeLimits[day];
    else timeLimits[day] = Number(value);
    onSave({ kind: 'saveSettings', patch: { timeLimits } });
  };
  return (
    <div className={styles.stack}>
      <p>{t('ui.settings.timesText')}</p>
      {DAYS.map((day) => {
        const limit = limits[day];
        const choices = [...new Set([...MINUTES, ...(limit ? [limit] : [])])].sort((a, b) => a - b);
        return (
          <SelectField
            key={day}
            label={weekdayName(day)}
            value={limit ? String(limit) : ''}
            onChange={(value) => change(day, value)}
            options={[
              { value: '', label: t('ui.settings.timesAny') },
              ...choices.map((m) => ({
                value: String(m),
                label: t('ui.settings.timesUpTo', { minutes: formatMinutes(m) }),
              })),
            ]}
          />
        );
      })}
    </div>
  );
}

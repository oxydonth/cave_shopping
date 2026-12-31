// Step 2g owns this: "Allergies and rules" of one person, also for step 2a's first
// start. Stand-in: two switches, no warnings.
import { t } from '../../i18n/index.ts';
import type { Id, Label } from '../../domain/types.ts';
import { CheckRow, Rows } from '../base/index.ts';
import { newId, usePort, useSnapshot } from '../port.ts';

const RULES = ['pork', 'alcohol'] as const satisfies readonly Label[];

export function RulesPicker({ personId }: { personId: Id }) {
  const port = usePort();
  const excluded = useSnapshot((s) => s.people.find((p) => p.id === personId)?.excludedLabels ?? []);
  return (
    <>
      <p>{t('ui.foods.rules')}</p>
      <Rows>
        {RULES.map((label) => (
          <CheckRow
            key={label}
            title={t(`ui.foods.label.${label}`)}
            checked={excluded.includes(label)}
            struck={false}
            onChange={(on) => void port.dispatch({ opId: newId(), kind: 'setLabel', personId, label, on })}
          />
        ))}
      </Rows>
    </>
  );
}

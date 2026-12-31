// Example only (step 2c): a number field.
import { useState } from 'react';
import { useParams } from 'react-router';
import { t } from '../../i18n/index.ts';
import { NumberField, Screen } from '../base/index.ts';
import { MarkCooked } from '../recipe/index.ts';

export function WeighScreen() {
  const { batchId = '' } = useParams();
  const [reading, setReading] = useState<number | null>(null);
  return (
    <Screen title={t('ui.weigh.title')} back="/week">
      <NumberField
        label={t('ui.weigh.reading')}
        value={reading}
        onChange={setReading}
        suffix={t('ui.weigh.grams')}
      />
      <MarkCooked batchId={batchId} />
    </Screen>
  );
}
